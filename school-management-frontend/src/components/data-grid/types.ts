import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Page } from "@/lib/api";

export type FieldType = "text" | "number" | "money" | "date" | "datetime" | "enum" | "boolean";
export type GridRow = { id: string } & Record<string, unknown>;
export type Density = "compact" | "standard" | "comfortable";
export type Permission = string | readonly string[];

export interface GridColumn<R extends GridRow> {
  key: string;
  header: string;
  type: FieldType;
  width?: number;
  /** Values offered for enum columns */
  options?: { value: string; label: string }[];
  /** false for values the server computes per page, which it cannot sort or filter */
  queryable?: boolean;
  hidden?: boolean;
  pinned?: "start" | "end";
  permission?: Permission;
  /** Puts a round initial before a person's name, or a square one before the name of a thing */
  mark?: "person" | "thing";
  render?: (row: R) => ReactNode;
}
export interface RowAction<R extends GridRow> {
  label: string;
  icon?: LucideIcon;
  permission?: Permission;
  destructive?: boolean;
  visible?: (row: R) => boolean;
  onSelect: (row: R) => void;
}
export interface BulkAction {
  label: string;
  icon?: LucideIcon;
  permission?: Permission;
  destructive?: boolean;
  /** Resolves when the selection can be cleared */
  onSelect: (ids: string[]) => Promise<void> | void;
}
export interface GridConfig<R extends GridRow> {
  /** Key for saved views */
  module: string;
  title: string;
  endpoint: string;
  columns: GridColumn<R>[];
  defaultSort?: string;
  searchPlaceholder?: string;
  rowActions?: RowAction<R>[];
  bulkActions?: BulkAction[];
  onRowOpen?: (row: R) => void;
  exportPermission?: Permission;
  empty?: { title: string; description?: string; action?: ReactNode };
}
export interface CommonDataGridProps<R extends GridRow> {
  config: GridConfig<R>;
  /** Leave out to let the grid load from config.endpoint. When given, the parent owns loading. */
  data?: Page<R>;
  loading?: boolean;
  error?: unknown;
  toolbar?: ReactNode;
  /** For grids inside a larger page: keeps its state out of the shared URL and shows only the search box. */
  embedded?: boolean;
}

export interface Condition { field: string; operator: string; value?: string | number | boolean | (string | number)[] }
export interface FilterGroup { op: "and" | "or"; conditions: (Condition | FilterGroup)[] }
export const isGroup = (node: Condition | FilterGroup): node is FilterGroup => "conditions" in node;

export interface GridState {
  page: number;
  pageSize: number;
  search: string;
  /** "field:asc,other:desc" */
  sort: string;
  filter: FilterGroup;
  columnFilters: Record<string, string>;
  columnOrder: string[];
  columnVisibility: Record<string, boolean>;
  columnSizing: Record<string, number>;
  columnPinning: { start: string[]; end: string[] };
  density: Density;
}
export interface SavedView { id: string; name: string; isDefault: boolean; state: Partial<Omit<GridState, "filter">> & { filter?: string } }
