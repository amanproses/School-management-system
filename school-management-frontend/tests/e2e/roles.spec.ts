import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, expectNoOverflow, signIn, test } from "./helpers";

/** Opens every page in the user's own menu. Each must load, fit the screen, and pass the automatic accessibility checks. */
async function visitEverything(page: Page, phone: boolean) {
  const links = async () => {
    if (phone) await page.getByRole("button", { name: "Open navigation" }).click();
    const found = await page.getByRole("navigation", { name: "Main" }).locator("visible=true").getByRole("link").evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
    if (phone) await page.keyboard.press("Escape");
    return found;
  };
  const paths = await links();
  expect(paths.length).toBeGreaterThan(1);
  const problems: string[] = [];
  const crumbs = new Set<string>();
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(/do not have access|Something went wrong|You do not have permission/)).toHaveCount(0);
    await expectNoOverflow(page);
    for (const href of await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").evaluateAll((all) => all.map((a) => a.getAttribute("href")!))) crumbs.add(href);
    // Animations change colours for a moment, which would be read as low contrast.
    await page.waitForTimeout(350);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    problems.push(...violations.map((v) => `${path} ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} ${n.html.slice(0, 110)} ${v.id === "color-contrast" ? (n.any[0]?.message ?? "") : ""}`).join(" | ")}`));
  }
  for (const href of crumbs) if ((await page.request.get(href)).status() !== 200) problems.push(`${href} is linked but does not exist`);
  expect(problems).toEqual([]);
}
const roles = ["principal", "vice.principal", "teacher", "accountant", "receptionist", "librarian", "transport.manager", "hr.staff", "staff", "parent", "student"];
for (const role of roles) test(`every page of ${role} works`, async ({ page }, info) => { test.setTimeout(150_000); await page.emulateMedia({ reducedMotion: "reduce" }); await signIn(page, role); await visitEverything(page, info.project.name === "mobile"); });
test("every page of school.admin works", async ({ page }, info) => { test.setTimeout(240_000); await page.emulateMedia({ reducedMotion: "reduce" }); await signIn(page, "school.admin"); await visitEverything(page, info.project.name === "mobile"); });
test("dark mode keeps enough contrast", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await signIn(page, "school.admin");
  const problems: string[] = [];
  for (const path of ["/app", "/app/students", "/app/fees/invoices", "/app/reports", "/app/announcements", "/app/attendance"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(350);
    const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
    problems.push(...violations.flatMap((v) => v.nodes.slice(0, 4).map((n) => `${path}: ${n.html.slice(0, 160)}`)));
  }
  expect(problems).toEqual([]);
});
