import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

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

export async function signInAs(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
}
export const signIn = (page: Page, role: string, school = "greenfield") => signInAs(page, `${role}@${school}.test`, school === "platform" ? SUPER_ADMIN_PASSWORD : PASSWORD);
/** A page that scrolls sideways is broken on a phone. Phones widen their viewport to fit, so compare with the device width. */
export async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}
const mailDir = "../school-management-backend/storage/mail";
/** With MAIL_DRIVER=log the API writes each email to disk. */
export function linkSentTo(email: string) {
  const files = readdirSync(mailDir).map((f) => join(mailDir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    if (text.startsWith(`To: ${email}\n`)) { const link = /https?:\/\/\S+token=\S+/.exec(text); if (link) return new URL(link[0]); }
  }
  throw new Error(`No link was sent to ${email}`);
}
export async function choose(page: Page, label: string, option: string | RegExp) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option }).click();
}
/** Follows the emailed link and sets a password. */
export async function activate(page: Page, email: string) {
  await page.context().clearCookies();
  const link = linkSentTo(email);
  await page.goto(link.pathname + link.search + link.hash);
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page.getByRole("button", { name: "Activate account" })).toHaveCount(0);
}
/** Picks a record in a searchable field. */
export async function lookup(page: Page, label: string, text: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByPlaceholder("Type to search").fill(text);
  await page.getByRole("option", { name: text }).first().click();
}
/** An action of the first row in view. Common ones are icons in the row, the others are in its menu. */
export async function rowAction(scope: Page | Locator, name: string | RegExp) {
  const page = "page" in scope ? scope.page() : scope;
  const inline = scope.getByRole("button", { name, exact: true });
  const menu = scope.getByRole("button", { name: "Row actions" });
  await expect(inline.or(menu).first()).toBeVisible();
  if (await inline.count()) return inline.first().click();
  await menu.first().click();
  await page.getByRole("menuitem", { name }).click();
}
