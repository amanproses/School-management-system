import { z } from 'zod';
import { env } from '../../config/env.ts';
import { notFound } from '../../shared/errors.ts';
import { createRouter } from '../../shared/http/router.ts';
import { ask, askSchema, type AssistantEvent } from './assistant.service.ts';
import { quickFor, runQuick } from './quick.ts';

export const assistantRoutes = createRouter('/assistant');
const r = assistantRoutes;
const member = { access: 'signed-in', reason: 'Each lookup goes through the route of the record, with its own school, permission and scope checks' } as const;
const assertOn = () => { if (!env.ASSISTANT_ENABLED) throw notFound('Assistant'); };

r.get('/', member, ({ auth }) => ({ enabled: env.ASSISTANT_ENABLED, quick: env.ASSISTANT_ENABLED ? quickFor(auth) : [] }));
r.post('/quick', { ...member, body: z.object({ id: z.string().max(40) }) }, ({ auth, body }) => { assertOn(); return runQuick(auth, body.id); });

/** One JSON event on each line. The proxy in front ends a connection that is silent for 30 seconds, and a slow computer can think for longer. */
r.post('/ask', { ...member, body: askSchema }, async ({ auth, body, res }) => {
  assertOn();
  const closed = new AbortController();
  res.on('close', () => closed.abort());
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  const emit = (event: AssistantEvent) => { if (!res.writableEnded && !closed.signal.aborted) res.write(`${JSON.stringify(event)}\n`); };
  const beat = setInterval(() => emit({ type: 'ping' }), 10_000);
  try {
    await ask(auth, body, closed.signal, emit);
  } finally {
    clearInterval(beat);
    res.end();
  }
});
