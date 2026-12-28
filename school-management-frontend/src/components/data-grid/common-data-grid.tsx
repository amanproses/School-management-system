"use client";
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  columnOrderingFeature, columnPinningFeature, columnResizingFeature, columnSizingFeature, columnVisibilityFeature, rowSelectionFeature, rowSortingFeature,
  tableFeatures, useTable, type ColumnDef, type Header, type Updater,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Ellipsis, Search, SearchX, TextSearch, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/feedback/loaders";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, messageOf } from "@/lib/api";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ColumnManager, reorder } from "./column-manager";
import { FilterBuilder, optionsOf, Picker } from "./filter-builder";
import { SavedViews } from "./saved-views";
import { ACTIONS, applyView, buildQuery, defaultState, emptyFilter, formatSort, parseSort, readUrl, SELECT, writeUrl } from "./state";
import type { CommonDataGridProps, GridColumn, GridConfig, GridRow, GridState, SavedView } from "./types";

const features = tableFeatures({ columnSizingFeature, columnResizingFeature, columnOrderingFeature, columnPinningFeature, columnVisibilityFeature, rowSelectionFeature, rowSortingFeature });
type Features = typeof features;
const rowHeight = { compact: "h-8", standard: "h-10", comfortable: "h-13" };
const NO_ROWS: never[] = [];
const resolve = <T,>(updater: Updater<T>, current: T) => (typeof updater === "function" ? (updater as (old: T) => T)(current) : updater);

const phone = "(max-width: 640px)";
const useIsPhone = () => useSyncExternalStore((fn) => { const m = window.matchMedia(phone); m.addEventListener("change", fn); return () => m.removeEventListener("change", fn); }, () => window.matchMedia(phone).matches, () => false);

function useDebounced<T>(value: T, delay = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), delay); return () => clearTimeout(t); }, [value, delay]);
  return settled;
}

export function CommonDataGrid<R extends GridRow>(props: CommonDataGridProps<R>) {
  const { module } = props.config;
  const views = useQuery({ queryKey: ["grid-views", module], queryFn: () => api.get<SavedView[]>(`/grid-views?module=${module}`), staleTime: 60_000, enabled: !props.embedded });
  // The default view decides the first request, so it is read before the list loads. If it fails, the standard layout still works.
  if (views.isPending && !props.embedded) return <GridSkeleton />;
  return <Grid {...props} views={views.data ?? NO_ROWS} />;
}

function Grid<R extends GridRow>({ config, data: given, loading, error: givenError, toolbar, embedded = false, views }: CommonDataGridProps<R> & { views: SavedView[] }) {
  const session = useSession();
  const isPhone = useIsPhone();
  const base = useMemo(() => defaultState(config), [config]);
  const [state, setState] = useState<GridState>(() => {
    const start = applyView(base, views.find((v) => v.isDefault));
    return embedded ? start : readUrl(start, new URLSearchParams(window.location.search));
  });
  const [selection, setSelection] = useState<Record<string, true>>({});
  const [columnSearch, setColumnSearch] = useState(() => Object.values(state.columnFilters).some(Boolean));
  const [exporting, setExporting] = useState(false);

  const columns = useMemo(() => config.columns.filter((c) => session.can(c.permission)), [config.columns, session]);
  const queryable = useMemo(() => columns.filter((c) => c.queryable !== false), [columns]);
  const update = useCallback((patch: Partial<GridState>) => {
    // A different result set makes the page number and the selection meaningless.
    const newResult = "search" in patch || "filter" in patch || "columnFilters" in patch;
    if (newResult) setSelection({});
    setState((s) => ({ ...s, ...(newResult || "sort" in patch || "pageSize" in patch ? { page: 1 } : {}), ...patch }));
  }, []);

  const debounced = useDebounced(state);
  useEffect(() => {
    if (embedded) return;
    const query = writeUrl(debounced, new URLSearchParams(window.location.search));
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }, [debounced, embedded]);

  const query = useMemo(() => buildQuery({ search: debounced.search, sort: state.sort, filter: debounced.filter, columnFilters: debounced.columnFilters }, queryable).toString(), [debounced, state.sort, queryable]);
  const path = `${config.endpoint}?${new URLSearchParams([...new URLSearchParams(query), ["page", String(state.page)], ["pageSize", String(state.pageSize)]])}`;
  const own = useQuery({ queryKey: ["grid", config.endpoint, path], queryFn: () => api.page<R>(path), enabled: !given && !loading && givenError === undefined, placeholderData: keepPreviousData });
  const page = given ?? own.data;
  const error = givenError ?? own.error;
  const waiting = loading ?? (!page && !error);
  const rows = page?.rows ?? (NO_ROWS as R[]);
  const total = page?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / state.pageSize));

  const rowActions = (config.rowActions ?? []).filter((a) => session.can(a.permission));
  const bulkActions = (config.bulkActions ?? []).filter((a) => session.can(a.permission));
  const defs = useMemo<ColumnDef<Features, R>[]>(() => columns.map((c) => ({ id: c.key, accessorFn: (row: R) => row[c.key], header: c.header, size: c.width ?? 160, minSize: 72, maxSize: 640, enableSorting: c.queryable !== false })), [columns]);
  const hasSelect = bulkActions.length > 0;
  const allDefs = useMemo<ColumnDef<Features, R>[]>(() => [
    ...(hasSelect ? [{ id: SELECT, header: "", size: 40, enableSorting: false, enableResizing: false } as ColumnDef<Features, R>] : []),
    ...defs,
    ...(rowActions.length ? [{ id: ACTIONS, header: "", size: 48, enableSorting: false, enableResizing: false } as ColumnDef<Features, R>] : []),
  ], [defs, hasSelect, rowActions.length]);

  const table = useTable({
    features, columns: allDefs, data: rows, getRowId: (row: R) => row.id,
    columnResizeMode: "onChange", manualSorting: true, enableMultiSort: true, maxMultiSortColCount: 5,
    state: {
      columnOrder: [SELECT, ...state.columnOrder, ACTIONS],
      columnVisibility: state.columnVisibility,
      columnSizing: state.columnSizing,
      columnPinning: isPhone ? { start: [], end: [] } : { start: [SELECT, ...state.columnPinning.start], end: [...state.columnPinning.end, ACTIONS] },
      rowSelection: selection,
      sorting: parseSort(state.sort),
    },
    onColumnSizingChange: (u) => setState((s) => ({ ...s, columnSizing: resolve(u, s.columnSizing) })),
    onRowSelectionChange: setSelection,
    onSortingChange: (u) => update({ sort: formatSort(resolve(u, parseSort(state.sort))) }),
  });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const selectedIds = Object.keys(selection).filter((id) => selection[id]);
  const filtered = Boolean(debounced.search || debounced.filter.conditions.length || Object.values(debounced.columnFilters).some(Boolean));

  const exportAs = async (format: "csv" | "xlsx" | "pdf") => {
    setExporting(true);
    try {
      const params = new URLSearchParams(query);
      params.set("format", format);
      params.set("columns", table.getVisibleLeafColumns().map((c) => c.id).filter((id) => byKey.get(id) && byKey.get(id)!.queryable !== false).join(","));
      await api.download(`${config.endpoint}/export?${params}`);
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setExporting(false);
    }
  };
  const clear = () => update({ search: "", filter: emptyFilter, columnFilters: {} });

  return (
    <section aria-label={config.title} className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b p-2">
        <div className="relative w-full sm:w-64">
          <Search aria-hidden className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="h-7 pl-7" aria-label={`Search ${config.title}`} placeholder={config.searchPlaceholder ?? "Search"} value={state.search} onChange={(e) => update({ search: e.target.value })} />
        </div>
        {!embedded && <><FilterBuilder filter={state.filter} columns={queryable} onChange={(filter) => update({ filter })} />
        <Button variant="outline" size="sm" aria-pressed={columnSearch} onClick={() => { if (columnSearch) update({ columnFilters: {} }); setColumnSearch(!columnSearch); }}><TextSearch /> Column search</Button></>}
        {filtered && <Button variant="ghost" size="sm" onClick={clear}><X /> Clear</Button>}
        {own.isFetching && page && <Spinner className="text-muted-foreground" />}
        {!embedded && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {toolbar}
          <ColumnManager columns={columns} state={state} update={update} />
          <SavedViews module={config.module} views={views} state={state} onApply={(v) => { setSelection({}); setState(applyView(base, v)); }} onReset={() => { setSelection({}); setState(base); }} />
          {session.can(config.exportPermission ?? "reports.export") && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={exporting || total === 0} />}>{exporting ? <Spinner /> : <Download />} Export</DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {([["csv", "CSV"], ["xlsx", "Excel"], ["pdf", "PDF"]] as const).map(([format, label]) => <DropdownMenuItem key={format} onClick={() => void exportAs(format)}>{label}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>}
      </div>
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-accent px-3 py-1.5 text-sm">
          <span className="font-medium">{selectedIds.length} selected</span>
          {bulkActions.map((a) => <Button key={a.label} variant={a.destructive ? "destructive" : "outline"} size="sm" onClick={() => void Promise.resolve(a.onSelect(selectedIds)).then(() => setSelection({}), (e: unknown) => toast.error(messageOf(e)))}>{a.icon && <a.icon />}{a.label}</Button>)}
          <Button variant="ghost" size="sm" onClick={() => setSelection({})}>Clear selection</Button>
        </div>
      )}
      {error && !page ? <ErrorState error={error} onRetry={() => void own.refetch()} /> : (
        <div className={cn("relative overflow-auto", embedded ? "max-h-96 min-h-28" : "max-h-[calc(100dvh-15rem)] min-h-48")} tabIndex={0} role="region" aria-label={`${config.title} table, scrollable`}>
          <DndContext id={`grid-${config.module}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => update({ columnOrder: reorder(state.columnOrder, e) })}>
            <table aria-busy={own.isFetching} className="border-separate border-spacing-0 text-sm" style={{ width: table.getTotalSize(), minWidth: "100%", tableLayout: "fixed" }}>
              <thead>
                <tr>
                  <SortableContext items={headers.map((h) => h.id)} strategy={horizontalListSortingStrategy}>
                    {headers.map((h) => h.id === SELECT ? (
                      <th key={h.id} scope="col" style={pinStyle(h.column, 3)} className="sticky top-0 z-20 h-9 border-b bg-card px-3 text-left">
                        <Checkbox aria-label="Select all rows on this page" checked={table.getIsAllPageRowsSelected()} indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()} onCheckedChange={(on) => table.toggleAllPageRowsSelected(on)} />
                      </th>
                    ) : h.id === ACTIONS ? <th key={h.id} scope="col" style={pinStyle(h.column, 3)} className="sticky top-0 z-20 border-b border-l bg-card"><span className="sr-only">Actions</span></th>
                      : <HeaderCell key={h.id} header={h} multi={parseSort(state.sort).length > 1} numeric={isNumeric(byKey.get(h.id))} />)}
                  </SortableContext>
                </tr>
                {columnSearch && (
                  <tr>{headers.map((h) => {
                    const c = byKey.get(h.id);
                    return <td key={h.id} style={pinStyle(h.column, 2)} className="sticky top-9 z-10 border-b bg-muted p-1">{c && c.queryable !== false && <ColumnSearch column={c} value={state.columnFilters[c.key] ?? ""} onChange={(v) => update({ columnFilters: { ...state.columnFilters, [c.key]: v } })} />}</td>;
                  })}</tr>
                )}
              </thead>
              <tbody className={cn("transition-opacity", own.isPlaceholderData && "opacity-60")}>
                {waiting ? Array.from({ length: embedded ? 3 : 8 }, (_, i) => <tr key={i}>{headers.map((h) => <td key={h.id} className={cn("border-b px-3", rowHeight[state.density])}><Skeleton className="h-3.5 w-3/4" /></td>)}</tr>)
                  : table.getRowModel().rows.map((row) => (
                    <tr key={row.id} aria-selected={hasSelect ? row.getIsSelected() : undefined} className="group">
                      {row.getVisibleCells().map((cell) => {
                        const c = byKey.get(cell.column.id);
                        const first = c && config.onRowOpen && cell.column.id === state.columnOrder.find((k) => state.columnVisibility[k] !== false && byKey.has(k));
                        const content = c ? <CellValue column={c} row={row.original} session={session} /> : null;
                        return (
                          <td key={cell.id} style={pinStyle(cell.column, 1)} className={cn("border-b bg-card group-hover:bg-muted group-aria-selected:bg-accent", cell.column.id === ACTIONS ? "border-l px-2 text-center" : cell.column.id === SELECT ? "px-3" : "truncate px-3", rowHeight[state.density], isNumeric(c) && "text-right tabular-nums")}>
                            {cell.column.id === SELECT ? <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={(on) => row.toggleSelected(on)} />
                              : cell.column.id === ACTIONS ? <RowMenu row={row.original} actions={rowActions} />
                                : first ? <button type="button" onClick={() => config.onRowOpen!(row.original)} className="max-w-full truncate rounded text-left font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{content}</button> : content}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
          </DndContext>
          {!waiting && rows.length === 0 && (filtered
            ? <EmptyState icon={SearchX} title="No matching records" description="Try a different search or remove a filter." action={<Button variant="outline" size="sm" onClick={clear}>Clear search and filters</Button>} />
            : <EmptyState title={config.empty?.title ?? "Nothing here yet"} description={config.empty?.description} action={config.empty?.action} />)}
        </div>
      )}
      <Pagination state={state} total={total} pages={pages} update={update} />
      {error && page ? <p role="alert" className="border-t px-3 py-2 text-sm text-destructive">Could not refresh: {messageOf(error)}</p> : null}
    </section>
  );
}

const isNumeric = (c: { type: string } | undefined) => c?.type === "number" || c?.type === "money";
interface PinnedColumn { getIsPinned: () => false | "start" | "end"; getStart: (p: "start") => number; getAfter: (p: "end") => number; getSize: () => number }
function pinStyle(column: PinnedColumn, layer: number): CSSProperties {
  const side = column.getIsPinned();
  if (!side) return { width: column.getSize() };
  return { width: column.getSize(), position: "sticky", zIndex: layer * 10 + 5, ...(side === "start" ? { insetInlineStart: column.getStart("start") } : { insetInlineEnd: column.getAfter("end") }) };
}
function HeaderCell<R extends GridRow>({ header, multi, numeric }: { header: Header<Features, R, unknown>; multi: boolean; numeric: boolean }) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: header.id });
  const direction = header.column.getIsSorted();
  const label = String(header.column.columnDef.header);
  const resize = header.getResizeHandler();
  const nudge = (by: number) => header.getContext().table.setColumnSizing((s) => ({ ...s, [header.id]: Math.min(640, Math.max(72, header.getSize() + by)) }));
  return (
    <th ref={setNodeRef} scope="col" aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
      style={{ ...pinStyle(header.column, 3), transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.7 : 1 }} className="group/th sticky top-0 z-20 h-9 border-b bg-card p-0 text-left">
      {/* Dragging uses the pointer here. The Columns menu offers the same reordering by keyboard. */}
      <div {...listeners} className="h-full">
        <button type="button" disabled={!header.column.getCanSort()} onClick={header.column.getToggleSortingHandler()} title={header.column.getCanSort() ? "Sort. Hold Shift to sort by more than one column." : undefined}
          className={cn("flex h-full w-full items-center gap-1 px-3 text-xs font-medium text-secondary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", numeric && "justify-end")}>
          <span className="truncate">{label}</span>
          {direction === "asc" && <ArrowUp aria-hidden className="size-3 shrink-0" />}
          {direction === "desc" && <ArrowDown aria-hidden className="size-3 shrink-0" />}
          {direction && multi && <span className="text-[10px] text-muted-foreground">{header.column.getSortIndex() + 1}</span>}
        </button>
      </div>
      <div role="separator" aria-orientation="vertical" aria-label={`Resize ${label}`} aria-valuenow={header.getSize()} aria-valuemin={72} aria-valuemax={640} tabIndex={0} onMouseDown={resize} onTouchStart={resize}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") nudge(-16); if (e.key === "ArrowRight") nudge(16); }}
        className="absolute top-1.5 right-0 bottom-1.5 w-1 cursor-col-resize touch-none rounded bg-border opacity-0 outline-none group-hover/th:opacity-100 hover:bg-primary focus-visible:bg-primary focus-visible:opacity-100" />
    </th>
  );
}
function ColumnSearch<R extends GridRow>({ column, value, onChange }: { column: GridColumn<R>; value: string; onChange: (v: string) => void }) {
  const label = `Search ${column.header}`;
  if (column.type === "enum" || column.type === "boolean") return <Picker label={label} className="h-7 w-full bg-card" value={value} options={[{ value: "", label: "All" }, ...optionsOf(column)]} onChange={onChange} />;
  return <Input aria-label={label} type={column.type === "text" ? "search" : column.type === "date" || column.type === "datetime" ? "date" : "number"} step="any" value={value} onChange={(e) => onChange(e.target.value)} className="h-7 bg-card px-2 text-xs" />;
}
function CellValue<R extends GridRow>({ column, row, session }: { column: GridColumn<R>; row: R; session: ReturnType<typeof useSession> }): ReactNode {
  if (column.render) return column.render(row);
  const value = row[column.key];
  if (value === null || value === undefined || value === "") return <span className="text-muted-foreground" aria-label="Empty">–</span>;
  const { locale, timezone, currency } = session.school ?? {};
  switch (column.type) {
    case "date": return formatDate(String(value), locale);
    case "datetime": return formatDateTime(String(value), locale, timezone);
    case "money": return formatMoney(String(value), currency, locale);
    case "boolean": return value ? "Yes" : "No";
    case "enum": return column.options?.find((o) => o.value === value)?.label ?? humanize(String(value));
    default: return <span title={String(value)}>{String(value)}</span>;
  }
}
function RowMenu<R extends GridRow>({ row, actions }: { row: R; actions: NonNullable<GridConfig<R>["rowActions"]> }) {
  const shown = actions.filter((a) => a.visible?.(row) ?? true);
  if (!shown.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Row actions" />}><Ellipsis /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">{shown.map((a) => <DropdownMenuItem key={a.label} variant={a.destructive ? "destructive" : "default"} onClick={() => a.onSelect(row)}>{a.icon && <a.icon />}{a.label}</DropdownMenuItem>)}</DropdownMenuContent>
    </DropdownMenu>
  );
}
function Pagination({ state, total, pages, update }: { state: GridState; total: number; pages: number; update: (p: Partial<GridState>) => void }) {
  const from = total ? (state.page - 1) * state.pageSize + 1 : 0;
  const to = Math.min(total, state.page * state.pageSize);
  const beyond = state.page > pages;
  const timer = useRef(false);
  // Deleting the last row of the last page would otherwise leave an empty page.
  useEffect(() => {
    if (beyond && total > 0 && !timer.current) { timer.current = true; update({ page: pages }); }
    if (!beyond) timer.current = false;
  }, [beyond, total, pages, update]);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-secondary-foreground">
      <span aria-live="polite">{total ? `${from}–${to} of ${total.toLocaleString("en-IN")}` : "0 records"}</span>
      <div className="flex items-center gap-2">
        <span className="hidden sm:inline">Rows</span>
        <Picker label="Rows per page" value={String(state.pageSize)} options={[10, 25, 50, 100].map((n) => ({ value: String(n), label: String(n) }))} onChange={(v) => update({ pageSize: Number(v) })} />
        <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })}><ChevronLeft /></Button>
        <span>Page {state.page} of {pages}</span>
        <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={state.page >= pages} onClick={() => update({ page: state.page + 1 })}><ChevronRight /></Button>
      </div>
    </div>
  );
}
export function GridSkeleton() {
  return (
    <div role="status" aria-label="Loading table" className="rounded-lg border bg-card">
      <div className="flex gap-2 border-b p-2"><Skeleton className="h-7 w-64" /><Skeleton className="h-7 w-20" /></div>
      <div className="space-y-4 p-3">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-3.5 w-full" />)}</div>
    </div>
  );
}
