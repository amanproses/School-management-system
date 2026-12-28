"use client";
import { useState } from "react";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { PageHeader } from "@/components/layout/page";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTime, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";

interface AuditRow extends GridRow { createdAt: string; userName: string; action: string; entityType: string; summary: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v as string | number | boolean));
const label = (key: string) => humanize(key.replace(/([A-Z])/g, " $1").toLowerCase());

export function AuditPage({ endpoint = "/audit-logs" }: { endpoint?: "/audit-logs" | "/platform/audit-logs" }) {
  const { school } = useSession();
  const [entry, setEntry] = useState<AuditRow>();
  const [config] = useState<GridConfig<AuditRow>>(() => ({
    module: "audit-logs", title: "Audit log", endpoint, defaultSort: "createdAt:desc", searchPlaceholder: "Action, record or summary", onRowOpen: setEntry,
    columns: [
      { key: "createdAt", header: "When", type: "datetime", width: 180, pinned: "start" },
      { key: "userName", header: "User", type: "text", width: 180, queryable: false },
      { key: "action", header: "Action", type: "text", width: 160 },
      { key: "entityType", header: "Record type", type: "text", width: 140 },
      { key: "summary", header: "Summary", type: "text", width: 240 },
      { key: "ip", header: "IP address", type: "text", width: 140 },
      { key: "entityId", header: "Record ID", type: "text", width: 300, hidden: true },
    ],
  }));
  const keys = [...new Set([...Object.keys(entry?.before ?? {}), ...Object.keys(entry?.after ?? {})])];
  return (
    <>
      <PageHeader title="Audit log" description="Sensitive changes, who made them and when" />
      <CommonDataGrid config={config} />
      <Dialog open={Boolean(entry)} onOpenChange={(o) => !o && setEntry(undefined)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{entry?.action}</DialogTitle><DialogDescription>{entry && `${entry.userName}, ${formatDateTime(entry.createdAt, school?.locale, school?.timezone)}`}</DialogDescription></DialogHeader>
          {entry?.summary && <p>{entry.summary}</p>}
          {keys.length ? (
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs text-secondary-foreground"><tr><th className="py-1.5 font-medium">Field</th><th className="font-medium">Before</th><th className="font-medium">After</th></tr></thead>
              <tbody>{keys.map((k) => <tr key={k} className="border-t align-top"><td className="py-1.5 pr-2">{label(k)}</td><td className="pr-2 break-words text-muted-foreground">{show(entry?.before?.[k])}</td><td className="break-words">{show(entry?.after?.[k])}</td></tr>)}</tbody>
            </table>
          ) : <p className="text-muted-foreground">No field changes were recorded for this action.</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
