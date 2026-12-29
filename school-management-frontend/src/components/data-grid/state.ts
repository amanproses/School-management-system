import { isGroup, type Condition, type FieldType, type FilterGroup, type GridColumn, type GridConfig, type GridRow, type GridState, type SavedView } from "./types";

export const ROW_NUM = "__index";
export const SELECT = "__select";
export const ACTIONS = "__actions";
export const emptyFilter: FilterGroup = { op: "and", conditions: [] };

const labels = {
  contains: "contains", equals: "is", not_equals: "is not", starts_with: "starts with", is_empty: "is empty", is_not_empty: "is not empty",
  gt: "is more than", gte: "is at least", lt: "is less than", lte: "is at most", between: "is between", in: "is any of", not_in: "is none of",
} as const;
const dateLabels: Partial<Record<keyof typeof labels, string>> = { gt: "is after", gte: "is on or after", lt: "is before", lte: "is on or before" };
const byType: Record<"text" | "number" | "enum" | "boolean", (keyof typeof labels)[]> = {
  text: ["contains", "equals", "not_equals", "starts_with", "is_empty", "is_not_empty"],
  number: ["equals", "not_equals", "gt", "gte", "lt", "lte", "between", "is_empty", "is_not_empty"],
  enum: ["in", "not_in"],
  boolean: ["equals"],
};
/** Mirrors the operators the API accepts for each type. */
export function operatorsFor(type: FieldType) {
  const list = type === "text" || type === "enum" || type === "boolean" ? byType[type] : byType.number;
  const isDate = type === "date" || type === "datetime";
  return list.map((value) => ({ value, label: (isDate && dateLabels[value]) || labels[value] }));
}
export const needsValue = (operator: string) => operator !== "is_empty" && operator !== "is_not_empty";

const filled = (v: unknown) => v !== undefined && v !== "" && v !== null;
export function isComplete(c: Condition) {
  if (!needsValue(c.operator)) return true;
  if (c.operator === "between") return Array.isArray(c.value) && c.value.length === 2 && c.value.every(filled);
  return Array.isArray(c.value) ? c.value.length > 0 : filled(c.value);
}
/** Half-typed conditions are left out, so the list does not fail while someone is still editing. */
export function prune(group: FilterGroup): FilterGroup {
  return { op: group.op, conditions: group.conditions.map((n) => (isGroup(n) ? prune(n) : n)).filter((n) => (isGroup(n) ? n.conditions.length > 0 : isComplete(n))) };
}
export const countConditions = (group: FilterGroup): number => group.conditions.reduce((n, c) => n + (isGroup(c) ? countConditions(c) : 1), 0);

export function columnCondition(column: Pick<GridColumn<GridRow>, "key" | "type">, value: string): Condition {
  const field = column.key;
  if (column.type === "text") return { field, operator: "contains", value };
  if (column.type === "enum") return { field, operator: "in", value: [value] };
  if (column.type === "boolean") return { field, operator: "equals", value: value === "true" };
  return { field, operator: "equals", value };
}

export function buildQuery(state: Pick<GridState, "search" | "sort" | "filter" | "columnFilters">, columns: Pick<GridColumn<GridRow>, "key" | "type">[]) {
  const params = new URLSearchParams();
  if (state.search.trim()) params.set("search", state.search.trim());
  if (state.sort) params.set("sort", state.sort);
  const quick = columns.flatMap((c) => (state.columnFilters[c.key] ? [columnCondition(c, state.columnFilters[c.key]!)] : []));
  const advanced = prune(state.filter);
  const conditions = [...quick, ...(advanced.conditions.length ? [advanced] : [])];
  if (conditions.length) params.set("filter", JSON.stringify({ op: "and", conditions }));
  return params;
}

function parseFilter(raw: string | null | undefined): FilterGroup {
  if (!raw) return emptyFilter;
  try {
    const value = JSON.parse(raw) as FilterGroup;
    return Array.isArray(value.conditions) && (value.op === "and" || value.op === "or") ? value : emptyFilter;
  } catch {
    // A hand-edited or truncated link. The list opens unfiltered.
    return emptyFilter;
  }
}
const positive = (raw: string | null, fallback: number, max: number) => {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n > 0 && n <= max ? n : fallback;
};

export function defaultState<R extends GridRow>(config: GridConfig<R>): GridState {
  return {
    page: 1, pageSize: 25, search: "", sort: config.defaultSort ?? "", filter: emptyFilter, columnFilters: {},
    columnOrder: config.columns.map((c) => c.key),
    columnVisibility: Object.fromEntries(config.columns.filter((c) => c.hidden).map((c) => [c.key, false])),
    columnSizing: {},
    columnPinning: { start: config.columns.filter((c) => c.pinned === "start").map((c) => c.key), end: config.columns.filter((c) => c.pinned === "end").map((c) => c.key) },
    density: "standard",
  };
}
function sanitizeSort(sort: string, allowedKeys?: ReadonlySet<string>) {
  return sort
    .split(",")
    .slice(0, 5)
    .filter((part) => {
      const [key = "", dir = "asc"] = part.split(":");
      return Boolean(key) && (!allowedKeys || allowedKeys.has(key)) && (dir === "asc" || dir === "desc");
    })
    .join(",");
}
function resolveSort(raw: string | null | undefined, fallback: string, allowedKeys?: ReadonlySet<string>) {
  if (raw === null || raw === undefined) return fallback;
  if (raw === "") return "";
  return sanitizeSort(raw, allowedKeys) || fallback;
}

/** Columns added or removed since the view was saved must not break it. */
export function applyView(base: GridState, view: SavedView | undefined, allowedSortKeys?: ReadonlySet<string>): GridState {
  if (!view) return base;
  const { filter, columnOrder, columnPinning, sort, ...rest } = view.state;
  const known = new Set(base.columnOrder);
  const kept = (columnOrder ?? base.columnOrder).filter((k) => known.has(k));
  return {
    ...base, ...rest, page: 1,
    sort: resolveSort(sort, base.sort, allowedSortKeys),
    filter: parseFilter(filter),
    columnOrder: [...kept, ...base.columnOrder.filter((k) => !kept.includes(k))],
    columnPinning: { start: (columnPinning?.start ?? base.columnPinning.start).filter((k) => known.has(k)), end: (columnPinning?.end ?? base.columnPinning.end).filter((k) => known.has(k)) },
  };
}
export function viewStateOf(state: GridState): SavedView["state"] {
  const { columnOrder, columnVisibility, columnSizing, columnPinning, density, pageSize, sort } = state;
  const filter = prune(state.filter);
  return { columnOrder, columnVisibility, columnSizing, columnPinning, density, pageSize, sort, ...(filter.conditions.length ? { filter: JSON.stringify(filter) } : {}) };
}

/** The address bar holds what is being looked at, so a link or the back button returns to the same list. */
export function readUrl(base: GridState, params: URLSearchParams, allowedSortKeys?: ReadonlySet<string>): GridState {
  let columnFilters = base.columnFilters;
  const raw = params.get("cf");
  if (raw) columnFilters = Object.fromEntries(new URLSearchParams(raw));
  return {
    ...base,
    page: positive(params.get("page"), base.page, 100_000),
    pageSize: positive(params.get("size"), base.pageSize, 100),
    search: params.get("q") ?? base.search,
    sort: resolveSort(params.get("sort"), base.sort, allowedSortKeys),
    filter: params.has("f") ? parseFilter(params.get("f")) : base.filter,
    columnFilters,
  };
}
export function writeUrl(state: GridState, current: URLSearchParams, defaultSort?: string) {
  const next = new URLSearchParams(current);
  const set = (key: string, value: string) => (value ? next.set(key, value) : next.delete(key));
  set("page", state.page > 1 ? String(state.page) : "");
  set("size", state.pageSize !== 25 ? String(state.pageSize) : "");
  set("q", state.search);
  set("sort", defaultSort !== undefined && state.sort === defaultSort ? "" : state.sort);
  const filter = prune(state.filter);
  set("f", filter.conditions.length ? JSON.stringify(filter) : "");
  set("cf", new URLSearchParams(Object.entries(state.columnFilters).filter(([, v]) => v)).toString());
  return next.toString();
}
export const parseSort = (sort: string) => sort.split(",").filter(Boolean).map((p) => { const [id = "", dir] = p.split(":"); return { id, desc: dir === "desc" }; });
export const formatSort = (sorting: { id: string; desc: boolean }[]) => sorting.map((s) => `${s.id}:${s.desc ? "desc" : "asc"}`).join(",");
