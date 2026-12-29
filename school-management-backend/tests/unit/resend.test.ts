import { afterEach, expect, it, vi } from 'vitest';
import { resendMailer } from '../../src/shared/mail.ts';

const mail = { to: 'parent@example.test', subject: 'Hello', text: 'Body' };
const answer = (status: number, body: object = {}) => new Response(JSON.stringify(body), { status });
const stub = (...answers: (Response | Error)[]) => {
  const fn = vi.fn((_url: string, _init: RequestInit) => {
    const next = answers.shift()!;
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
};
const mailer = (gapMs = 0) => resendMailer('re_test', 'School <no-reply@school.test>', { gapMs, retryMs: 1 });
afterEach(() => vi.unstubAllGlobals());

it('sends the message with the API key', async () => {
  const fetch = stub(answer(200, { id: '1' }));
  await mailer().send(mail);
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe('https://api.resend.com/emails');
  expect(init.headers).toMatchObject({ authorization: 'Bearer re_test' });
  expect(JSON.parse(init.body as string)).toEqual({ from: 'School <no-reply@school.test>', to: [mail.to], subject: 'Hello', text: 'Body' });
});

it('retries temporary failures with the same idempotency key', async () => {
  const fetch = stub(answer(429, { name: 'rate_limit_exceeded' }), answer(500), new Error('network'), answer(200));
  await mailer().send(mail);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(new Set(fetch.mock.calls.map(([, init]) => (init.headers as Record<string, string>)['idempotency-key'])).size).toBe(1);
});

it('gives up after four attempts', async () => {
  const fetch = stub(answer(500), answer(500), answer(500), answer(500), answer(200));
  await expect(mailer().send(mail)).rejects.toThrow('500');
  expect(fetch).toHaveBeenCalledTimes(4);
});

it.each([[429, 'daily_quota_exceeded'], [403, 'validation_error']])('does not retry %i %s', async (status, name) => {
  const fetch = stub(answer(status, { name, message: 'No' }), answer(200));
  await expect(mailer().send(mail)).rejects.toThrow(name);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('spaces out messages sent together', async () => {
  const times: number[] = [];
  vi.stubGlobal('fetch', async () => { times.push(Date.now()); return answer(200); });
  const m = mailer(50);
  await Promise.all([m.send(mail), m.send(mail), m.send(mail)]);
  expect(times[2]! - times[0]!).toBeGreaterThanOrEqual(90);
});
