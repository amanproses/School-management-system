"use client";
import { useQuery } from "@tanstack/react-query";
import { MessageCircleQuestion, RotateCcw, SendHorizontal, Square } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api, messageOf } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { platformNavigation, schoolNavigation } from "./navigation";

type AssistantEvent =
  | { type: "queue"; ahead: number }
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "reset" }
  | { type: "done"; pages: string[]; checkedAt: string | null }
  | { type: "error"; message: string }
  | { type: "ping" };
interface Message { id: number; role: "user" | "assistant"; text: string; pages?: string[]; checkedAt?: string | null; error?: string; stopped?: boolean }
interface Quick { id: string; label: string }

const MAX = 1000;
const pageName = (href: string) => [...schoolNavigation, ...platformNavigation].flatMap((g) => g.items).find((i) => i.href === href)?.label ?? "the page";
const time = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** The answer is shown as plain text only. Text from records could otherwise bring in links or pictures of its own. */
function Answer({ message: m, onNavigate }: { message: Message; onNavigate: () => void }) {
  return (
    <div className="max-w-[92%] space-y-1.5">
      {m.text && <p className="rounded-2xl rounded-tl-sm bg-muted px-3.5 py-2.5 break-words whitespace-pre-wrap">{m.text}</p>}
      {m.error && <p role="alert" className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-destructive">{m.error}</p>}
      {m.stopped && <p className="px-1 text-xs text-muted-foreground">Stopped</p>}
      {m.checkedAt && (
        <p className="px-1 text-xs text-muted-foreground">
          Checked at {time(m.checkedAt)}
          {m.pages?.map((href) => <span key={href}> · <Link href={href} onClick={onNavigate} className="font-medium text-primary hover:underline">Open {pageName(href)}</Link></span>)}
        </p>
      )}
      {m.checkedAt === null && !m.error && <p className="px-1 text-xs text-muted-foreground">No school record was read for this answer.</p>}
    </div>
  );
}

export function AssistantPanel() {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const { data } = useQuery({ queryKey: ["assistant"], staleTime: Infinity, queryFn: () => api.get<{ enabled: boolean; quick: Quick[] }>("/assistant") });

  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages, status, open]);
  if (!data?.enabled) return null;
  const busy = status !== null;

  const add = (role: Message["role"], text: string) => {
    const id = nextId.current++;
    setMessages((all) => [...all, { id, role, text }]);
    return id;
  };
  const change = (id: number, next: (m: Message) => Partial<Message>) => setMessages((all) => all.map((m) => (m.id === id ? { ...m, ...next(m) } : m)));

  async function run(label: string, work: (id: number, signal: AbortSignal) => Promise<void>) {
    if (running.current) return;
    const control = new AbortController();
    running.current = control;
    add("user", label);
    const id = add("assistant", "");
    setStatus("Sending");
    try {
      await work(id, control.signal);
    } catch (error) {
      change(id, () => (control.signal.aborted ? { stopped: true } : { error: messageOf(error) }));
    } finally {
      // After "New chat" another question may already be running.
      if (running.current === control) { running.current = null; setStatus(null); }
    }
  }
  const quick = ({ id: key, label }: Quick) => run(label, async (id, signal) => {
    const answer = await api.post<{ text: string; page: string; checkedAt: string }>("/assistant/quick", { id: key });
    signal.throwIfAborted();
    change(id, () => ({ text: answer.text, pages: [answer.page], checkedAt: answer.checkedAt }));
  });
  const ask = () => {
    const question = draft.trim();
    if (!question || running.current) return;
    setDraft("");
    const history = messages.filter((m) => m.text && !m.error && !m.stopped).slice(-6).map((m) => ({ role: m.role, content: m.text.slice(0, m.role === "user" ? MAX : 8000) }));
    void run(question, async (id, signal) => {
      let finished = false;
      for await (const event of api.stream<AssistantEvent>("/assistant/ask", { messages: [...history, { role: "user", content: question }] }, signal)) {
        if (event.type === "queue") setStatus(event.ahead === 1 ? "Waiting for one other question" : `Waiting for ${event.ahead} other questions`);
        else if (event.type === "status") setStatus(event.text);
        else if (event.type === "text") change(id, (m) => ({ text: m.text + event.text }));
        else if (event.type === "reset") change(id, () => ({ text: "" }));
        else if (event.type === "done") { finished = true; change(id, () => ({ pages: event.pages, checkedAt: event.checkedAt })); }
        else if (event.type === "error") { finished = true; change(id, () => ({ error: event.message })); }
      }
      if (!finished) throw new Error("The connection ended before the answer was complete. Please try again.");
    });
  };
  const restart = () => {
    running.current?.abort();
    running.current = null;
    setStatus(null);
    setMessages([]);
    input.current?.focus();
  };

  return (
    <>
      <Button variant="outline" className="rounded-full" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <MessageCircleQuestion aria-hidden /> <span className="sr-only sm:not-sr-only">Ask</span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          initialFocus={input}
          className="right-0 left-auto w-full gap-0 border-r-0 border-l p-0 data-ending-style:translate-x-[2.5rem] data-starting-style:translate-x-[2.5rem] sm:max-w-md"
        >
          <div className="flex h-15 shrink-0 items-center gap-2 border-b pr-12 pl-4">
            <SheetTitle className="flex-1">Ask about your school</SheetTitle>
            {messages.length > 0 && <Button variant="ghost" size="sm" onClick={restart}><RotateCcw /> New chat</Button>}
          </div>
          <div ref={list} role="log" aria-label="Conversation" tabIndex={0} className="flex-1 space-y-4 overflow-y-auto p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset">
            {messages.length === 0 && (
              <div className="space-y-1.5 py-4">
                <p className="font-heading text-base font-medium">Hello {user.name.split(" ")[0]}</p>
                <p className="text-muted-foreground">Ask about anything you can see in this system. Answers are read from the records at that moment.</p>
                <p className="text-muted-foreground">The buttons below answer at once. A typed question can take a minute or more, because the AI runs on the school’s own computer.</p>
              </div>
            )}
            {messages.map((m) => (m.role === "user"
              ? <p key={m.id} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2.5 break-words whitespace-pre-wrap text-primary-foreground">{m.text}</p>
              : <Answer key={m.id} message={m} onNavigate={() => setOpen(false)} />))}
          </div>
          <p role="status" className={cn("flex items-center gap-2 px-4 text-xs text-muted-foreground", busy && "pb-2")}>
            {busy && <><span aria-hidden className="size-1.5 animate-pulse rounded-full bg-area" />{status}…</>}
          </p>
          <div className="space-y-2.5 border-t p-3">
            {data.quick.length > 0 && (
              <div role="group" aria-label="Quick answers" className="flex flex-wrap gap-1.5">
                {data.quick.map((q) => <Button key={q.id} variant="outline" size="xs" className="rounded-full" disabled={busy} onClick={() => void quick(q)}>{q.label}</Button>)}
              </div>
            )}
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); ask(); }}>
              <Textarea
                ref={input}
                aria-label="Your question"
                placeholder="Type a question"
                maxLength={MAX}
                value={draft}
                className="max-h-32 min-h-10"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(); } }}
              />
              {busy
                ? <Button type="button" variant="outline" size="icon-lg" aria-label="Stop" onClick={() => running.current?.abort()}><Square /></Button>
                : <Button type="submit" size="icon-lg" aria-label="Send" disabled={!draft.trim()}><SendHorizontal /></Button>}
            </form>
            <p className="text-[11px] text-muted-foreground">The AI can make mistakes. Check important figures on their page.</p>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
