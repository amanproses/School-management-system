"use client";
import { FileText, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/feedback/loaders";
import { Button } from "@/components/ui/button";
import { fileUrl, messageOf, uploadFile, type FileCategory, type StoredFile } from "@/lib/api";

export const FileLinks = ({ files }: { files: StoredFile[] }) => (
  <ul className="space-y-1">{files.map((f) => <li key={f.id}><a href={fileUrl(f.id)} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-2 text-sm font-medium text-primary hover:underline"><FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span className="truncate">{f.name}</span></a></li>)}</ul>
);
/** Uploads each file as it is chosen. The form then saves only the ids. */
export function FileList({ category, files, onChange, max = 10 }: { category: FileCategory; files: StoredFile[]; onChange: (files: StoredFile[]) => void; max?: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (chosen: File[]) => {
    setBusy(true);
    const added: StoredFile[] = [];
    try { for (const file of chosen.slice(0, max - files.length)) added.push(await uploadFile(category, file)); } catch (e) { toast.error(messageOf(e)); } finally { onChange([...files, ...added]); setBusy(false); }
  };
  return (
    <section aria-label="Attachments" className="space-y-2">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Attachments</h2><Button type="button" size="sm" variant="outline" disabled={busy || files.length >= max} onClick={() => input.current?.click()}>{busy ? <Spinner /> : <Upload />} Add file</Button></div>
      <input ref={input} type="file" multiple accept=".pdf,.docx,image/png,image/jpeg,image/webp" className="sr-only" aria-label="Attachment" tabIndex={-1} onChange={(e) => { const chosen = [...(e.target.files ?? [])]; e.target.value = ""; if (chosen.length) void add(chosen); }} />
      {files.length === 0 ? <p className="text-xs text-muted-foreground">PDF, Word or photo, up to 15 MB each.</p> : <ul className="divide-y rounded-md border">{files.map((f) => <li key={f.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm"><span className="truncate">{f.name}</span><Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((x) => x.id !== f.id))}><X /></Button></li>)}</ul>}
    </section>
  );
}
