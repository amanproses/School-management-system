import { describe, expect, it } from "vitest";
import { reorder } from "@/components/data-grid/column-manager";
import { applyView, buildQuery, defaultState, emptyFilter, prune, readUrl, viewStateOf, writeUrl } from "@/components/data-grid/state";
import type { FilterGroup, GridConfig, GridRow } from "@/components/data-grid/types";

const config: GridConfig<GridRow> = { module: "x", title: "X", endpoint: "/x", defaultSort: "name:asc", columns: [
  { key: "name", header: "Name", type: "text", pinned: "start" }, { key: "status", header: "Status", type: "enum" }, { key: "age", header: "Age", type: "number", hidden: true },
] };
const base = defaultState(config);
const filter: FilterGroup = { op: "or", conditions: [{ field: "name", operator: "contains", value: "a" }, { op: "and", conditions: [{ field: "age", operator: "between", value: [1, 5] }] }] };

describe("grid state", () => {
  it("drops unfinished conditions and empty groups", () => {
    expect(prune({ op: "and", conditions: [{ field: "name", operator: "contains", value: "" }, { field: "age", operator: "between", value: ["1", ""] }, { op: "or", conditions: [] }, { field: "name", operator: "is_empty" }, { field: "age", operator: "equals", value: 0 }] }).conditions)
      .toEqual([{ field: "name", operator: "is_empty" }, { field: "age", operator: "equals", value: 0 }]);
  });
  it("joins column search and advanced filters with AND", () => {
    const q = buildQuery({ search: " asha ", sort: "name:asc", filter, columnFilters: { status: "active" } }, config.columns);
    expect(q.get("search")).toBe("asha");
    expect(JSON.parse(q.get("filter")!)).toEqual({ op: "and", conditions: [{ field: "status", operator: "in", value: ["active"] }, filter] });
  });
  it("survives a round trip through the address bar and keeps other parameters", () => {
    const state = { ...base, page: 3, pageSize: 50, search: "a&b", sort: "status:desc", filter, columnFilters: { name: "x=y" } };
    const url = new URLSearchParams(writeUrl(state, new URLSearchParams("tab=2")));
    expect(url.get("tab")).toBe("2");
    expect(readUrl(base, url)).toEqual(state);
  });
  it("ignores damaged parameters", () => {
    expect(readUrl(base, new URLSearchParams("page=-4&size=9999&f={bad"))).toMatchObject({ page: 1, pageSize: 25, filter: emptyFilter });
  });
  it("drops unknown or invalid sort fields from URLs and saved views", () => {
    const allowed = new Set(["fullName", "joinedOn"]);
    const staffBase = defaultState({ ...config, defaultSort: "fullName:asc", columns: [{ key: "fullName", header: "Name", type: "text" }, { key: "joinedOn", header: "Joined", type: "date" }] });
    expect(readUrl(staffBase, new URLSearchParams("sort=name:asc"), allowed).sort).toBe("fullName:asc");
    expect(readUrl(staffBase, new URLSearchParams("sort=name:asc,joinedOn:desc"), allowed).sort).toBe("joinedOn:desc");
    expect(readUrl(staffBase, new URLSearchParams("sort=fullName:sideways"), allowed).sort).toBe("fullName:asc");
    expect(applyView(staffBase, { id: "1", name: "Old", isDefault: true, state: { sort: "name:asc" } }, allowed).sort).toBe("fullName:asc");
  });
  it("omits defaultSort from the URL", () => {
    expect(writeUrl(base, new URLSearchParams("sort=name:asc&tab=2"), base.sort)).toBe("tab=2");
    expect(writeUrl({ ...base, sort: "status:desc" }, new URLSearchParams(), base.sort)).toBe("sort=status%3Adesc");
  });
  it("applies a saved view after columns were added and removed", () => {
    const next = applyView(base, { id: "1", name: "Old", isDefault: true, state: { columnOrder: ["gone", "status", "name"], columnPinning: { start: ["gone"], end: [] }, filter: JSON.stringify(filter) } });
    expect(next).toMatchObject({ columnOrder: ["status", "name", "age"], columnPinning: { start: [], end: [] }, filter });
    expect(base.columnOrder).toEqual(["name", "status", "age"]);
  });
  it("does not store search text or page in a view", () => {
    expect(Object.keys(viewStateOf({ ...base, search: "secret" }))).not.toEqual(expect.arrayContaining(["search"]));
  });
  it("reorders columns", () => {
    expect(reorder(["a", "b", "c"], { active: { id: "a" }, over: { id: "c" } } as never)).toEqual(["b", "c", "a"]);
    expect(reorder(["a", "b"], { active: { id: "a" }, over: null } as never)).toEqual(["a", "b"]);
  });
});
