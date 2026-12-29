"use client";
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  columnOrderingFeature, columnPinningFeature, columnResizingFeature, columnSizingFeature, columnVisibilityFeature, rowSelectionFeature, rowSortingFeature,
  tableFeatures, useTable, type ColumnDef, type Header, type Updater,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronLeft, ChevronRight, Download, Ellipsis, Eye, Minus, Search, SearchX, TextSearch, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/feedback/loaders";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PersonMark, ThingMark } from "@/components/visual/person";
import { api, messageOf } from "@/lib/api";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ColumnManager, reorder } from "./column-manager";
import { ColumnFilterPopover, FilterBuilder, optionsOf, Picker } from "./filter-builder";
import { SavedViews } from "./saved-views";
import { ACTIONS, applyView, buildQuery, defaultState, emptyFilter, formatSort, parseSort, readUrl, ROW_NUM, SELECT, writeUrl } from "./state";
import type { CommonDataGridProps, FilterGroup, GridColumn, GridRow, GridState, RowAction, SavedView } from "./types";

const features = tableFeatures({ columnSizingFeature, columnResizingFeature, columnOrderingFeature, columnPinningFeature, columnVisibilityFeature, rowSelectionFeature, rowSortingFeature });
type Features = typeof features;
const headerBg = "bg-[color-mix(in_srgb,var(--area)_8%,var(--card))]";
const rowHeight = { compact: "h-9", standard: "h-12", comfortable: "h-14" };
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
  const columns = useMemo(() => config.columns.filter((c) => session.can(c.permission)), [config.columns, session]);
  const queryable = useMemo(() => columns.filter((c) => c.queryable !== false), [columns]);
  const allowedSortKeys = useMemo(() => new Set(queryable.map((c) => c.key)), [queryable]);
  const base = useMemo(() => defaultState(config), [config]);
  const [state, setState] = useState<GridState>(() => {
    const start = applyView(base, views.find((v) => v.isDefault), allowedSortKeys);
    return embedded ? start : readUrl(start, new URLSearchParams(window.location.search), allowedSortKeys);
  });
  const [selection, setSelection] = useState<Record<string, true>>({});
  const [columnSearch, setColumnSearch] = useState(() => !embedded || Object.values(state.columnFilters).some(Boolean));
  const [exporting, setExporting] = useState(false);

  const update = useCallback((patch: Partial<GridState>) => {
    // A different result set makes the page number and the selection meaningless.
    const newResult = "search" in patch || "filter" in patch || "columnFilters" in patch;
    if (newResult) setSelection({});
    setState((s) => ({ ...s, ...(newResult || "sort" in patch || "pageSize" in patch ? { page: 1 } : {}), ...patch }));
  }, []);

  const debounced = useDebounced(state);
  useEffect(() => {
    if (embedded) return;
    const query = writeUrl(debounced, new URLSearchParams(window.location.search), base.sort);
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }, [debounced, embedded, base.sort]);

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
  const hasViewIcon = Boolean(config.onRowOpen && !rowActions.some((a) => /^(view|open)\b/i.test(a.label)));
  const hasActionsCol = rowActions.length > 0 || hasViewIcon;
  const actionsWidth = Math.max(96, Math.min(184, ((hasViewIcon ? 1 : 0) + Math.min(rowActions.length, 4)) * 32 + 24));

  const defs = useMemo<ColumnDef<Features, R>[]>(() => columns.map((c) => ({ id: c.key, accessorFn: (row: R) => row[c.key], header: c.header, size: c.type === "date" || c.type === "datetime" ? Math.max(c.width ?? 0, 168) : (c.width ?? 165), minSize: 88, maxSize: 640, enableSorting: c.queryable !== false })), [columns]);
  const hasSelect = bulkActions.length > 0;
  const allDefs = useMemo<ColumnDef<Features, R>[]>(() => [
    { id: ROW_NUM, header: "#", size: 48, enableSorting: false, enableResizing: false } as ColumnDef<Features, R>,
    ...(hasSelect ? [{ id: SELECT, header: "", size: 42, enableSorting: false, enableResizing: false } as ColumnDef<Features, R>] : []),
    ...defs,
    ...(hasActionsCol ? [{ id: ACTIONS, header: "Actions", size: actionsWidth, enableSorting: false, enableResizing: false } as ColumnDef<Features, R>] : []),
  ], [defs, hasSelect, hasActionsCol, actionsWidth]);

  const table = useTable({
    features, columns: allDefs, data: rows, getRowId: (row: R) => row.id,
    columnResizeMode: "onChange", manualSorting: true, enableMultiSort: true, maxMultiSortColCount: 5,
    state: {
      columnOrder: [ROW_NUM, SELECT, ...state.columnOrder, ACTIONS],
      columnVisibility: state.columnVisibility,
      columnSizing: state.columnSizing,
      columnPinning: isPhone ? { start: [], end: [] } : { start: [ROW_NUM, SELECT, ...state.columnPinning.start], end: [...state.columnPinning.end, ACTIONS] },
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
  const firstVisibleDataKey = state.columnOrder.find((k) => state.columnVisibility[k] !== false && byKey.has(k));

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
  const headerRowSpan = columnSearch ? 2 : 1;

  return (
    <section aria-label={config.title} className="erp-card overflow-hidden rounded-xl">
      <div className="relative flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2.5">
        {own.isFetching && page && <span aria-hidden className="absolute inset-x-0 -bottom-px z-10 h-0.5 overflow-hidden"><span className="load-line block h-full w-1/4 rounded-full bg-area" /></span>}
        <div className="relative w-full sm:w-72">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" maxLength={100} className="h-8.5 rounded-lg bg-muted/50 pl-8 text-[13px] shadow-none focus-visible:bg-card" aria-label={`Search ${config.title}`} placeholder={config.searchPlaceholder ?? "Search"} value={state.search} onChange={(e) => update({ search: e.target.value })} />
        </div>
        {toolbar}
        
        {!embedded && (
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <FilterBuilder filter={state.filter} columns={queryable} onChange={(filter) => update({ filter })} />
            {filtered && (
              <Button variant="outline" size="sm" onClick={clear} className="text-muted-foreground hover:text-foreground">
                <X /> Clear
              </Button>
            )}
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Column search"
              aria-pressed={columnSearch}
              title={columnSearch ? "Hide column filters" : "Show column filters"}
              className={cn(columnSearch && "border-area/40 bg-area/12 text-area")}
              onClick={() => {
                if (columnSearch) update({ columnFilters: {} });
                setColumnSearch(!columnSearch);
              }}
            >
              <TextSearch />
            </Button>
            <SavedViews module={config.module} views={views} state={state} onApply={(v) => { setSelection({}); setState(applyView(base, v, allowedSortKeys)); }} onReset={() => { setSelection({}); setState(base); }} />
            {session.can(config.exportPermission ?? "reports.export") && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={exporting || total === 0} />}>{exporting ? <Spinner /> : <Download />} Export</DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {([["csv", "CSV"], ["xlsx", "Excel"], ["pdf", "PDF"]] as const).map(([format, label]) => <DropdownMenuItem key={format} onClick={() => void exportAs(format)}>{label}</DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <ColumnManager columns={columns} state={state} update={update} />
          </div>
        )}
      </div>
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 tab-in border-b border-area/25 bg-area/10 px-4 py-2 text-sm">
          <span className="inline-flex items-center rounded-full bg-area px-2.5 py-0.5 text-xs font-semibold text-area-contrast">{selectedIds.length} selected</span>
          {bulkActions.map((a) => <Button key={a.label} variant={a.destructive ? "destructive" : "outline"} size="sm" onClick={() => void Promise.resolve(a.onSelect(selectedIds)).then(() => setSelection({}), (e: unknown) => toast.error(messageOf(e)))}>{a.icon && <a.icon />}{a.label}</Button>)}
          <Button variant="ghost" size="sm" onClick={() => setSelection({})}>Clear selection</Button>
        </div>
      )}
      {error && !page ? <ErrorState error={error} onRetry={() => void own.refetch()} /> : (
        <div className={cn("relative overflow-auto", embedded ? "max-h-96 min-h-28" : "max-h-[calc(100dvh-17.5rem)] min-h-32")} tabIndex={0} role="region" aria-label={`${config.title} table, scrollable`}>
          <DndContext id={`grid-${config.module}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => update({ columnOrder: reorder(state.columnOrder, e) })}>
            <table aria-busy={own.isFetching} className="border-separate border-spacing-0 text-sm" style={{ width: table.getTotalSize(), minWidth: "100%", tableLayout: "fixed" }}>
              <thead>
                <tr>
                  <SortableContext items={headers.filter((h) => h.id !== ROW_NUM && h.id !== SELECT && h.id !== ACTIONS).map((h) => h.id)} strategy={horizontalListSortingStrategy}>
                    {headers.map((h) => h.id === ROW_NUM ? (
                      <th key={h.id} scope="col" rowSpan={headerRowSpan} style={pinStyle(h.column, 4)} className={cn("sticky top-0 z-30 border-b border-border/80 px-2 text-center align-middle text-[13px] font-semibold text-foreground", headerBg)}>
                        #
                      </th>
                    ) : h.id === SELECT ? (
                      <th key={h.id} scope="col" rowSpan={headerRowSpan} style={pinStyle(h.column, 4)} className={cn("sticky top-0 z-30 border-b border-border/80 px-3 text-center align-middle", headerBg)}>
                        <Checkbox aria-label="Select all rows on this page" checked={table.getIsAllPageRowsSelected()} indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()} onCheckedChange={(on) => table.toggleAllPageRowsSelected(on)} />
                      </th>
                    ) : h.id === ACTIONS ? (
                      <th key={h.id} scope="col" rowSpan={headerRowSpan} style={pinStyle(h.column, 4)} className={cn("sticky top-0 z-30 border-b border-border/80 px-3 text-center align-middle text-[13px] font-semibold text-foreground", headerBg)}>
                        Actions
                      </th>
                    ) : (
                      <HeaderCell key={h.id} header={h} numeric={isNumeric(byKey.get(h.id))} multi={parseSort(state.sort).length > 1} />
                    ))}
                  </SortableContext>
                </tr>
                {columnSearch && (
                  <tr>
                    {headers.map((h) => {
                      if (h.id === ROW_NUM || h.id === SELECT || h.id === ACTIONS) return null;
                      const c = byKey.get(h.id);
                      return (
                        <td key={h.id} style={pinStyle(h.column, 2)} className="sticky top-11 z-10 border-b border-border/80 bg-card px-1.5 py-1.5">
                          {c && c.queryable !== false && (
                            <ColumnSearch
                              column={c}
                              value={state.columnFilters[c.key] ?? ""}
                              filter={state.filter}
                              onChange={(v) => update({ columnFilters: { ...state.columnFilters, [c.key]: v } })}
                              onFilterChange={(filter) => update({ filter })}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                )}
              </thead>
              <tbody className={cn("transition-opacity", page && "fade-rows", own.isPlaceholderData && "opacity-60")}>
                {waiting ? Array.from({ length: embedded ? 3 : 8 }, (_, i) => (
                  <tr key={i}>
                    {headers.map((h) => (
                      <td key={h.id} className={cn("border-b border-border/70 px-3", rowHeight[state.density])}>
                        <Skeleton className="h-3.5 w-3/4" />
                      </td>
                    ))}
                  </tr>
                )) : table.getRowModel().rows.map((row, rowIndex) => (
                  <tr key={row.id} aria-selected={hasSelect ? row.getIsSelected() : undefined} className="group" style={{ "--i": rowIndex } as CSSProperties}>
                    {row.getVisibleCells().map((cell) => {
                      const c = byKey.get(cell.column.id);
                      const isFirst = Boolean(c && config.onRowOpen && cell.column.id === firstVisibleDataKey);
                      const content = c ? <CellValue column={c} row={row.original} session={session} /> : null;
                      const rowNum = (state.page - 1) * state.pageSize + rowIndex + 1;
                      return (
                        <td
                          key={cell.id}
                          style={pinStyle(cell.column, 1)}
                          className={cn(
                            "border-b border-border/70 bg-card transition-colors duration-100 group-hover:bg-[color-mix(in_srgb,var(--area)_5%,var(--card))] group-aria-selected:bg-[color-mix(in_srgb,var(--area)_12%,var(--card))]",
                            cell.column.id === ACTIONS ? "px-2 text-center" : cell.column.id === ROW_NUM ? "px-2 text-center text-xs text-muted-foreground tabular-nums" : cell.column.id === SELECT ? "px-3 text-center" : "truncate px-3 text-[13px]",
                            rowHeight[state.density],
                            isNumeric(c) && "text-right tabular-nums",
                          )}
                        >
                          {cell.column.id === ROW_NUM ? rowNum
                            : cell.column.id === SELECT ? <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={(on) => row.toggleSelected(on)} />
                              : cell.column.id === ACTIONS ? <RowActionsCell row={row.original} actions={rowActions} onRowOpen={hasViewIcon ? config.onRowOpen : undefined} />
                                : isFirst ? (
                                  <button type="button" onClick={() => config.onRowOpen!(row.original)} className="max-w-full truncate rounded text-left font-semibold text-foreground outline-none transition-colors hover:text-area hover:underline group-hover:text-area focus-visible:ring-2 focus-visible:ring-ring">
                                    {content}
                                  </button>
                                ) : content}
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
      <Pagination loading={waiting} state={state} total={total} pages={pages} update={update} />
      {error && page ? <p role="alert" className="border-t px-4 py-2 text-sm text-destructive">Could not refresh: {messageOf(error)}</p> : null}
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
function HeaderCell<R extends GridRow>({ header, multi, numeric }: { header: Header<Features, R, unknown>; multi: boolean; /** Its values are aligned to the end, so its label is too */ numeric: boolean }) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: header.id });
  const direction = header.column.getIsSorted();
  const label = String(header.column.columnDef.header);
  const resize = header.getResizeHandler();
  const nudge = (by: number) => header.getContext().table.setColumnSizing((s) => ({ ...s, [header.id]: Math.min(640, Math.max(88, header.getSize() + by)) }));
  return (
    <th
      ref={setNodeRef}
      scope="col"
      aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
      style={{ ...pinStyle(header.column, 3), transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.7 : 1 }}
      className={cn("group/th sticky top-0 z-20 h-11 border-b border-border/80 p-0", headerBg)}
    >
      {/* Dragging uses the pointer here. The Columns menu offers the same reordering by keyboard. */}
      <div {...listeners} className="h-full">
        <button
          type="button"
          disabled={!header.column.getCanSort()}
          onClick={header.column.getToggleSortingHandler()}
          title={header.column.getCanSort() ? "Sort. Hold Shift to sort by more than one column." : undefined}
          className={cn("flex h-full w-full items-center gap-1.5 px-3 text-[13px] font-semibold text-foreground outline-none transition-colors hover:text-area focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:hover:text-foreground", numeric ? "flex-row-reverse justify-start" : "justify-start")}
        >
          <span className="truncate">{label}</span>
          {direction === "asc" && <ArrowUp aria-hidden className="size-3.5 shrink-0 text-area" />}
          {direction === "desc" && <ArrowDown aria-hidden className="size-3.5 shrink-0 text-area" />}
          {!direction && header.column.getCanSort() && <ArrowUpDown aria-hidden className="size-3 shrink-0 text-muted-foreground/50 opacity-0 transition-opacity group-hover/th:opacity-100" />}
          {direction && multi && <span className="text-[10px] text-area">{header.column.getSortIndex() + 1}</span>}
        </button>
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${label}`}
        aria-valuenow={header.getSize()}
        aria-valuemin={88}
        aria-valuemax={640}
        tabIndex={0}
        onMouseDown={resize}
        onTouchStart={resize}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") nudge(-16); if (e.key === "ArrowRight") nudge(16); }}
        className="absolute top-1.5 right-0 bottom-1.5 w-1 cursor-col-resize touch-none rounded bg-border opacity-0 outline-none group-hover/th:opacity-100 hover:bg-area focus-visible:bg-area focus-visible:opacity-100"
      />
    </th>
  );
}
function ColumnSearch<R extends GridRow>({
  column,
  value,
  filter,
  onChange,
  onFilterChange,
}: {
  column: GridColumn<R>;
  value: string;
  filter: FilterGroup;
  onChange: (v: string) => void;
  onFilterChange: (g: FilterGroup) => void;
}) {
  const label = `Search ${column.header}`;
  if (column.type === "enum" || column.type === "boolean") {
    return (
      <Picker
        label={label}
        className="h-8 w-full rounded-md border-border/90 bg-card text-xs shadow-none"
        value={value}
        options={[{ value: "", label: "All" }, ...optionsOf(column)]}
        onChange={onChange}
      />
    );
  }
  const inputType = column.type === "date" || column.type === "datetime" ? "date" : column.type === "number" || column.type === "money" ? "number" : "text";
  return (
    <div className="flex items-center gap-1">
      <Input
        aria-label={label}
        type={inputType}
        step={inputType === "number" ? "any" : undefined}
        min={inputType === "number" ? 0 : undefined}
        maxLength={inputType === "text" ? 100 : undefined}
        placeholder="Search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 min-w-0 flex-1 rounded-md border-border/90 bg-card px-2 text-xs shadow-none placeholder:text-muted-foreground"
      />
      <ColumnFilterPopover
        column={column}
        filter={filter}
        quickValue={value}
        onFilterChange={onFilterChange}
        onQuickClear={() => onChange("")}
      />
    </div>
  );
}
function CellValue<R extends GridRow>({ column, row, session }: { column: GridColumn<R>; row: R; session: ReturnType<typeof useSession> }): ReactNode {
  if (column.render) return column.render(row);
  const value = row[column.key];
  if (column.mark && value) return <span className="flex min-w-0 items-center gap-2.5">{column.mark === "person" ? <PersonMark name={String(value)} size="sm" /> : <ThingMark name={String(value)} />}<span className="truncate" title={String(value)}>{String(value)}</span></span>;
  if (value === null || value === undefined || value === "") return <><span aria-hidden className="text-muted-foreground/60">–</span><span className="sr-only">Empty</span></>;
  const { locale, timezone, currency } = session.school ?? {};
  switch (column.type) {
    case "date": return formatDate(String(value), locale);
    case "datetime": return formatDateTime(String(value), locale, timezone);
    case "money": return formatMoney(String(value), currency, locale);
    case "boolean": return value ? <span className="inline-flex items-center gap-1.5"><Check aria-hidden className="size-3.5 text-success" />Yes</span> : <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Minus aria-hidden className="size-3.5" />No</span>;
    case "enum": return column.options?.find((o) => o.value === value)?.label ?? humanize(String(value));
    default: return <span title={String(value)}>{String(value)}</span>;
  }
}
function RowActionsCell<R extends GridRow>({
  row,
  actions,
  onRowOpen,
}: {
  row: R;
  actions: RowAction<R>[];
  onRowOpen?: (row: R) => void;
}) {
  const shown = actions.filter((a) => a.visible?.(row) ?? true);
  const inlineCandidates = shown.filter((a) => Boolean(a.icon));
  const maxInline = onRowOpen ? 3 : 4;
  const inline = inlineCandidates.slice(0, maxInline);
  const inlineSet = new Set(inline);
  const overflow = shown.filter((a) => !inlineSet.has(a));

  if (!onRowOpen && !shown.length) return null;

  return (
    <div className="flex items-center justify-center gap-0.5">
      {onRowOpen && (
        <button
          type="button"
          onClick={() => onRowOpen(row)}
          aria-label="View"
          title="View"
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-area/12 hover:text-area focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Eye className="size-4" />
        </button>
      )}
      {inline.map((a) => {
        const Icon = a.icon!;
        return (
          <button
            key={a.label}
            type="button"
            onClick={() => a.onSelect(row)}
            aria-label={a.label}
            title={a.label}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              a.destructive ? "hover:bg-destructive/10 hover:text-destructive" : "hover:bg-area/12 hover:text-area",
            )}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
      {overflow.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Row actions" className="size-7 text-muted-foreground hover:text-foreground" />}>
            <Ellipsis className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {overflow.map((a) => (
              <DropdownMenuItem key={a.label} variant={a.destructive ? "destructive" : "default"} onClick={() => a.onSelect(row)}>
                {a.icon && <a.icon />}
                {a.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
function pageList(current: number, total: number): (number | "...")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: (number | "...")[] = [1];
  if (current > 3) items.push("...");
  for (let p = Math.max(2, current - 1); p <= Math.min(total - 1, current + 1); p++) items.push(p);
  if (current < total - 2) items.push("...");
  items.push(total);
  return items;
}
function Pagination({ loading, state, total, pages, update }: { loading: boolean; state: GridState; total: number; pages: number; update: (p: Partial<GridState>) => void }) {
  const from = total ? (state.page - 1) * state.pageSize + 1 : 0;
  const to = Math.min(total, state.page * state.pageSize);
  const beyond = state.page > pages;
  const timer = useRef(false);
  // Deleting the last row of the last page would otherwise leave an empty page.
  useEffect(() => {
    if (beyond && total > 0 && !timer.current) { timer.current = true; update({ page: pages }); }
    if (!beyond) timer.current = false;
  }, [beyond, total, pages, update]);
  const items = pageList(state.page, pages);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-card px-4 py-2.5 text-xs text-muted-foreground">
      <span>
        {loading ? "Loading records" : <>Total records: <strong className="font-semibold text-foreground tabular-nums">{total.toLocaleString("en-IN")}</strong></>}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline">Page size</span>
          <Picker
            label="Rows per page"
            className="h-7 min-w-16 rounded-md border-border/90 bg-card text-xs shadow-none"
            value={String(state.pageSize)}
            options={[10, 25, 50, 100].map((n) => ({ value: String(n), label: String(n) }))}
            onChange={(v) => update({ pageSize: Number(v) })}
          />
        </div>
        <span aria-live="polite" className="tabular-nums">
          {total ? `${from}–${to} of ${total.toLocaleString("en-IN")}` : loading ? "" : "0 of 0"}
        </span>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })} className="size-7 rounded-md">
            <ChevronLeft className="size-3.5" />
          </Button>
          {items.map((item, idx) =>
            item === "..." ? (
              <span key={`gap-${idx}`} className="px-1 text-muted-foreground">…</span>
            ) : (
              <Button
                key={item}
                variant={item === state.page ? "default" : "outline"}
                size="icon-sm"
                aria-label={`Page ${item}`}
                aria-current={item === state.page ? "page" : undefined}
                onClick={() => update({ page: item })}
                className={cn("h-7 min-w-7 rounded-md px-2 text-xs tabular-nums", item === state.page && "shadow-none")}
              >
                {item}
              </Button>
            ),
          )}
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={state.page >= pages} onClick={() => update({ page: state.page + 1 })} className="size-7 rounded-md">
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
export function GridSkeleton() {
  return (
    <div role="status" aria-label="Loading table" className="erp-card overflow-hidden rounded-xl">
      <div className="flex gap-2 border-b border-border/80 bg-card p-3">
        <Skeleton className="h-8 w-64 rounded-md" />
        <Skeleton className="ml-auto h-8 w-24 rounded-md" />
        <Skeleton className="h-8 w-24 rounded-md" />
      </div>
      <div className="space-y-4 p-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-4 w-full rounded" />)}</div>
    </div>
  );
}
