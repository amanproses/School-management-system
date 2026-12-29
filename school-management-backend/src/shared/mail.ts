import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import nodemailer from 'nodemailer';
import { env } from '../config/env.ts';
import { logger } from '../config/logger.ts';
import { uuid } from './uuid.ts';

export interface Mail { to: string; subject: string; text: string }
interface Mailer { send(mail: Mail): Promise<void> }

const logMailer: Mailer = {
  async send(mail) {
    const dir = path.resolve('storage/mail');
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `${uuid()}.txt`);
    await writeFile(file, `To: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`);
    logger.info({ file }, 'Mail written to disk (MAIL_DRIVER=log)');
  },
};
function smtpMailer(): Mailer {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  return { send: async (mail) => void (await transport.sendMail({ from: env.MAIL_FROM, ...mail })) };
}
/** Resend allows 10 requests a second for the whole account, so sends are spaced out. The key stops a retry from sending the same mail twice. */
export function resendMailer(apiKey: string, from: string, { gapMs = 125, retryMs = 1000, attempts = 4 } = {}): Mailer {
  let nextSlot = 0;
  const post = async (body: string, key: string) => {
    const slot = Math.max(Date.now(), nextSlot);
    nextSlot = slot + gapMs;
    await sleep(slot - Date.now());
    return fetch('https://api.resend.com/emails', {
      method: 'POST', body, signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', 'idempotency-key': key },
    });
  };
  return {
    async send(mail) {
      const key = uuid();
      const body = JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text });
      for (let attempt = 1; ; attempt++) {
        let failure: Error;
        let wait = retryMs * attempt;
        try {
          const res = await post(body, key);
          if (res.ok) return;
          const { name = 'unknown', message = '' } = (await res.json().catch(() => ({}))) as { name?: string; message?: string };
          failure = new Error(`Resend answered ${res.status} ${name}: ${message}`);
          // A used-up quota stays used up for hours, so only the per-second limit is worth waiting for.
          if (res.status < 500 && !(res.status === 429 && !name.includes('quota'))) attempt = attempts;
          wait = Math.max(wait, Math.min(Number(res.headers.get('retry-after')) || 0, 30) * 1000);
        } catch (error) {
          failure = error as Error;
        }
        if (attempt >= attempts) throw failure;
        await sleep(wait);
      }
    },
  };
}
const drivers: Record<typeof env.MAIL_DRIVER, () => Mailer> = {
  log: () => logMailer, smtp: smtpMailer, resend: () => resendMailer(env.RESEND_API_KEY!, env.MAIL_FROM),
};
/** Tests read sent messages from here instead of a mailbox. */
export const testOutbox: Mail[] = [];
const testMailer: Mailer = { send: async (mail) => void testOutbox.push(mail) };
export const mailer: Mailer = process.env.VITEST ? testMailer : drivers[env.MAIL_DRIVER]();

/** Mail goes out after the change is committed. A delivery failure is logged and does not undo the change. */
export async function sendMail(mail: Mail): Promise<boolean> {
  try {
    await mailer.send(mail);
    return true;
  } catch (error) {
    logger.error({ err: error, subject: mail.subject }, 'Mail delivery failed');
    return false;
  }
}
