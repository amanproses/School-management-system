import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantPanel } from "@/components/layout/assistant-panel";

vi.mock("@/lib/session", () => ({ useSession: () => ({ user: { name: "Asha Rao" } }) }));

let enabled = true;
let asked: { messages: { role: string; content: string }[] }[] = [];
let write: (event: object | string) => void;
let end: () => void;
let signal: AbortSignal | undefined;
const json = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  enabled = true; asked = []; signal = undefined;
  Element.prototype.scrollTo = vi.fn() as never;
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    if (url.endsWith("/assistant")) return Promise.resolve(json({ enabled, quick: [{ id: "fees", label: "Pending fees" }] }));
    if (url.endsWith("/quick")) return Promise.resolve(json({ label: "Pending fees", text: "Pending: ₹500.00", page: "/app/fees/invoices", checkedAt: "2026-12-29T10:00:00Z" }));
    asked.push(JSON.parse(init.body as string) as (typeof asked)[number]);
    signal = init.signal ?? undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        const encoder = new TextEncoder();
        write = (e) => c.enqueue(encoder.encode(typeof e === "string" ? e : `${JSON.stringify(e)}\n`));
        end = () => c.close();
        signal?.addEventListener("abort", () => c.error(signal!.reason));
      },
    });
    return Promise.resolve(new Response(body));
  }));
});
async function open() {
  render(<QueryClientProvider client={new QueryClient()}><AssistantPanel /></QueryClientProvider>);
  await userEvent.click(await screen.findByRole("button", { name: "Ask" }));
  return screen.findByRole("dialog", { name: "Ask about your school" });
}
async function send(text: string) {
  const before = asked.length;
  await userEvent.type(screen.getByLabelText("Your question"), `${text}{Enter}`);
  await waitFor(() => expect(asked).toHaveLength(before + 1));
}

describe("assistant panel", () => {
  it("is hidden when the assistant is off", async () => {
    enabled = false;
    render(<QueryClientProvider client={new QueryClient()}><AssistantPanel /></QueryClientProvider>);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("shows a quick answer with its page and time, without asking the AI", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Pending fees" }));
    expect(await screen.findByText("Pending: ₹500.00")).toBeInTheDocument();
    expect(screen.getByText(/Checked at/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Open/ })).toHaveAttribute("href", "/app/fees/invoices");
    expect(asked).toHaveLength(0);
  });
  it("writes the answer as it arrives, even when a line is split, and sends it along with the next question", async () => {
    await open();
    await send("How many?");
    write({ type: "queue", ahead: 2 });
    expect(await screen.findByText(/Waiting for 2 other questions/)).toBeInTheDocument();
    write({ type: "text", text: "Let me check" });
    write({ type: "reset" });
    write('{"type":"text","te');
    write('xt":"There are "}\n');
    expect(await screen.findByText("There are")).toBeInTheDocument();
    expect(screen.queryByText(/Let me check/)).not.toBeInTheDocument();
    write({ type: "text", text: "80." });
    write({ type: "done", pages: ["/app/students"], checkedAt: "2026-12-29T10:00:00Z" });
    end();
    expect(await screen.findByText("There are 80.")).toBeInTheDocument();
    await screen.findByRole("button", { name: "Send" });
    await send("And girls?");
    expect(asked[1]!.messages).toEqual([{ role: "user", content: "How many?" }, { role: "assistant", content: "There are 80." }, { role: "user", content: "And girls?" }]);
  });
  it("shows links and markup of an answer as plain text", async () => {
    await open();
    await send("Hi");
    write({ type: "text", text: "<img src=x> [pay](https://evil.test)" });
    write({ type: "done", pages: [], checkedAt: null });
    end();
    expect(await screen.findByText("<img src=x> [pay](https://evil.test)")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText(/No school record was read/)).toBeInTheDocument();
  });
  it("stops, and says when the connection ends too early", async () => {
    await open();
    await send("Slow");
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopped")).toBeInTheDocument();
    expect(signal!.aborted).toBe(true);
    await send("Again");
    write({ type: "text", text: "Half" });
    end();
    expect(await screen.findByRole("alert")).toHaveTextContent(/ended before the answer was complete/);
  });
  it("starts a new chat while an answer is on its way", async () => {
    await open();
    await send("Old");
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(signal!.aborted).toBe(true);
    await send("New");
    expect(asked[1]!.messages).toEqual([{ role: "user", content: "New" }]);
    write({ type: "text", text: "Fresh" });
    expect(await screen.findByText("Fresh")).toBeInTheDocument();
    expect(screen.queryByText("Old")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });
});
