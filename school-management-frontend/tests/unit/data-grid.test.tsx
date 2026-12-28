import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { SessionProvider } from "@/lib/session";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
const deleted = vi.fn();
const config: GridConfig<GridRow> = {
  module: "people", title: "People", endpoint: "/people", defaultSort: "name:asc",
  columns: [{ key: "name", header: "Name", type: "text" }, { key: "age", header: "Age", type: "number" }, { key: "salary", header: "Salary", type: "money", permission: "salary.view" }],
  bulkActions: [{ label: "Archive", onSelect: (ids) => void deleted(ids) }], rowActions: [{ label: "Remove", permission: "people.remove", onSelect: vi.fn() }],
};
let calls: URL[];
let respond: (url: URL) => { status?: number; body: unknown };
const rows = [{ id: "1", name: "Asha", age: 9, salary: "5.00" }, { id: "2", name: "Bala", age: 10, salary: "6.00" }];
const profile = (permissions: string[]) => ({ user: { id: "u", name: "U", email: "u@x.test", userType: "staff" }, roles: [], permissions, dashboard: "school", school: null });

function open(permissions: string[] = ["reports.export"], views: unknown[] = [], embedded = false) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname.endsWith("/auth/me")) return Response.json({ data: profile(permissions) });
    if (url.pathname.endsWith("/grid-views")) return Response.json({ data: views });
    calls.push(url);
    const { status = 200, body } = respond(url);
    return Response.json(body, { status });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SessionProvider><CommonDataGrid config={config} embedded={embedded} /></SessionProvider></QueryClientProvider>);
}
const last = () => calls.at(-1)!.searchParams;
beforeEach(() => { calls = []; deleted.mockClear(); respond = () => ({ body: { data: rows, meta: { page: 1, pageSize: 25, total: 60 } } }); });

describe("CommonDataGrid", () => {
  it("loads from the server with the default sort", async () => {
    open();
    expect(await screen.findByText("Asha")).toBeVisible();
    expect(last().get("sort")).toBe("name:asc");
    expect(screen.getByText("1–25 of 60")).toBeVisible();
  });
  it("hides columns, actions and export without permission", async () => {
    open([]);
    await screen.findByText("Asha");
    expect(screen.queryByText("Salary")).toBeNull();
    expect(screen.queryByRole("button", { name: "Row actions" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });
  it("searches, pages and sorts on the server", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Asha");
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(last().get("page")).toBe("2"));
    await user.type(screen.getByRole("searchbox", { name: "Search People" }), "ash");
    await waitFor(() => expect([last().get("search"), last().get("page")]).toEqual(["ash", "1"]));
    await user.click(screen.getByRole("button", { name: /^Name/ }));
    await waitFor(() => expect(last().get("sort")).toBe("name:desc"));
    expect(window.location.search).toContain("q=ash");
  });
  it("runs bulk actions on the selected rows only", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Asha");
    await user.click(screen.getAllByRole("checkbox", { name: "Select row" })[1]!);
    await user.click(screen.getByRole("button", { name: "Archive" }));
    expect(deleted).toHaveBeenCalledWith(["2"]);
    await waitFor(() => expect(screen.queryByText("1 selected")).toBeNull());
  });
  it("opens with the default view", async () => {
    open(undefined, [{ id: "v", name: "Mine", isDefault: true, state: { columnVisibility: { age: false }, sort: "age:desc", pageSize: 10 } }]);
    await screen.findByText("Asha");
    expect(within(screen.getByRole("table")).queryByText("Age")).toBeNull();
    expect([last().get("sort"), last().get("pageSize")]).toEqual(["age:desc", "10"]);
  });
  it("keeps an embedded grid out of the shared URL", async () => {
    window.history.replaceState(null, "", "/?sort=startsOn%3Adesc&q=other");
    open([], [], true);
    await userEvent.type(await screen.findByRole("searchbox"), "ash");
    await waitFor(() => expect(last().get("search")).toBe("ash"));
    expect(last().get("sort")).toBe("name:asc");
    expect(window.location.search).toBe("?sort=startsOn%3Adesc&q=other");
    window.history.replaceState(null, "", "/");
  });
  it("tells an empty list from an empty search", async () => {
    respond = () => ({ body: { data: [], meta: { page: 1, pageSize: 25, total: 0 } } });
    open();
    expect(await screen.findByText("Nothing here yet")).toBeVisible();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search People" }), "zz");
    expect(await screen.findByText("No matching records")).toBeVisible();
  });
  it("shows the error and recovers on retry", async () => {
    respond = () => ({ status: 500, body: { error: { code: "INTERNAL", message: "It broke", requestId: "r-1" } } });
    open();
    expect(await screen.findByText("It broke")).toBeVisible();
    respond = () => ({ body: { data: rows, meta: { page: 1, pageSize: 25, total: 2 } } });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Asha")).toBeVisible();
  });
});
