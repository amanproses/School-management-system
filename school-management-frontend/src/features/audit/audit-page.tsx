"use client";
import { useState } from "react";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { PageHeader } from "@/components/layout/page";
import { Modal, ModalBody, ModalClose, ModalFooter } from "@/components/ui/modal";
import { formatDateTime, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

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
      { key: "userName", header: "User", type: "text", width: 180, mark: "person", queryable: false },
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
      {entry && <Modal title={entry.action} description={`${entry.userName}, ${formatDateTime(entry.createdAt, school?.locale, school?.timezone)}`} onClose={() => setEntry(undefined)}>
        <ModalBody className="space-y-4">
          {entry.summary && <p>{entry.summary}</p>}
          {keys.length ? (
            <div className="overflow-hidden rounded-xl border"><table className="w-full table-fixed text-left text-sm">
              <thead className="bg-muted/60 text-xs text-secondary-foreground"><tr><th className="px-3 py-2 font-medium">Field</th><th className="px-3 font-medium">Before</th><th className="px-3 font-medium">After</th></tr></thead>
              <tbody>{keys.map((k) => { const changed = show(entry?.before?.[k]) !== show(entry?.after?.[k]); return <tr key={k} className="border-t align-top"><td className="px-3 py-2 font-medium">{label(k)}</td><td className={cn("px-3 py-2 break-words text-muted-foreground", changed && entry?.before && "bg-destructive/6")}>{show(entry?.before?.[k])}</td><td className={cn("px-3 py-2 break-words", changed && entry?.after && "bg-success/8")}>{show(entry?.after?.[k])}</td></tr>; })}</tbody>
            </table></div>
          ) : <p className="text-muted-foreground">No field changes were recorded for this action.</p>}
        </ModalBody>
        <ModalFooter><ModalClose /></ModalFooter>
      </Modal>}
    </>
  );
}
