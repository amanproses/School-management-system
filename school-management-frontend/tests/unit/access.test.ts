import { describe, expect, it } from "vitest";
import { schoolNavigation, visibleNavigation } from "@/components/layout/navigation";
import { changePasswordSchema, safeNext } from "@/features/auth/schemas";
import { hasPermission } from "@/lib/session";

const navFor = (...p: string[]) => visibleNavigation(schoolNavigation, (r) => hasPermission(new Set(p), r)).flatMap((g) => g.items.map((i) => i.label));
describe("navigation", () => {
  it("shows only permitted screens and hides empty groups", () => {
    expect(navFor()).toEqual(["Dashboard"]);
    expect(navFor("user.view")).toEqual(["Dashboard", "Users"]);
    expect(navFor("user.view", "role.view", "audit.view")).toEqual(["Dashboard", "Users", "Roles", "Audit log"]);
    expect(navFor("fee.collect")).toEqual(["Dashboard", "Collect fees", "Payments", "Fee structures"]);
  });
  it("accepts any one permission from a list", () => {
    expect(hasPermission(new Set(["b"]), ["a", "b"])).toBe(true);
    expect(hasPermission(new Set(["c"]), ["a", "b"])).toBe(false);
  });
});
describe("sign-in redirect", () => {
  it.each([["/app/users", "/app/users"], ["https://evil.example", "/app"], ["//evil.example", "/app"], ["/app/../login", "/app"], ["/\\evil.example", "/app"], [null, "/app"]])("%s goes to %s", (input, output) => {
    expect(safeNext(input)).toBe(output);
  });
});
it("rejects weak or mismatched passwords", () => {
  const errors = (password: string, confirm: string) => changePasswordSchema.safeParse({ currentPassword: "x", password, confirm }).error?.issues.map((i) => i.path[0]);
  expect(errors("short1", "short1")).toEqual(["password"]);
  expect(errors("long-enough-1", "different-1")).toEqual(["confirm"]);
  expect(errors("long-enough-1", "long-enough-1")).toBeUndefined();
});
