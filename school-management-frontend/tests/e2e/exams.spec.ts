import type { Page } from "@playwright/test";
import { choose, expect, expectNoOverflow, signIn, test } from "./helpers";

const shotOf = (page: Page, project: string) => (name: string) => page.screenshot({ path: `test-results/shots/${name}-${project}.png` });

test("an examination is scheduled, marked, approved, published, corrected, and seen by the parent", async ({ page }, info) => {
  test.setTimeout(120_000);
  const shot = shotOf(page, info.project.name);
  const school = info.project.name === "mobile" ? "riverside" : "greenfield";
  const name = `Class Test ${Date.now()}`;
  const today = new Date().toISOString().slice(0, 10);
  const next = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

  // Admin creates the examination, sets one paper for Class 1, and opens it for marks.
  await signIn(page, "school.admin", school);
  await page.goto("/app/exams");
  await page.getByRole("button", { name: "Add examination" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await expect(dialog.getByRole("combobox", { name: "Session" })).toContainText(/\d{4}-\d{2}/);
  await choose(page, "Type", "Unit test");
  await dialog.getByLabel("First day").fill(today);
  await dialog.getByLabel("Last day").fill(next);
  await dialog.getByRole("checkbox", { name: "Class 1" }).click();
  await dialog.getByRole("button", { name: "Add examination" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Set papers for Class 1" }).click();
  // Wait for subjects to load, then keep only English so there is one paper per section of Class 1.
  await expect(page.getByRole("checkbox", { name: "English" })).toBeVisible();
  for (const subject of ["Hindi", "Mathematics", "Science", "Social Studies"]) {
    const box = page.getByRole("checkbox", { name: subject });
    if (await box.count()) await box.uncheck();
  }
  await page.getByLabel("Date, English").fill(today);
  await page.getByLabel("Maximum, English").fill("50");
  await page.getByLabel("To pass, English").fill("17");
  await page.getByRole("button", { name: "Save papers" }).click();
  await expect(page.getByText("Papers saved")).toBeVisible();
  await expect(page.getByText("50 marks, 17 to pass")).toBeVisible();
  await expectNoOverflow(page);
  await shot("exams-detail");

  await page.getByRole("button", { name: "Open for marks" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Open for marks" }).click();
  await expect(page.getByText(/mark sheets created/)).toBeVisible();

  // Principal enters marks for both Class 1 sheets (sections A and B), submits, and approves.
  await page.context().clearCookies();
  await signIn(page, "principal", school);
  for (let i = 0; i < 2; i++) {
    await page.goto("/app/exams/marks");
    await page.getByRole("searchbox", { name: "Search Mark sheets" }).fill(name);
    await expect(page.getByText("1–2 of 2")).toBeVisible();
    // Open the next open sheet.
    const row = page.getByRole("row").filter({ hasText: "Open" }).first();
    await row.getByRole("button").first().click();
    await expect(page.getByRole("heading", { name: /English, Class 1/ })).toBeVisible();
    const inputs = await page.locator("input[data-marks]").all();
    for (let k = 0; k < inputs.length; k++) await inputs[k]!.fill(String(30 + (k % 18)));
    if (i === 0) {
      await expectNoOverflow(page);
      await shot("exams-marks");
    }
    await page.getByRole("button", { name: "Submit for review" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Submit" }).click();
    await expect(page.getByText("Sent for review")).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Marks approved")).toBeVisible();
  }

  // Publish results.
  await page.goto("/app/exams");
  await page.getByRole("searchbox", { name: "Search Examinations" }).fill(name);
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.getByRole("button", { name }).click();
  await page.getByRole("button", { name: "Publish results" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publish results" }).click();
  await expect(page.getByText(/report cards published/)).toBeVisible();

  // Correct one published mark and confirm version 2 is created.
  await page.goto("/app/exams/results");
  await page.getByRole("searchbox", { name: "Search Report cards" }).fill(name);
  await expect(page.getByText(/^1–16 of 16$/)).toBeVisible();
  const cardRow = page.getByRole("row").filter({ hasText: name }).filter({ hasText: "Aarav Sample" });
  await cardRow.getByRole("button", { name: "Aarav Sample" }).click();
  await expect(page.getByRole("heading", { name: "Aarav Sample" })).toBeVisible({ timeout: 10_000 });
  const pdfHref = await page.getByRole("link", { name: "Open report card" }).getAttribute("href");
  const pdf = await page.request.get(pdfHref!);
  expect([pdf.status(), pdf.headers()["content-type"], (await pdf.body()).subarray(0, 4).toString()]).toEqual([200, "application/pdf", "%PDF"]);
  await expectNoOverflow(page);
  await shot("exams-report-card");

  await page.getByRole("button", { name: "Correct English" }).click();
  const fix = page.getByRole("dialog");
  await fix.getByRole("spinbutton", { name: "Marks out of 50" }).fill("48");
  await fix.getByRole("textbox", { name: "Reason" }).fill("Recounted answer sheet");
  await fix.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Marks corrected")).toBeVisible();
  // The form still holds the same text until it has closed.
  await expect(fix).toHaveCount(0);
  await expect(page.getByText("Recounted answer sheet")).toBeVisible();
  await expect(page.getByText("Version 2")).toBeVisible();

  // Parent sees the corrected report card.
  await page.context().clearCookies();
  await signIn(page, "parent", school);
  await page.goto("/app/exams/results");
  await page.getByRole("tab", { name: "Aarav Sample" }).click();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(page.getByText("48 / 50")).toBeVisible();
  await expectNoOverflow(page);
  await shot("exams-parent");
});

test("exam screens render and exam settings work", async ({ page }) => {
  await signIn(page, "school.admin");
  for (const path of ["/app/exams", "/app/exams/marks", "/app/exams/results", "/app/exams/setup"]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expectNoOverflow(page);
  }
  await expect(page.getByText("Unit test").first()).toBeVisible();
});
