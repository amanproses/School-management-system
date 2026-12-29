"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Info, Megaphone, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { PageSkeleton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema, type FormField, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { DateLeaf } from "@/components/visual/figures";
import { Facts, Panel } from "@/features/records/panels";
import { asOptions } from "@/features/records/people-fields";
import { choice, optionalDate, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatDateTime, humanize, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";

interface Target { targetType: "role" | "class" | "section" | "user"; targetId: string | null; targetRole: string | null; label?: string }
interface AnnouncementDetail { id: string; title: string; body: string; category: string; status: string; targetAll: boolean; sendEmail: boolean; publishedAt: string | null; expiresOn: string | null; createdAt: string; author: { name: string } | null; targets?: Target[] }
interface Audience { roles: { code: string; name: string }[]; classes: { id: string; name: string }[]; sections: { id: string; name: string }[] }

const categories = asOptions(["general", "academic", "event", "holiday", "urgent"]);
const noticeShape = { title: requiredText("a title", 180), body: requiredText("a message", 10_000), category: choice("a category"), expiresOn: optionalDate };
const picked = z.array(z.string());
const sentSchema = formSchema(z.object(noticeShape));
const draftSchema = formSchema(z.object({ ...noticeShape, audience: z.string(), roles: picked, classes: picked, sections: picked, people: z.array(z.object({ value: z.string(), label: z.string() })), sendEmail: z.boolean() })
  .refine((v) => v.audience === "all" || v.roles.length + v.classes.length + v.sections.length + v.people.length > 0, { path: ["audience"], message: "Choose at least one role, class, section or person" })
  .refine((v) => v.roles.length + v.classes.length + v.sections.length + v.people.length <= 200, { path: ["audience"], message: "Choose at most 200 recipients or groups" }));
const recipientLookup = { endpoint: "/announcements/recipients", label: (r: Values) => String(r.name), detail: (r: Values) => humanize(String(r.userType)) };

const noticeFields: FormField[] = [
  { name: "title", label: "Title", required: true, wide: true }, { name: "category", label: "Category", kind: "select", options: categories, required: true },
  { name: "expiresOn", label: "Hide after", kind: "date", min: localToday, hint: "Leave empty to keep it" }, { name: "body", label: "Message", kind: "multiline", required: true },
];
const some = (v: Values) => v.audience === "some";
/** Turns the form's answers into what the API stores. */
const toBody = ({ audience, roles, classes, sections, people, ...v }: Values) => ({
  ...v, targetAll: audience === "all",
  targets: audience === "all" ? [] : [
    ...(roles as string[]).map((targetRole) => ({ targetType: "role", targetRole })), ...(classes as string[]).map((targetId) => ({ targetType: "class", targetId })),
    ...(sections as string[]).map((targetId) => ({ targetType: "section", targetId })), ...(people as { value: string }[]).map((p) => ({ targetType: "user", targetId: p.value })),
  ],
});
const toForm = (a: AnnouncementDetail): Values => {
  const of = (type: Target["targetType"]) => (a.targets ?? []).filter((t) => t.targetType === type);
  return { ...a, audience: a.targetAll ? "all" : "some", roles: of("role").map((t) => t.targetRole), classes: of("class").map((t) => t.targetId), sections: of("section").map((t) => t.targetId), people: of("user").map((t) => ({ value: t.targetId, label: t.label })) };
};
/** Writes a new notice or changes one. Once sent, only the wording can change, because the recipients were already told. */
function AnnouncementModal({ record, onClose }: { record?: AnnouncementDetail; onClose: () => void }) {
  const router = useRouter();
  const client = useQueryClient();
  const sent = Boolean(record && record.status !== "draft");
  const { data, error } = useQuery({ queryKey: ["announcement-audience"], enabled: !sent, queryFn: () => api.get<Audience>("/announcements/audience") });
  const named = (rows: { id: string; name: string }[] | undefined) => (rows ?? []).map((r) => ({ value: r.id, label: r.name }));
  const audience: FormField[] = [
    { name: "audience", label: "Send to", kind: "select", options: [{ value: "all", label: "Everyone at the school" }, { value: "some", label: "Chosen groups and people" }], required: true, wide: true, hint: error ? "The groups could not be loaded. Close and try again." : undefined },
    { name: "roles", label: "Roles", kind: "checkboxes", options: (data?.roles ?? []).map((r) => ({ value: r.code, label: r.name })), showIf: some }, { name: "classes", label: "Classes", kind: "checkboxes", options: named(data?.classes), showIf: some, hint: "Students and their parents" },
    { name: "sections", label: "Sections", kind: "checkboxes", options: named(data?.sections), showIf: some, hint: "Students and their parents" }, { name: "people", label: "People", lookup: recipientLookup, many: true, wide: true, showIf: some },
    { name: "sendEmail", label: "Also send by email", kind: "switch", hint: "Everyone gets it inside the app either way." },
  ];
  return (
    <FormModal size="md" title={record ? "Edit announcement" : "New announcement"} description={sent ? "It was already sent, so its recipients stay the same." : "Save it as a draft, or publish it from the next screen."} schema={sent ? sentSchema : draftSchema} record={record && toForm(record)} defaults={{ category: "general", audience: "all" }} submitLabel={record ? "Save changes" : "Save draft"} onClose={onClose} aliases={{ targets: "audience" }}
      groups={sent ? [{ fields: noticeFields }] : [{ title: "Notice", fields: noticeFields }, { title: "Recipients", fields: audience }]}
      onSubmit={async (v) => {
        const saved = record ? (await api.patch(`/announcements/${record.id}`, sent ? v : toBody(v)), record) : await api.post<{ id: string }>("/announcements", { ...toBody(v), publish: false });
        toast.success(record ? "Changes saved" : "Draft saved");
        await Promise.all([["grid"], ["announcement"], ["home"]].map((queryKey) => client.invalidateQueries({ queryKey })));
        if (!record) router.push(`/app/announcements/${saved.id}`);
      }}
    />
  );
}
export function AnnouncementsPage() {
  const router = useRouter();
  const { can } = useSession();
  const manage = can("announcement.manage");
  const [open, setOpen] = useState(false);
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "announcements", title: "Announcements", endpoint: "/announcements", defaultSort: "createdAt:desc", onRowOpen: (r) => router.push(`/app/announcements/${r.id}`), empty: { title: "No announcements yet" },
    columns: [
      { key: "title", header: "Title", type: "text", width: 280, pinned: "start" },
      { key: "category", header: "Category", type: "enum", width: 120, options: categories, render: (r) => <StatusBadge status={String(r.category)} /> },
      ...(manage ? [{ key: "status", header: "Status", type: "enum" as const, width: 120, options: asOptions(["draft", "published", "archived"]), render: (r: GridRow) => <StatusBadge status={String(r.status)} /> }, { key: "targetAll", header: "Everyone", type: "boolean" as const, width: 110 }] : []),
      { key: "authorName", header: "Posted by", type: "text", width: 180, mark: "person" }, { key: "publishedAt", header: "Published", type: "datetime", width: 180 }, { key: "expiresOn", header: "Hidden after", type: "date", width: 130 },
    ],
  }), [router, manage]);
  return <><PageHeader title="Announcements" description="School notices and circulars" actions={manage && <Button size="sm" onClick={() => setOpen(true)}><Plus /> New announcement</Button>} /><CommonDataGrid config={config} />{open && <AnnouncementModal onClose={() => setOpen(false)} />}</>;
}
export function AnnouncementDetailPage({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const manage = can("announcement.manage");
  const [open, setOpen] = useState<"edit" | "publish" | "archive" | "delete">();
  const { data: a, error, refetch } = useQuery({ queryKey: ["announcement", id], queryFn: () => api.get<AnnouncementDetail>(`/announcements/${id}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!a) return <PageSkeleton />;
  const refresh = () => Promise.all([["announcement", id], ["grid"], ["notifications"], ["home"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const dialog = { open: true, onOpenChange: (o: boolean) => { if (!o) setOpen(undefined); } };
  const to = a.targetAll ? "Everyone at the school" : (a.targets ?? []).map((t) => t.label).join(", ");
  return (
    <>
      <PageHeader title={a.title} description={[humanize(a.category), a.author?.name].filter(Boolean).join(", ")} media={a.publishedAt ? <DateLeaf date={a.publishedAt} /> : undefined} actions={manage && (
        <>
          <Button size="sm" variant="outline" onClick={() => setOpen("delete")}><Trash2 /> Delete</Button>
          <Button size="sm" variant="outline" onClick={() => setOpen("edit")}><Pencil /> Edit</Button>
          {a.status === "published" && <Button size="sm" variant="outline" onClick={() => setOpen("archive")}><Archive /> Archive</Button>}
          {a.status === "draft" && <Button size="sm" onClick={() => setOpen("publish")}><Send /> Publish</Button>}
        </>
      )} />
      <div className="stagger grid items-start gap-4 lg:grid-cols-[1fr_20rem]">
        <Panel title="Notice" icon={Megaphone} actions={manage && <StatusBadge status={a.status} />}><p className="max-w-prose px-5 py-5 text-[15px] leading-7 break-words whitespace-pre-wrap">{a.body}</p></Panel>
        <Panel title="About this notice" icon={Info}><Facts items={[["Category", <StatusBadge key="c" status={a.category} />], [a.publishedAt ? "Published" : "Created", formatDateTime(a.publishedAt ?? a.createdAt)], ["Hidden after", formatDate(a.expiresOn)], ["Posted by", a.author?.name], ["Email", manage && a.sendEmail && "Also sent by email"]]} />
          {manage && <p className="border-t px-4 py-3 text-sm">To: {to}</p>}
        </Panel>
      </div>
      {open === "edit" && <AnnouncementModal record={a} onClose={() => setOpen(undefined)} />}
      {open === "publish" && <ConfirmDialog {...dialog} title="Publish this announcement?" description={`It is sent to: ${to}${a.sendEmail ? ". They also get it by email" : ""}. The recipients cannot be changed afterwards.`} confirmLabel="Publish" onConfirm={async () => { await api.post(`/announcements/${id}/publish`); toast.success("Announcement published"); await refresh(); }} />}
      {open === "archive" && <ConfirmDialog {...dialog} title="Archive this announcement?" description="Recipients no longer see it. You can still open it here." confirmLabel="Archive" onConfirm={async () => { await api.post(`/announcements/${id}/archive`); toast.success("Announcement archived"); await refresh(); }} />}
      {open === "delete" && <ConfirmDialog {...dialog} destructive title="Delete this announcement?" description="The notice and its notifications disappear for everyone. This cannot be undone." confirmLabel="Delete" onConfirm={async () => { await api.delete(`/announcements/${id}`); toast.success("Announcement deleted"); await client.invalidateQueries({ queryKey: ["grid"] }); await client.invalidateQueries({ queryKey: ["notifications"] }); router.push("/app/announcements"); }} />}
    </>
  );
}
