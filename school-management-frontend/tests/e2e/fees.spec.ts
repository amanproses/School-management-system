import { writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { choose, expect, expectNoOverflow, lookup, signIn, test } from "./helpers";

const shotOf = (page: Page, project: string) => (name: string) => page.screenshot({ path: `test-results/shots/${name}-${project}.png` });

test("a fee is charged, collected in parts, refunded, and seen by the parent", async ({ page }, info) => {
  test.setTimeout(90_000);
  const shot = shotOf(page, info.project.name);
  const school = info.project.name === "mobile" ? "riverside" : "greenfield";
  const title = `Trip ${Date.now()}`;
  const due = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const line = page.getByRole("listitem").filter({ hasText: title });
  await signIn(page, "accountant", school);
  await page.goto("/app/fees/invoices");
  await page.getByRole("button", { name: "Add charge" }).click();
  await lookup(page, "Student", "Aarav Sample");
  const form = page.getByRole("dialog");
  await form.getByRole("textbox", { name: "For" }).fill(title);
  await choose(page, "Fee category", "Activities");
  await form.getByRole("spinbutton", { name: "Amount" }).fill("500");
  await form.getByLabel("Due").fill(due);
  await form.getByRole("button", { name: "Add charge" }).click();
  await expect(page.getByText("Charge added")).toBeVisible();

  await page.goto("/app/fees/collect");
  await lookup(page, "Student", "Aarav Sample");
  await expect(line).toContainText("Pending");
  // Only this charge, whatever else the student owes.
  for (const box of await page.getByRole("checkbox", { name: /^Pay / }).all()) if ((await box.getAttribute("aria-label")) !== `Pay ${title}`) await box.click();
  await page.getByRole("button", { name: /^Collect .*500/ }).click();
  await form.getByRole("spinbutton", { name: "Amount" }).fill("501");
  await form.getByRole("button", { name: "Collect payment" }).click();
  await expect(page.getByText("More than is owed")).toBeVisible();
  await form.getByRole("spinbutton", { name: "Amount" }).fill("200");
  await form.getByRole("button", { name: "Collect payment" }).click();
  const receipt = /RCT\d{5}/.exec((await page.getByText(/^Receipt RCT\d{5} created$/).textContent())!)![0];
  await expect(line).toContainText("Partially paid");
  await expect(line).toContainText("300.00");
  await expectNoOverflow(page);
  await shot("fees-collect");
  await page.getByRole("button", { name: new RegExp(`^${receipt}`) }).click();
  await expect(form.getByRole("button", { name: "Refund" })).toHaveCount(0);
  const href = await form.getByRole("link", { name: "Open receipt" }).getAttribute("href");
  const pdf = await page.request.get(href!);
  expect([pdf.status(), pdf.headers()["content-type"], (await pdf.body()).subarray(0, 4).toString()]).toEqual([200, "application/pdf", "%PDF"]);
  await shot("fees-payment");
  writeFileSync(`test-results/shots/receipt-${info.project.name}.pdf`, await pdf.body());

  await page.context().clearCookies();
  await signIn(page, "school.admin", school);
  await page.goto("/app/fees/payments");
  await page.getByRole("button", { name: receipt }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Refund" }).click();
  await page.getByRole("dialog").last().getByRole("textbox", { name: "Reason" }).fill("The trip was cancelled");
  await page.getByRole("dialog").last().getByRole("button", { name: "Refund" }).click();
  await expect(page.getByText("Refund recorded")).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, "parent", school);
  await page.goto("/app/fees/invoices");
  await page.getByRole("tab", { name: "Aarav Sample" }).click();
  await expect(line).toContainText("Pending");
  await expect(line).toContainText("500.00");
  await expect(page.getByRole("button", { name: /^Collect/ })).toHaveCount(0);
  await expectNoOverflow(page);
  await shot("fees-parent");

  // Leaves the demo school as it was found.
  await page.context().clearCookies();
  await signIn(page, "school.admin", school);
  await page.goto("/app/fees/invoices");
  await page.getByRole("searchbox", { name: "Search Fee invoices" }).fill(title);
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.getByRole("button", { name: /^INV/ }).click();
  await page.getByRole("button", { name: "Cancel invoice" }).click();
  await page.getByRole("dialog").last().getByRole("textbox", { name: "Reason" }).fill("The trip was cancelled");
  await page.getByRole("dialog").last().getByRole("button", { name: "Cancel invoice" }).click();
  await expect(page.getByText("Invoice cancelled")).toBeVisible();
});

test("invoices are created once, and fee screens render", async ({ page }) => {
  await signIn(page, "accountant");
  await page.goto("/app/fees/invoices");
  await page.getByRole("button", { name: "Create invoices" }).click();
  await choose(page, "Fee structure", /^Class 1, Annual fees/);
  await page.getByRole("dialog").getByRole("button", { name: "Create invoices" }).click();
  await expect(page.getByText(/invoices created|already has these invoices/)).toBeVisible();
  await page.getByRole("button", { name: "Create invoices" }).click();
  await choose(page, "Fee structure", /^Class 1, Annual fees/);
  await page.getByRole("dialog").getByRole("button", { name: "Create invoices" }).click();
  await expect(page.getByText("Every student already has these invoices").first()).toBeVisible();
  for (const path of ["invoices", "payments", "discounts"]) {
    await page.goto(`/app/fees/${path}`);
    await expect(page.getByText(/^1–\d+ of \d+$/)).toBeVisible();
    await expectNoOverflow(page);
  }
});
