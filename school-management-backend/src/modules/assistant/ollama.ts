import { env } from '../../config/env.ts';
import { logger } from '../../config/logger.ts';
import { AppError } from '../../shared/errors.ts';
import type { ToolDefinition } from './tools.ts';

/** The only file that knows which AI service is used. Ollama runs the model on the school's own computer. */
export interface ToolCall { function: { name: string; arguments: unknown } }
export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_name: string; content: string };
export interface Reply { content: string; toolCalls: ToolCall[]; /** The answer reached the length limit */ cut: boolean }
interface Chunk { message?: { content?: string; tool_calls?: ToolCall[] }; done?: boolean; done_reason?: string; prompt_eval_count?: number; eval_count?: number; total_duration?: number; error?: string }

const unavailable = (message: string) => new AppError(503, 'ASSISTANT_UNAVAILABLE', message);

export async function chat(messages: ChatMessage[], tools: ToolDefinition[], signal: AbortSignal, onText: (text: string) => void): Promise<Reply> {
  let res: Response;
  try {
    res = await fetch(new URL('/api/chat', env.ASSISTANT_URL), {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.ASSISTANT_MODEL, messages, stream: true, think: false, keep_alive: '30m',
        tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
        // The model keeps what it has read up to a few of these steps before the end. Small steps mean that the next question reads almost nothing again.
        options: { temperature: 0, num_ctx: env.ASSISTANT_CONTEXT, num_predict: 700, num_batch: 64 },
      }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    logger.warn({ err: error }, 'Ollama could not be reached');
    throw unavailable('The AI on this computer is not running. Start Ollama and try again.');
  }
  if (!res.ok || !res.body) {
    logger.warn({ status: res.status, model: env.ASSISTANT_MODEL }, 'Ollama refused a request');
    throw unavailable(res.status === 404 ? `The AI model ${env.ASSISTANT_MODEL} is not installed.` : 'The AI could not answer. Please try again.');
  }

  const reply: Reply = { content: '', toolCalls: [], cut: false };
  let finished = false;
  const read = (line: string) => {
    if (!line.trim()) return;
    const chunk = JSON.parse(line) as Chunk;
    if (chunk.error) {
      logger.warn({ reason: chunk.error }, 'Ollama stopped with an error');
      throw unavailable('The AI stopped before it finished. Please try again.');
    }
    if (chunk.message?.content) { reply.content += chunk.message.content; onText(chunk.message.content); }
    if (chunk.message?.tool_calls) reply.toolCalls.push(...chunk.message.tool_calls);
    if (chunk.done) {
      finished = true;
      reply.cut = chunk.done_reason === 'length';
      logger.info({ read: chunk.prompt_eval_count, wrote: chunk.eval_count, ms: Math.round((chunk.total_duration ?? 0) / 1e6) }, 'Assistant step');
    }
  };
  let rest = '';
  const decoder = new TextDecoder();
  for await (const bytes of res.body) {
    const lines = (rest + decoder.decode(bytes as Uint8Array, { stream: true })).split('\n');
    rest = lines.pop()!;
    lines.forEach(read);
  }
  read(rest);
  if (!finished) throw unavailable('The AI stopped before it finished. Please try again.');
  return reply;
}
