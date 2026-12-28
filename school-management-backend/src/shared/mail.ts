import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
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
/** Tests read sent messages from here instead of a mailbox. */
export const testOutbox: Mail[] = [];
const testMailer: Mailer = { send: async (mail) => void testOutbox.push(mail) };
export const mailer: Mailer = env.NODE_ENV === 'test' ? testMailer : env.MAIL_DRIVER === 'smtp' ? smtpMailer() : logMailer;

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
