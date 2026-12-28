"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Plus, Send, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { PageSkeleton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormSheet, formSchema } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Panel } from "@/features/records/panels";
import { asOptions } from "@/features/records/people-fields";
import { choice, optionalDate, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatDateTime, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";

const announcementSchema = formSchema(z.object({
  title: requiredText("a title", 180),
  body: requiredText("a message", 10_000),
  category: choice("a category"),
  expiresOn: optionalDate,
  publish: z.boolean(),
}));

export function AnnouncementsPage() {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState(false);

  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "announcements", title: "Announcements", endpoint: "/announcements", defaultSort: "createdAt:desc",
    onRowOpen: (r) => router.push(`/app/announcements/${r.id}`),
    empty: { title: "No announcements yet" },
    columns: [
      { key: "title", header: "Title", type: "text", width: 280, pinned: "start" },
      { key: "category", header: "Category", type: "enum", width: 120, options: asOptions(["general", "academic", "event", "holiday", "urgent"]), render: (r) => <StatusBadge status={String(r.category)} /> },
      { key: "status", header: "Status", type: "enum", width: 120, options: asOptions(["draft", "published", "archived"]), render: (r) => <StatusBadge status={String(r.status)} /> },
      { key: "authorName", header: "Posted by", type: "text", width: 160 },
      { key: "publishedAt", header: "Published", type: "datetime", width: 170 },
      { key: "expiresOn", header: "Expires", type: "date", width: 120 },
    ],
  }), [router]);

  return (
    <>
      <PageHeader title="Announcements" description="School notices and circulars" actions={can("announcement.manage") && <Button size="sm" onClick={() => setOpen(true)}><Plus /> New announcement</Button>} />
      <CommonDataGrid config={config} />
      {open && (
        <FormSheet wide title="New announcement" description="Publishing sends an in-app notification to everyone in the audience." schema={announcementSchema} defaults={{ category: "general", publish: true }} submitLabel="Save announcement" onClose={() => setOpen(false)}
          groups={[{ fields: [
            { name: "title", label: "Title", required: true, wide: true },
            { name: "category", label: "Category", kind: "select", options: asOptions(["general", "academic", "event", "holiday", "urgent"]), required: true },
            { name: "expiresOn", label: "Expires on", kind: "date" },
            { name: "body", label: "Message", kind: "multiline", required: true, wide: true },
            { name: "publish", label: "Publish immediately", kind: "switch" },
          ] }]}
          onSubmit={async (v) => {
            const created = await api.post<{ id: string }>("/announcements", { ...v, targetAll: true, targets: [] });
            toast.success(v.publish ? "Announcement published" : "Draft saved");
            await Promise.all([["grid", "/announcements"], ["notifications"]].map((queryKey) => client.invalidateQueries({ queryKey })));
            router.push(`/app/announcements/${created.id}`);
          }}
        />
      )}
    </>
  );
}

interface AnnouncementDetail { id: string; title: string; body: string; category: string; status: string; targetAll: boolean; publishedAt: string | null; expiresOn: string | null; createdAt: string; author: { name: string } | null }

export function AnnouncementDetailPage({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const [removing, setRemoving] = useState(false);
  const { data: a, error, refetch } = useQuery({ queryKey: ["announcement", id], queryFn: () => api.get<AnnouncementDetail>(`/announcements/${id}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!a) return <PageSkeleton />;
  const refresh = () => Promise.all([["announcement", id], ["grid", "/announcements"], ["notifications"]].map((queryKey) => client.invalidateQueries({ queryKey })));

  return (
    <>
      <PageHeader title={a.title} description={`${humanize(a.category)}${a.author ? ` · ${a.author.name}` : ""}`} actions={can("announcement.manage") && (
        <>
          {a.status !== "published" && <Button size="sm" onClick={async () => { await api.post(`/announcements/${id}/publish`); toast.success("Published"); await refresh(); }}><Send /> Publish</Button>}
          {a.status === "published" && <Button size="sm" variant="outline" onClick={async () => { await api.post(`/announcements/${id}/archive`); toast.success("Archived"); await refresh(); }}><Archive /> Archive</Button>}
          <Button size="sm" variant="outline" onClick={() => setRemoving(true)}><Trash2 /> Delete</Button>
        </>
      )} />
      <Panel title="Notice" actions={<StatusBadge status={a.status} />}>
        <div className="space-y-4 p-4">
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{a.body}</div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
            <span>{a.publishedAt ? `Published ${formatDateTime(a.publishedAt)}` : `Created ${formatDateTime(a.createdAt)}`}</span>
            {a.expiresOn && <span>Expires {formatDate(a.expiresOn)}</span>}
          </div>
        </div>
      </Panel>
      {removing && (
        <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(false)} destructive title="Delete this announcement?" description="This removes the notice permanently." confirmLabel="Delete"
          onConfirm={async () => { await api.delete(`/announcements/${id}`); toast.success("Deleted"); await client.invalidateQueries({ queryKey: ["grid", "/announcements"] }); router.push("/app/announcements"); }}
        />
      )}
    </>
  );
}
