export interface FieldIssue { path: string; message: string }
export interface PageMeta { page: number; pageSize: number; total: number }
export interface Page<T> { rows: T[]; meta: PageMeta }

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: FieldIssue[] = [],
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
const BASE = "/api/v1";
const csrf = () => decodeURIComponent(/(?:^|; )sms_csrf=([^;]*)/.exec(document.cookie)?.[1] ?? "");

let refreshing: Promise<boolean> | null = null;
/** One refresh at a time, however many requests failed together. */
function refreshSession() {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: "POST" })
    .then((r) => r.ok)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> {
  const isForm = body instanceof FormData;
  const attempt = () =>
    fetch(`${BASE}${path}`, {
      method,
      signal,
      headers: { "X-CSRF-Token": csrf(), ...(body !== undefined && !isForm ? { "Content-Type": "application/json" } : {}), ...headers },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  let res: Response;
  try {
    res = await attempt();
    if (res.status === 401 && !path.startsWith("/auth/login") && (await refreshSession())) res = await attempt();
  } catch (cause) {
    throw Object.assign(new ApiError(0, "NETWORK", "Could not reach the server. Check your connection and try again."), { cause });
  }
  if (res.ok) return res;
  const payload = (await res.json().catch(() => null)) as { error?: { code: string; message: string; details?: unknown; requestId?: string } } | null;
  const e = payload?.error;
  throw new ApiError(res.status, e?.code ?? "UNKNOWN", e?.message ?? "Something went wrong. Please try again.", Array.isArray(e?.details) ? (e.details as FieldIssue[]) : [], e?.requestId);
}
const data = async <T>(res: Promise<Response>) => ((await (await res).json()) as { data: T }).data;

export const api = {
  get: <T>(path: string) => data<T>(send("GET", path)),
  post: <T = null>(path: string, body: unknown = {}, headers?: Record<string, string>) => data<T>(send("POST", path, body, headers)),
  put: <T = null>(path: string, body: unknown = {}) => data<T>(send("PUT", path, body)),
  patch: <T = null>(path: string, body: unknown = {}) => data<T>(send("PATCH", path, body)),
  delete: <T = null>(path: string) => data<T>(send("DELETE", path)),
  page: async <T>(path: string): Promise<Page<T>> => {
    const json = (await (await send("GET", path)).json()) as { data: T[]; meta: PageMeta };
    return { rows: json.data, meta: json.meta };
  },
  /** For answers that arrive in parts, with one JSON value on each line. */
  stream: async function* <T>(path: string, body: unknown, signal: AbortSignal): AsyncGenerator<T> {
    const reader = (await send("POST", path, body, {}, signal)).body!.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        const lines = (rest + (value ?? "")).split("\n");
        rest = done ? "" : lines.pop()!;
        for (const line of lines) if (line.trim()) yield JSON.parse(line) as T;
        if (done) return;
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
  },
  download: async (path: string) => {
    const res = await send("GET", path);
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "download";
    const url = URL.createObjectURL(await res.blob());
    const link = Object.assign(document.createElement("a"), { href: url, download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};
export type FileCategory = "logo" | "photo" | "student_document" | "employee_document" | "homework" | "submission";
export interface StoredFile { id: string; name: string }
export function uploadFile(category: FileCategory, file: File) {
  const form = new FormData();
  form.append("file", file);
  return api.post<StoredFile>(`/files?category=${category}`, form);
}
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");
export const fileUrl = (id: string) => `${BASE}/files/${id}`;
