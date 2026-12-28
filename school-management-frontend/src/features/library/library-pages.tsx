"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookPlus, Check, CopyPlus, Plus, RotateCcw, Tags } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormSheet, formSchema, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Facts, Panel } from "@/features/records/panels";
import { asOptions } from "@/features/records/people-fields";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { amountText, choice, optionalChoice, optionalText, requiredDate, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { useSession } from "@/lib/session";

const bookSchema = formSchema(z.object({
  title: requiredText("a title", 180),
  author: requiredText("an author", 160),
  categoryId: optionalChoice,
  isbn: optionalText(32),
  publisher: optionalText(120),
  edition: optionalText(40),
  shelfLocation: optionalText(60),
  copies: z.string().trim().regex(/^\d+$/, "Enter a whole number").optional(),
}));
const copiesSchema = formSchema(z.object({
  count: z.string().trim().regex(/^[1-9]\d*$/, "Enter at least 1"),
  accessionPrefix: requiredText("a prefix", 16),
  conditionNote: optionalText(255),
}));
const issueSchema = formSchema(z.object({
  copyId: choice("a copy"),
  borrowerType: choice("borrower type"),
  borrowerId: choice("a borrower"),
  dueOn: requiredDate,
  note: optionalText(255),
}));
const returnSchema = formSchema(z.object({
  returnedOn: requiredDate,
  lost: z.boolean(),
  fineAmount: z.string().trim().refine((v) => !v || amountText.safeParse(v).success, "Enter a valid amount"),
  finePaid: z.boolean(),
  note: optionalText(255),
}));

const categoriesResource: Resource<GridRow> = {
  key: "book-categories", title: "Categories", singular: "Category",
  description: "Organize books by subject or section",
  endpoint: "/library/categories", manage: "library.manage", defaultSort: "name:asc",
  emptyHint: "For example Fiction, Science or Reference.",
  columns: [
    { key: "name", header: "Name", type: "text", width: 220, pinned: "start" },
    { key: "description", header: "Description", type: "text", width: 320 },
  ],
  fields: [{ name: "name", label: "Name", required: true }, { name: "description", label: "Description" }],
  schema: formSchema(z.object({ name: requiredText("a name", 80), description: optionalText(255) })),
  defaults: {},
};

export function LibraryPage() {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<"book" | "categories">();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "books", title: "Library catalogue", endpoint: "/library/books", defaultSort: "title:asc",
    onRowOpen: (r) => router.push(`/app/library/${r.id}`),
    empty: { title: "No books in the catalogue yet", description: "Add books and copies to start lending." },
    columns: [
      { key: "title", header: "Title", type: "text", width: 240, pinned: "start" },
      { key: "author", header: "Author", type: "text", width: 180 },
      { key: "categoryName", header: "Category", type: "text", width: 140 },
      { key: "availableCopies", header: "Available", type: "number", width: 110 },
      { key: "totalCopies", header: "Copies", type: "number", width: 100 },
      { key: "shelfLocation", header: "Shelf", type: "text", width: 100 },
      { key: "isbn", header: "ISBN", type: "text", width: 150, hidden: true },
    ],
  }), [router]);

  return (
    <>
      <PageHeader title="Library" description="Catalogue, copies and availability" actions={can("library.manage") && (
        <>
          <Button size="sm" variant="outline" onClick={() => setOpen("categories")}><Tags /> Categories</Button>
          <Button size="sm" onClick={() => setOpen("book")}><Plus /> Add book</Button>
        </>
      )} />
      {open === "categories" ? (
        <div className="space-y-4">
          <Button size="sm" variant="ghost" onClick={() => setOpen(undefined)}>← Back to catalogue</Button>
          <ResourcePage resource={categoriesResource} embedded />
        </div>
      ) : (
        <CommonDataGrid config={config} />
      )}
      {open === "book" && (
        <FormSheet wide title="Add book" description="Add a title and optionally create its initial copies." schema={bookSchema} defaults={{ copies: "1" }} submitLabel="Add book" onClose={() => setOpen(undefined)}
          groups={[{ fields: [
            { name: "title", label: "Title", required: true, wide: true },
            { name: "author", label: "Author", required: true },
            { name: "categoryId", label: "Category", source: { endpoint: "/library/categories" } },
            { name: "isbn", label: "ISBN" },
            { name: "publisher", label: "Publisher" },
            { name: "edition", label: "Edition" },
            { name: "shelfLocation", label: "Shelf location" },
            { name: "copies", label: "Initial copies", hint: "Creates numbered copies automatically" },
          ] }]}
          onSubmit={async (v) => {
            const saved = await api.post<{ id: string }>("/library/books", { ...v, copies: Number(v.copies || 0) });
            toast.success("Book added");
            await client.invalidateQueries({ queryKey: ["grid", "/library/books"] });
            router.push(`/app/library/${saved.id}`);
          }}
        />
      )}
    </>
  );
}

interface BookCopyRow { id: string; accessionNumber: string; status: string; conditionNote: string | null }
interface ActiveIssue { id: string; issuedOn: string; dueOn: string; copy: { accessionNumber: string }; student: { fullName: string } | null; employee: { fullName: string } | null }
interface BookDetail { id: string; title: string; author: string; isbn: string | null; publisher: string | null; edition: string | null; shelfLocation: string | null; totalCopies: number; availableCopies: number; category: { name: string } | null; copies: BookCopyRow[]; activeIssues: ActiveIssue[] }

const dueInTwoWeeks = () => new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);

export function BookDetailPage({ id }: { id: string }) {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<"copies" | { issue: BookCopyRow }>();
  const [defaultDue] = useState(dueInTwoWeeks);
  const { data: b, error, refetch } = useQuery({ queryKey: ["book", id], queryFn: () => api.get<BookDetail>(`/library/books/${id}`) });
  const borrowers = useQuery({
    queryKey: ["library-borrowers"],
    enabled: Boolean(open && typeof open === "object"),
    queryFn: () => api.get<{ students: { id: string; fullName: string; admissionNumber: string }[]; employees: { id: string; fullName: string; employeeCode: string }[] }>("/library/borrowers"),
  });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!b) return <PageSkeleton />;
  const refresh = () => Promise.all([["book", id], ["grid", "/library/books"], ["grid", "/library/issues"]].map((queryKey) => client.invalidateQueries({ queryKey })));

  return (
    <>
      <PageHeader title={b.title} description={b.author} actions={can("library.manage") && <Button size="sm" onClick={() => setOpen("copies")}><CopyPlus /> Add copies</Button>} />
      <div className="space-y-4">
        <Panel title="Details">
          <Facts items={[
            ["Category", b.category?.name],
            ["ISBN", b.isbn],
            ["Publisher", b.publisher],
            ["Edition", b.edition],
            ["Shelf", b.shelfLocation],
            ["Available", `${b.availableCopies} of ${b.totalCopies}`],
          ]} />
        </Panel>
        <Panel title="Copies">
          {b.copies.length === 0 ? <EmptyState title="No copies yet" className="py-8" /> : (
            <ul className="divide-y">
              {b.copies.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span>
                    <span className="font-medium tabular-nums">{c.accessionNumber}</span>
                    {c.conditionNote && <span className="ml-2 text-xs text-muted-foreground">{c.conditionNote}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    <StatusBadge status={c.status} />
                    {can("library.issue") && c.status === "available" && (
                      <Button size="sm" variant="outline" onClick={() => setOpen({ issue: c })}><BookPlus /> Issue</Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {b.activeIssues.length > 0 && (
          <Panel title="Currently issued">
            <ul className="divide-y">
              {b.activeIssues.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span><span className="font-medium">{i.student?.fullName ?? i.employee?.fullName}</span> · {i.copy.accessionNumber}</span>
                  <span className="text-xs text-muted-foreground">Issued {formatDate(i.issuedOn)} · Due {formatDate(i.dueOn)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
      {open === "copies" && (
        <FormSheet title="Add copies" description={b.title} schema={copiesSchema} defaults={{ count: "1", accessionPrefix: "ACC" }} submitLabel="Add copies" onClose={() => setOpen(undefined)}
          groups={[{ fields: [{ name: "count", label: "Number of copies", required: true }, { name: "accessionPrefix", label: "Accession prefix", required: true }, { name: "conditionNote", label: "Condition note" }] }]}
          onSubmit={async (v) => { await api.post(`/library/books/${id}/copies`, { ...v, count: Number(v.count) }); toast.success("Copies added"); await refresh(); }}
        />
      )}
      {typeof open === "object" && "issue" in open && (
        <FormSheet title={`Issue ${open.issue.accessionNumber}`} description={b.title} schema={issueSchema} defaults={{ copyId: open.issue.id, borrowerType: "student", dueOn: defaultDue }} submitLabel="Issue book" onClose={() => setOpen(undefined)}
          groups={[{ fields: [
            { name: "borrowerType", label: "Borrower type", kind: "select", options: asOptions(["student", "employee"]), required: true },
            { name: "borrowerId", label: "Borrower", kind: "select", required: true, options: [
              ...(borrowers.data?.students.map((s) => ({ value: s.id, label: `${s.fullName} (Student, ${s.admissionNumber})` })) ?? []),
              ...(borrowers.data?.employees.map((e) => ({ value: e.id, label: `${e.fullName} (Staff, ${e.employeeCode})` })) ?? []),
            ] },
            { name: "dueOn", label: "Due date", kind: "date", required: true },
            { name: "note", label: "Note" },
          ] }]}
          onSubmit={async (v) => { await api.post("/library/issues", { ...v, copyId: open.issue.id }); toast.success("Book issued"); await refresh(); }}
        />
      )}
    </>
  );
}

export function IssuesPage() {
  const client = useQueryClient();
  const { can } = useSession();
  const [returning, setReturning] = useState<GridRow>();
  const [paying, setPaying] = useState<GridRow>();
  const [issuing, setIssuing] = useState(false);
  const [defaultDue] = useState(dueInTwoWeeks);
  const [todayStr] = useState(() => new Date().toISOString().slice(0, 10));
  const copies = useQuery({
    queryKey: ["grid", "/library/copies", "available"],
    enabled: issuing,
    queryFn: async () => (await api.page<Values>("/library/copies?pageSize=100&filter=" + encodeURIComponent(JSON.stringify({ op: "and", conditions: [{ field: "status", operator: "in", value: ["available"] }] })))).rows,
  });
  const borrowers = useQuery({
    queryKey: ["library-borrowers"],
    enabled: issuing,
    queryFn: () => api.get<{ students: { id: string; fullName: string; admissionNumber: string }[]; employees: { id: string; fullName: string; employeeCode: string }[] }>("/library/borrowers"),
  });
  const refresh = () => Promise.all([["grid", "/library/issues"], ["grid", "/library/books"], ["grid", "/library/copies"]].map((queryKey) => client.invalidateQueries({ queryKey })));

  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "book-issues", title: "Book issues", endpoint: "/library/issues", defaultSort: "issuedOn:desc",
    empty: { title: "No issued books" },
    rowActions: can("library.issue") ? [
      { label: "Return book", icon: RotateCcw, onSelect: (r) => setReturning(r), visible: (r) => r.status === "issued" },
      { label: "Mark fine paid", icon: Check, onSelect: (r) => setPaying(r), visible: (r) => Number(r.fineAmount) > 0 && !r.finePaid },
    ] : [],
    columns: [
      { key: "title", header: "Book", type: "text", width: 210, pinned: "start" },
      { key: "accessionNumber", header: "Copy", type: "text", width: 120 },
      { key: "studentName", header: "Student", type: "text", width: 170 },
      { key: "employeeName", header: "Staff", type: "text", width: 170 },
      { key: "issuedOn", header: "Issued", type: "date", width: 120 },
      { key: "dueOn", header: "Due", type: "date", width: 120 },
      { key: "returnedOn", header: "Returned", type: "date", width: 120 },
      { key: "fineAmount", header: "Fine", type: "money", width: 110, render: (r) => (Number(r.fineAmount) > 0 ? `${formatMoney(String(r.fineAmount))}${r.finePaid ? " (paid)" : ""}` : "–") },
      { key: "status", header: "Status", type: "enum", width: 110, options: asOptions(["issued", "returned", "lost"]), render: (r) => <StatusBadge status={String(r.status)} /> },
    ],
  }), [can]);

  return (
    <>
      <PageHeader title="Issued books" description={can("library.issue") ? "Issue, return and track overdue books" : "Your borrowed books"} actions={can("library.issue") && <Button size="sm" onClick={() => setIssuing(true)}><BookPlus /> Issue book</Button>} />
      <Tabs defaultValue="issues">
        <TabsList><TabsTrigger value="issues">All issues</TabsTrigger></TabsList>
        <TabsContent value="issues"><CommonDataGrid config={config} /></TabsContent>
      </Tabs>
      {issuing && (
        <FormSheet title="Issue book" description="Select an available copy and borrower." schema={issueSchema} defaults={{ borrowerType: "student", dueOn: defaultDue }} submitLabel="Issue book" onClose={() => setIssuing(false)}
          groups={[{ fields: [
            { name: "copyId", label: "Book copy", kind: "select", required: true, options: (copies.data ?? []).map((c) => ({ value: String(c.id), label: `${String(c.accessionNumber)} — ${String(c.title)}` })) },
            { name: "borrowerType", label: "Borrower type", kind: "select", options: asOptions(["student", "employee"]), required: true },
            { name: "borrowerId", label: "Borrower", kind: "select", required: true, options: [
              ...(borrowers.data?.students.map((s) => ({ value: s.id, label: `${s.fullName} (Student, ${s.admissionNumber})` })) ?? []),
              ...(borrowers.data?.employees.map((e) => ({ value: e.id, label: `${e.fullName} (Staff, ${e.employeeCode})` })) ?? []),
            ] },
            { name: "dueOn", label: "Due date", kind: "date", required: true },
            { name: "note", label: "Note" },
          ] }]}
          onSubmit={async (v) => { await api.post("/library/issues", v); toast.success("Book issued"); await refresh(); }}
        />
      )}
      {returning && (
        <FormSheet title="Return book" description={`${String(returning.title)} (${String(returning.accessionNumber)})`} schema={returnSchema} defaults={{ returnedOn: todayStr, lost: false, fineAmount: "0.00", finePaid: false }} submitLabel="Save return" onClose={() => setReturning(undefined)}
          groups={[{ fields: [
            { name: "returnedOn", label: "Return date", kind: "date", required: true },
            { name: "lost", label: "Mark copy as lost", kind: "switch" },
            { name: "fineAmount", label: "Fine amount" },
            { name: "finePaid", label: "Fine paid now", kind: "switch" },
            { name: "note", label: "Note" },
          ] }]}
          onSubmit={async (v) => { await api.post(`/library/issues/${returning.id}/return`, { ...v, fineAmount: v.fineAmount || "0.00" }); toast.success("Book updated"); await refresh(); }}
        />
      )}
      {paying && (
        <ConfirmDialog open onOpenChange={(o) => !o && setPaying(undefined)} title="Mark fine as paid?" description={`Record ${formatMoney(String(paying.fineAmount))} as paid for ${String(paying.title)}.`} confirmLabel="Mark paid"
          onConfirm={async () => { await api.post(`/library/issues/${paying.id}/pay-fine`); toast.success("Fine marked paid"); await refresh(); }}
        />
      )}
    </>
  );
}
