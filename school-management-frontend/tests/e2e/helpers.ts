import { expect, test as base, type Page } from "@playwright/test";
import { existsSync } from "node:fs";

const env = "../school-management-backend/.env";
if (!(process.env.DEMO_PASSWORD && process.env.SUPER_ADMIN_PASSWORD) && existsSync(env)) process.loadEnvFile(env);
export const PASSWORD = process.env.DEMO_PASSWORD ?? "";
const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD ?? "";

/** Fails any test whose page throws or logs an error. Expected 400, 401, 403, 404 and 409 answers are not errors. */
export const test = base.extend<{ cleanConsole: void }>({
  cleanConsole: [async ({ page }, run) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/status of 40[01349]/.test(m.text())) problems.push(m.text()); });
    await run();
    expect(problems).toEqual([]);
  }, { auto: true }],
});
export { expect };

export async function signIn(page: Page, role: string, school = "greenfield") {
  await page.goto("/login");
  await page.getByLabel("Email").fill(`${role}@${school}.test`);
  await page.getByLabel("Password").fill(school === "platform" ? SUPER_ADMIN_PASSWORD : PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
}
/** A page that scrolls sideways is broken on a phone. Phones widen their viewport to fit, so compare with the device width. */
export async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}
