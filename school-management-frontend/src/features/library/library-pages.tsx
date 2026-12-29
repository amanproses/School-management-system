"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookMarked, BookOpen, BookPlus, Check, Copy, CopyPlus, Info, Pencil, Plus, RotateCcw, Tags, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema, type FormField, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Meter, Ring, share } from "@/components/visual/figures";
import { PersonMark, tintOf } from "@/components/visual/person";
import { Facts, Panel } from "@/features/records/panels";
import { asOptions } from "@/features/records/people-fields";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { amountOrZero, choice, optionalChoice, optionalInt, optionalText, requiredDate, requiredInt, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { addDays, formatDate, formatMoney, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";

const bookShape = {
  title: requiredText("a title", 180), author: requiredText("an author", 160), categoryId: optionalChoice,
  isbn: optionalText(32).refine((v) => v === null || (/^[\dXx -]+$/.test(v) && [10, 13].includes(v.replace(/[ -]/g, "").length)), "Enter 10 or 13 digits"),
  publisher: optionalText(120), publicationYear: optionalInt(1400, new Date().getFullYear() + 1), edition: optionalText(40), shelfLocation: optionalText(60),
};
const editSchema = formSchema(z.object(bookShape));
const bookSchema = formSchema(z.object({ ...bookShape, copies: requiredInt(0, 50) }));
const bookFields: FormField[] = [
  { name: "title", label: "Title", required: true, wide: true }, { name: "author", label: "Author", required: true },
  { name: "categoryId", label: "Category", source: { endpoint: "/library/categories" } }, { name: "isbn", label: "ISBN", hint: "10 or 13 digits" }, { name: "publisher", label: "Publisher" },
  { name: "publicationYear", label: "Year published", kind: "number", hint: "Such as 2020" }, { name: "edition", label: "Edition" }, { name: "shelfLocation", label: "Shelf location" },
];
const copiesSchema = formSchema(z.object({ count: requiredInt(1, 50), accessionPrefix: requiredText("a prefix", 16), conditionNote: optionalText(255) }));
const copySchema = formSchema(z.object({ status: choice("a status"), conditionNote: optionalText(255) }));

const issueSchema = (withCopy: boolean) => formSchema(z.object({ ...(withCopy ? { copyId: choice("a copy") } : {}), borrowerType: choice("a borrower type"), studentId: optionalChoice, employeeId: optionalChoice, dueOn: requiredDate, note: optionalText(255) })
  .superRefine((v, ctx) => { const path = v.borrowerType === "student" ? "studentId" : "employeeId"; if (!v[path]) ctx.addIssue({ code: "custom", path: [path], message: "Choose a borrower" }); }));
const issueSchemas = { anyCopy: issueSchema(true), thisCopy: issueSchema(false) };
const borrower = (type: "student" | "employee") => ({ endpoint: `/library/borrowers?type=${type}`, label: (r: Values) => String(r.name), detail: (r: Values) => String(r.code) });
const availableCopies = { endpoint: `/library/copies?filter=${encodeURIComponent(JSON.stringify({ op: "and", conditions: [{ field: "status", operator: "in", value: ["available"] }] }))}`, label: (r: Values) => `${String(r.title)} (${String(r.accessionNumber)})`, detail: (r: Values) => String(r.author) };
const issueFields: FormField[] = [
  { name: "borrowerType", label: "Borrower type", kind: "select", options: [{ value: "student", label: "Student" }, { value: "employee", label: "Staff" }], required: true },
  { name: "studentId", label: "Student", lookup: borrower("student"), required: true, showIf: (v) => v.borrowerType === "student" },
  { name: "employeeId", label: "Staff member", lookup: borrower("employee"), required: true, showIf: (v) => v.borrowerType === "employee" },
  { name: "dueOn", label: "Due date", kind: "date", required: true, min: localToday, max: () => addDays(localToday(), 366) },
  { name: "note", label: "Note" },
];
/** Lends one copy. Without `copy`, the user picks any copy that is on the shelf. */
function IssueModal({ copy, title, onClose, onDone }: { copy?: BookCopyRow; title?: string; onClose: () => void; onDone: () => Promise<unknown> }) {
  return (
    <FormModal title={copy ? `Issue ${copy.accessionNumber}` : "Issue book"} description={title ?? "Choose a copy on the shelf and who borrows it."} schema={copy ? issueSchemas.thisCopy : issueSchemas.anyCopy} defaults={{ borrowerType: "student", dueOn: addDays(localToday(), 14) }} submitLabel="Issue book" onClose={onClose} aliases={{ borrowerId: "studentId" }}
      groups={[{ fields: copy ? issueFields : [{ name: "copyId", label: "Book copy", lookup: availableCopies, required: true }, ...issueFields] }]}
      onSubmit={async ({ studentId, employeeId, ...v }) => { await api.post("/library/issues", { ...v, borrowerId: v.borrowerType === "student" ? studentId : employeeId, ...(copy ? { copyId: copy.id } : {}) }); toast.success("Book issued"); await onDone(); }}
    />
  );
}
const returnSchema = formSchema(z.object({ returnedOn: requiredDate, lost: z.boolean(), fineAmount: amountOrZero, finePaid: z.boolean(), note: optionalText(255) })
  .refine((v) => !v.finePaid || Number(v.fineAmount) > 0, { path: ["fineAmount"], message: "Enter the fine that was paid" }));

const categoriesResource: Resource<GridRow> = {
  key: "book-categories", title: "Categories", singular: "Category",
  description: "Organize books by subject or section",
  endpoint: "/library/categories", manage: "library.manage", defaultSort: "name:asc",
  emptyHint: "For example Fiction, Science or Reference.",
  columns: [
    { key: "name", header: "Name", type: "text", width: 220, pinned: "start", mark: "thing" },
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
      { key: "title", header: "Title", type: "text", width: 260, pinned: "start", mark: "thing" },
      { key: "author", header: "Author", type: "text", width: 180 },
      { key: "categoryName", header: "Category", type: "text", width: 140 },
      { key: "availableCopies", header: "Available", type: "number", width: 130, render: (r) => <span className="inline-flex w-full items-center justify-end gap-2.5"><Meter value={share(Number(r.availableCopies), Number(r.totalCopies))} tone={Number(r.availableCopies) ? "good" : "bad"} className="max-w-14" />{String(r.availableCopies)}</span> },
      { key: "totalCopies", header: "Copies", type: "number", width: 100 },
      { key: "shelfLocation", header: "Shelf", type: "text", width: 100 },
      { key: "isbn", header: "ISBN", type: "text", width: 150, hidden: true },
    ],
  }), [router]);
  if (open === "categories") return <><PageHeader title="Book categories" description="Groups books by subject or section" actions={<Button size="sm" variant="outline" onClick={() => setOpen(undefined)}><ArrowLeft /> Back to catalogue</Button>} /><ResourcePage resource={categoriesResource} embedded /></>;
  return (
    <>
      <PageHeader title="Library" description="Catalogue, copies and availability" actions={can("library.manage") && <><Button size="sm" variant="outline" onClick={() => setOpen("categories")}><Tags /> Categories</Button><Button size="sm" onClick={() => setOpen("book")}><Plus /> Add book</Button></>} />
      <CommonDataGrid config={config} />
      {open === "book" && (
        <FormModal size="md" title="Add book" description="Add a title and, if you have them, its copies." schema={bookSchema} defaults={{ copies: "1" }} submitLabel="Add book" onClose={() => setOpen(undefined)}
          groups={[{ fields: [...bookFields, { name: "copies", label: "Copies to add", kind: "number", required: true, hint: "Each copy gets its own number" }] }]}
          onSubmit={async (v) => { const saved = await api.post<{ id: string }>("/library/books", v); toast.success("Book added"); await client.invalidateQueries({ queryKey: ["grid"] }); router.push(`/app/library/${saved.id}`); }}
        />
      )}
    </>
  );
}

interface BookCopyRow { id: string; accessionNumber: string; status: string; conditionNote: string | null }
interface ActiveIssue { id: string; issuedOn: string; dueOn: string; copy: { accessionNumber: string }; student: { fullName: string } | null; employee: { fullName: string } | null }
interface BookDetail { id: string; title: string; author: string; categoryId: string | null; isbn: string | null; publisher: string | null; publicationYear: number | null; edition: string | null; shelfLocation: string | null; totalCopies: number; availableCopies: number; category: { name: string } | null; copies: BookCopyRow[]; activeIssues: ActiveIssue[] }

export function BookDetailPage({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<"copies" | "edit" | "delete" | { issue: BookCopyRow } | { copy: BookCopyRow }>();
  const { data: b, error, refetch } = useQuery({ queryKey: ["book", id], queryFn: () => api.get<BookDetail>(`/library/books/${id}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!b) return <PageSkeleton />;
  const close = () => setOpen(undefined);
  const refresh = () => Promise.all([["book", id], ["grid"], ["lookup"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const manage = can("library.manage");
  return (
    <>
      <PageHeader title={b.title} description={b.author} media={<span aria-hidden data-area={tintOf(b.title)} className="relative flex h-16 w-12 shrink-0 items-center justify-center rounded-l-sm rounded-r-md bg-area text-area-contrast shadow-md before:absolute before:inset-y-0 before:left-1.5 before:w-px before:bg-white/35"><BookOpen className="size-5" /></span>} actions={manage && <><Button size="sm" variant="outline" onClick={() => setOpen("delete")}><Trash2 /> Delete</Button><Button size="sm" variant="outline" onClick={() => setOpen("edit")}><Pencil /> Edit</Button><Button size="sm" onClick={() => setOpen("copies")}><CopyPlus /> Add copies</Button></>} />
      <div className="stagger grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
        <Panel title="Details" icon={Info}>
          <div className="flex items-center gap-4 border-b px-4 py-4"><Ring size={72} stroke={8} value={share(b.availableCopies, b.totalCopies)} tone={b.availableCopies ? "good" : "bad"}><span className="text-lg font-semibold">{b.availableCopies}</span></Ring><p className="text-sm"><span className="block font-semibold">{b.availableCopies ? "On the shelf" : "None on the shelf"}</span><span className="text-xs text-muted-foreground">{b.availableCopies ? "Ready to lend" : "Every copy is out or set aside"}</span></p></div>
          <Facts items={[["Category", b.category?.name], ["ISBN", b.isbn], ["Publisher", b.publisher], ["Year published", b.publicationYear], ["Edition", b.edition], ["Shelf", b.shelfLocation], ["Available", `${b.availableCopies} of ${b.totalCopies}`]]} />
        </Panel>
        <div className="min-w-0 space-y-4">
        <Panel title="Copies" icon={Copy}>
          {b.copies.length === 0 ? <EmptyState title="No copies yet" className="py-8" /> : (
            <ul className="sheet-rows divide-y">
              {b.copies.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span className="min-w-0"><span className="font-medium tabular-nums">{c.accessionNumber}</span>{c.conditionNote && <span className="ml-2 text-xs text-muted-foreground">{c.conditionNote}</span>}</span>
                  <span className="flex items-center gap-2">
                    <StatusBadge status={c.status} />
                    {manage && c.status !== "issued" && <Button size="sm" variant="ghost" aria-label={`Change status of ${c.accessionNumber}`} onClick={() => setOpen({ copy: c })}>Change</Button>}
                    {can("library.issue") && c.status === "available" && <Button size="sm" variant="outline" aria-label={`Issue ${c.accessionNumber}`} onClick={() => setOpen({ issue: c })}><BookPlus /> Issue</Button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {b.activeIssues.length > 0 && (
          <Panel title="Currently issued" icon={BookMarked}>
            <ul className="sheet-rows divide-y">
              {b.activeIssues.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span className="flex items-center gap-3"><PersonMark name={i.student?.fullName ?? i.employee?.fullName ?? "?"} /><span><span className="block font-medium">{i.student?.fullName ?? i.employee?.fullName}</span><span className="text-xs text-muted-foreground">{i.copy.accessionNumber}</span></span></span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">Issued {formatDate(i.issuedOn)}, due {formatDate(i.dueOn)}{i.dueOn < localToday() && <StatusBadge status="overdue" />}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        </div>
      </div>
      {open === "edit" && <FormModal size="md" title="Edit book" description={b.title} groups={[{ fields: bookFields }]} schema={editSchema} record={b as unknown as Values} submitLabel="Save changes" onClose={close} onSubmit={async (v) => { await api.patch(`/library/books/${id}`, v); toast.success("Changes saved"); await refresh(); }} />}
      {open === "delete" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Delete ${b.title}?`} description="The book leaves the catalogue. Its lending history is kept. A book with issued copies cannot be deleted." confirmLabel="Delete" onConfirm={async () => { await api.delete(`/library/books/${id}`); toast.success("Book deleted"); await client.invalidateQueries({ queryKey: ["grid"] }); router.push("/app/library"); }} />}
      {open === "copies" && (
        <FormModal title="Add copies" description={b.title} schema={copiesSchema} defaults={{ count: "1", accessionPrefix: "ACC" }} submitLabel="Add copies" onClose={close}
          groups={[{ fields: [{ name: "count", label: "Number of copies", kind: "number", required: true }, { name: "accessionPrefix", label: "Number starts with", required: true }, { name: "conditionNote", label: "Condition" }] }]}
          onSubmit={async (v) => { await api.post(`/library/books/${id}/copies`, v); toast.success("Copies added"); await refresh(); }}
        />
      )}
      {typeof open === "object" && "issue" in open && <IssueModal copy={open.issue} title={b.title} onClose={close} onDone={refresh} />}
      {typeof open === "object" && "copy" in open && (
        <FormModal title={`Change ${open.copy.accessionNumber}`} description="Lost and damaged copies cannot be lent." schema={copySchema} record={{ ...open.copy }} submitLabel="Save changes" onClose={close}
          groups={[{ fields: [{ name: "status", label: "Status", kind: "select", options: asOptions(["available", "damaged", "lost"]), required: true }, { name: "conditionNote", label: "Condition" }] }]}
          onSubmit={async (v) => { await api.patch(`/library/copies/${open.copy.id}`, v); toast.success("Copy updated"); await refresh(); }}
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
  const refresh = () => Promise.all([["grid"], ["lookup"], ["book"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const staff = can("library.issue");
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "book-issues", title: "Book issues", endpoint: "/library/issues", defaultSort: "issuedOn:desc", empty: { title: "No issued books" },
    rowActions: staff ? [
      { label: "Return book", icon: RotateCcw, onSelect: (r) => setReturning(r), visible: (r) => r.status === "issued" },
      { label: "Mark fine paid", icon: Check, onSelect: (r) => setPaying(r), visible: (r) => Number(r.fineAmount) > 0 && !r.finePaid },
    ] : [],
    columns: [
      { key: "title", header: "Book", type: "text", width: 210, pinned: "start" },
      { key: "accessionNumber", header: "Copy", type: "text", width: 120 },
      { key: "studentName", header: "Student", type: "text", width: 170, mark: "person" },
      ...(staff ? [{ key: "employeeName", header: "Staff", type: "text", width: 170, mark: "person" } as const] : []),
      { key: "issuedOn", header: "Issued", type: "date", width: 120 },
      { key: "dueOn", header: "Due", type: "date", width: 120 },
      { key: "returnedOn", header: "Returned", type: "date", width: 120 },
      { key: "fineAmount", header: "Fine", type: "money", width: 130, render: (r) => (Number(r.fineAmount) > 0 ? `${formatMoney(String(r.fineAmount))}${r.finePaid ? " (paid)" : ""}` : "") },
      { key: "status", header: "Status", type: "enum", width: 120, options: asOptions(["issued", "returned", "lost"]), render: (r) => <StatusBadge status={r.status === "issued" && String(r.dueOn) < localToday() ? "overdue" : String(r.status)} /> },
    ],
  }), [staff]);
  return (
    <>
      <PageHeader title="Issued books" description={staff ? "Issue, return and track overdue books" : "Your borrowed books"} actions={staff && <Button size="sm" onClick={() => setIssuing(true)}><BookPlus /> Issue book</Button>} />
      <CommonDataGrid config={config} />
      {issuing && <IssueModal onClose={() => setIssuing(false)} onDone={refresh} />}
      {returning && (
        <FormModal title="Return book" description={`${String(returning.title)} (${String(returning.accessionNumber)}), due ${formatDate(String(returning.dueOn))}`} schema={returnSchema} defaults={{ returnedOn: localToday(), fineAmount: "0.00" }} submitLabel="Save return" onClose={() => setReturning(undefined)}
          groups={[{ fields: [
            { name: "returnedOn", label: "Return date", kind: "date", required: true, min: String(returning.issuedOn), max: localToday },
            { name: "fineAmount", label: "Fine", required: true, hint: "0 if there is none" },
            { name: "finePaid", label: "Fine paid now", kind: "switch", showIf: (v) => Number(v.fineAmount) > 0 },
            { name: "lost", label: "The copy is lost", kind: "switch", hint: "It can no longer be lent." },
            { name: "note", label: "Note" },
          ] }]}
          onSubmit={async (v) => { await api.post(`/library/issues/${returning.id}/return`, { ...v, finePaid: Number(v.fineAmount) > 0 && v.finePaid }); toast.success(v.lost ? "Copy marked as lost" : "Book returned"); await refresh(); }}
        />
      )}
      {paying && <ConfirmDialog open onOpenChange={(o) => !o && setPaying(undefined)} title="Mark fine as paid?" description={`Record ${formatMoney(String(paying.fineAmount))} as paid for ${String(paying.title)}.`} confirmLabel="Mark paid" onConfirm={async () => { await api.post(`/library/issues/${paying.id}/pay-fine`); toast.success("Fine marked paid"); await refresh(); }} />}
    </>
  );
}
