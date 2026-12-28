import type { Page } from "@playwright/test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, expectNoOverflow, PASSWORD, signIn, test } from "./helpers";

const mailDir = "../school-management-backend/storage/mail";
/** With MAIL_DRIVER=log the API writes each email to disk. */
function linkSentTo(email: string) {
  const files = readdirSync(mailDir).map((f) => join(mailDir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    if (text.startsWith(`To: ${email}\n`)) { const link = /https?:\/\/\S+token=\S+/.exec(text); if (link) return new URL(link[0]); }
  }
  throw new Error(`No link was sent to ${email}`);
}
async function choose(page: Page, label: string, option: string | RegExp) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option }).click();
}
/** Opens a sheet, fills it and waits for it to close, which only happens after the server accepted it. */
async function add(page: Page, singular: string, fill: () => Promise<void>) {
  await page.getByRole("button", { name: `Add ${singular}`, exact: true }).click();
  const sheet = page.getByRole("dialog");
  await fill();
  await sheet.getByRole("button", { name: `Add ${singular}`, exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

test("a new school registers, is approved, activates its account and finishes setup", async ({ page }, info) => {
  test.setTimeout(90_000);
  const shot = (name: string) => page.screenshot({ path: `test-results/shots/${name}-${info.project.name}.png` });
  const tag = `${info.project.name}${Date.now()}`;
  const school = `Lakeside ${tag}`;
  const email = `admin@${tag}.test`;

  await page.goto("/login");
  await page.getByRole("link", { name: "Register a school" }).click();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Enter the school name")).toBeVisible();
  await page.getByLabel("School name").fill(school);
  await page.getByLabel("School email").fill(`office@${tag}.test`);
  await page.getByLabel("School phone").fill("+91 9000000001");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("Full name").fill("Lakeside Admin");
  await page.getByRole("textbox", { name: /^Email/ }).fill(email);
  await page.getByRole("textbox", { name: /^Phone/ }).fill("+91 9000000002");
  await expectNoOverflow(page);
  await shot("register");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("heading", { name: "Application received" })).toBeVisible();

  await signIn(page, "superadmin", "platform");
  await page.goto("/app/platform/applications");
  await page.getByRole("button", { name: school }).click();
  await expect(page.getByText(email).last()).toBeVisible();
  await page.getByLabel("School code").fill(tag.slice(-12));
  await choose(page, "Plan", "Starter");
  await shot("approve");
  await page.getByRole("button", { name: "Approve school" }).click();
  await expect(page.getByText(/The administrator was invited/)).toBeVisible();
  await page.context().clearCookies();

  const link = linkSentTo(email);
  await page.goto(link.pathname + link.search + link.hash);
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page.getByRole("button", { name: "Activate account" })).toHaveCount(0);
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: /Continue setup/ }).click();

  const heading = (name: string) => expect(page.getByRole("heading", { name, exact: true, level: 2 })).toBeVisible();
  const next = () => page.getByRole("button", { name: "Continue", exact: true }).click();
  await heading("School information");
  await expectNoOverflow(page);
  await page.getByLabel("Address").fill("1 Demo Road");
  await page.getByLabel("State").fill("Maharashtra");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("1 of 8 steps have data")).toBeVisible();
  await next();
  await heading("Logo");
  await page.getByLabel("School logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
  await expect(page.getByRole("img", { name: "School logo" })).toBeVisible();
  await next();
  await heading("Academic session");
  await add(page, "session", async () => { await page.getByRole("textbox", { name: "Name" }).fill("2026-27"); await page.getByLabel("Starts on").fill("2026-04-01"); await page.getByLabel("Ends on").fill("2027-03-31"); });
  await page.getByRole("button", { name: "Row actions" }).first().click();
  await page.getByRole("menuitem", { name: "Make current" }).click();
  await expect(page.getByText("3 of 8 steps have data")).toBeVisible();
  await next();
  await heading("Classes and sections");
  // Leaving in the middle must not lose the place.
  await page.reload();
  await heading("Classes and sections");
  await add(page, "class", async () => { await page.getByRole("textbox", { name: "Name" }).fill("Class 1"); await page.getByRole("textbox", { name: "Code" }).fill("C1"); });
  await add(page, "section", async () => { await choose(page, "Class", "Class 1"); await page.getByRole("textbox", { name: /^Section/ }).fill("A"); });
  await expect(page.getByText("4 of 8 steps have data")).toBeVisible();
  await expect(page.getByRole("region", { name: /^Classes table/ }).getByRole("button", { name: "Class 1" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Sections table/ }).getByRole("button", { name: "Class 1" })).toBeVisible();
  await expectNoOverflow(page);
  await shot("setup-classes");
  await next();
  await heading("Subjects");
  await add(page, "subject", async () => { await page.getByRole("textbox", { name: "Name" }).fill("English"); await page.getByRole("textbox", { name: "Code" }).fill("ENG"); });
  await page.getByRole("region", { name: /^Classes table/ }).getByRole("button", { name: "Row actions" }).click();
  await page.getByRole("menuitem", { name: "Assign subjects" }).click();
  await page.getByRole("checkbox", { name: /English/ }).click();
  await page.getByRole("button", { name: "Save subjects" }).click();
  await expect(page.getByText("5 of 8 steps have data")).toBeVisible();
  for (const title of ["Departments and designations", "Staff accounts", "Fees"]) { await next(); await heading(title); }

  await add(page, "category", async () => { await page.getByRole("textbox", { name: "Name" }).fill("Tuition"); });
  await page.getByRole("button", { name: "Add fee structure" }).click();
  await choose(page, "Session", "2026-27");
  await choose(page, "Class", "Class 1");
  await choose(page, "Category", "Tuition");
  await page.getByLabel("Amount").first().fill("1000");
  await page.getByRole("button", { name: "Add installment" }).click();
  await page.getByRole("button", { name: "Add installment" }).click();
  for (const [i, day] of ["2026-05-01", "2026-09-01", "2027-01-01"].entries()) await page.getByLabel("Due on").nth(i).fill(day);
  await page.getByRole("button", { name: "Split evenly" }).click();
  await expect(page.getByLabel("Amount").nth(1)).toHaveValue("333.34");
  await shot("fee-structure");
  await page.getByRole("dialog").getByRole("button", { name: "Add fee structure" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/1,000\.00/)).toBeVisible();

  await next();
  await heading("Review and finish");
  await shot("review");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Continue setup/ })).toHaveCount(0);
});

test("platform screens load and school users cannot open them", async ({ page }, info) => {
  await signIn(page, "superadmin", "platform");
  for (const [path, title] of [["schools", "Schools"], ["plans", "Subscription plans"], ["users", "Platform users"], ["audit", "Audit log"], ["settings", "Settings"]] as const) {
    await page.goto(`/app/platform/${path}`);
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(page.getByText(/could not|went wrong/i)).toHaveCount(0);
    await expectNoOverflow(page);
  }
  await page.goto("/app/platform/schools");
  await page.getByRole("button", { name: /^Greenfield/ }).click();
  await expect(page.getByRole("button", { name: "Save subscription" })).toBeVisible();
  await page.screenshot({ path: `test-results/shots/school-${info.project.name}.png` });
  await page.context().clearCookies();
  await signIn(page, "school.admin");
  await page.goto("/app/platform/schools");
  await expect(page.getByText("You do not have access to this page")).toBeVisible();
});
