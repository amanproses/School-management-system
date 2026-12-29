"use client";
import { Camera, FileText, Trash2, Upload, type LucideIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { Spinner } from "@/components/feedback/loaders";
import { EmptyState } from "@/components/feedback/states";
import { FormModal, formSchema } from "@/components/forms/record-form";
import { Button } from "@/components/ui/button";
import { emailText, requiredText } from "@/features/resources/schemas";
import { api, fileUrl, messageOf, uploadFile, type FileCategory } from "@/lib/api";
import { PersonMark } from "@/components/visual/person";
import { cn } from "@/lib/utils";

export const Panel = ({ title, icon: Icon, description, actions, className, children }: { title: string; icon?: LucideIcon; description?: string; actions?: ReactNode; className?: string; children: ReactNode }) => (
  <section className={cn("erp-card min-w-0 overflow-hidden rounded-xl", className)}>
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon ? <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-area/12 text-area"><Icon className="size-4" /></span> : <span aria-hidden className="h-4 w-1 shrink-0 rounded-full bg-area" />}
        <div className="min-w-0"><h2 className="text-sm font-semibold text-foreground">{title}</h2>{description && <p className="text-xs text-muted-foreground">{description}</p>}</div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
    {children}
  </section>
);
/** Label and value pairs, as many side by side as fit. Empty values are left out, so a short record stays short. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false);
  if (!shown.length) return <p className="px-4 py-3 text-sm text-muted-foreground">Nothing recorded yet.</p>;
  return <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10.5rem),1fr))] gap-x-6 gap-y-3.5 px-4 py-4 text-sm">{shown.map(([k, v]) => <div key={k} className={cn("min-w-0", typeof v === "string" && v.length > 60 && "col-span-full")}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 font-medium break-words text-foreground">{v}</dd></div>)}</dl>;
}
export function PhotoEditor({ name, fileId, canEdit, onSave }: { name: string; fileId: string | null; canEdit: boolean; onSave: (fileId: string | null) => Promise<unknown> }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File) => {
    setBusy(true);
    try { await onSave((await uploadFile("photo", file)).id); toast.success("Photo updated"); } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
  };
  const face = <PersonMark name={name} photoId={fileId} size="lg" className="ring-2 ring-card" />;
  if (!canEdit) return face;
  return (
    <>
      <button type="button" disabled={busy} aria-label="Change photo" onClick={() => input.current?.click()} className="group/photo relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">{face}<span aria-hidden className="absolute -right-0.5 -bottom-0.5 flex size-6 items-center justify-center rounded-full border-2 border-card bg-area text-area-contrast transition-transform group-hover/photo:scale-110"><Camera className="size-3" /></span>{busy && <span className="absolute inset-0 flex items-center justify-center rounded-full bg-card/80"><Spinner /></span>}</button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Photo" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
    </>
  );
}
export interface DocumentRow { id: string; name: string; fileId: string; file: { originalName: string; size: number } | null }
const nameSchema = formSchema(z.object({ name: requiredText("a name for the document") }));
export function DocumentsPanel({ documents, category, canEdit, onAdd, onRemove }: { documents: DocumentRow[]; category: FileCategory; canEdit: boolean; onAdd: (body: { name: string; fileId: string }) => Promise<unknown>; onRemove?: (id: string) => Promise<unknown> }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [removing, setRemoving] = useState<DocumentRow>();
  return (
    <Panel title="Documents" icon={FileText} actions={canEdit && <><Button size="sm" variant="outline" onClick={() => input.current?.click()}><Upload /> Add document</Button><input ref={input} type="file" accept=".pdf,.docx,image/png,image/jpeg,image/webp" className="sr-only" aria-label="Document file" tabIndex={-1} onChange={(e) => { setFile(e.target.files?.[0]); e.target.value = ""; }} /></>}>
      {documents.length === 0 ? <EmptyState icon={FileText} title="No documents yet" description={canEdit ? "Add a PDF, Word file or photo, up to 10 MB." : undefined} className="py-8" /> : (
        <ul className="sheet-rows divide-y">{documents.map((d) => (
          <li key={d.id} className="flex items-center gap-3 px-4 py-2 text-sm"><span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-area/12 text-area"><FileText className="size-4" /></span>
            <a href={fileUrl(d.fileId)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium text-primary hover:underline">{d.name}</a><span className="hidden truncate text-xs text-muted-foreground sm:block">{d.file?.originalName}</span>
            {canEdit && onRemove && <Button size="icon-sm" variant="ghost" aria-label={`Remove ${d.name}`} onClick={() => setRemoving(d)}><Trash2 /></Button>}</li>
        ))}</ul>
      )}
      {file && <FormModal title="Add document" description={file.name} groups={[{ fields: [{ name: "name", label: "Document name", required: true }] }]} schema={nameSchema} defaults={{ name: file.name.replace(/\.[^.]+$/, "") }} submitLabel="Add document" onClose={() => setFile(undefined)}
        onSubmit={async (v) => { const stored = await uploadFile(category, file); await onAdd({ name: String(v.name), fileId: stored.id }); toast.success("Document added"); }} />}
      {removing && onRemove && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(undefined)} destructive title={`Remove ${removing.name}?`} description="The file will no longer be available." confirmLabel="Remove" onConfirm={() => onRemove(removing.id)} />}
    </Panel>
  );
}
export interface Account { id: string; email: string; status: string; lastLoginAt: string | null }
const emailSchema = formSchema(z.object({ email: emailText }));
/** Invites a parent or student to the portal. Their role is fixed by the server. */
export const PortalAccountModal = ({ path, name, email, onClose, onDone }: { path: string; name: string; email?: string | null; onClose: () => void; onDone: () => Promise<unknown> }) => (
  <FormModal title="Create portal account" description={`${name} will get an email with a link to choose a password.`} groups={[{ fields: [{ name: "email", label: "Sign-in email", kind: "email", required: true }] }]} schema={emailSchema} defaults={{ email: email ?? "" }} submitLabel="Send invitation" onClose={onClose}
    onSubmit={async (v) => { const { invitationSent } = await api.post<{ invitationSent: boolean }>(`${path}/account`, v); if (invitationSent) toast.success("Invitation sent"); else toast.warning("Account created, but the email could not be sent."); await onDone(); }} />
);
