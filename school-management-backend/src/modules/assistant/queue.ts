import { AppError, conflict } from '../../shared/errors.ts';

/** One computer answers one question well and several badly, so questions wait their turn. */
const MAX_WAITING = 8;
interface Ticket { userId: string; start: () => void; moved: (ahead: number) => void }
let active: string | null = null;
const waiting: Ticket[] = [];

const tellAll = () => waiting.forEach((t, i) => t.moved(i + 1));
function next() {
  const ticket = waiting.shift();
  active = ticket?.userId ?? null;
  ticket?.start();
  tellAll();
}
/** Resolves when it is this user's turn, with the function that ends the turn. Leaves the line when the signal aborts. */
export function takeTurn(userId: string, signal: AbortSignal, moved: (ahead: number) => void): Promise<() => void> {
  if (active === userId || waiting.some((t) => t.userId === userId)) throw conflict('Your last question is still being answered');
  if (waiting.length >= MAX_WAITING) throw new AppError(503, 'ASSISTANT_BUSY', 'Many people are asking at the moment. Please try again in a few minutes.');
  signal.throwIfAborted();
  const release = () => { let done = false; return () => { if (!done) { done = true; next(); } }; };
  if (active === null) {
    active = userId;
    return Promise.resolve(release());
  }
  return new Promise((resolve, reject) => {
    const leave = () => { waiting.splice(waiting.indexOf(ticket), 1); tellAll(); reject(signal.reason as Error); };
    const ticket: Ticket = { userId, moved, start: () => { signal.removeEventListener('abort', leave); resolve(release()); } };
    waiting.push(ticket);
    signal.addEventListener('abort', leave, { once: true });
    moved(waiting.length);
  });
}
