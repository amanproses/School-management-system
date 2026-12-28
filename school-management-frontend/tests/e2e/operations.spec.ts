import { expect, expectNoOverflow, signIn, test } from "./helpers";

test("library, transport, announcements, notifications, and reports work end to end", async ({ page }) => {
  test.setTimeout(90_000);
  const title = `Notice ${Date.now()}`;

  await signIn(page, "school.admin");
  await expect(page.getByText("Active students")).toBeVisible();
  await expect(page.getByText("Library books issued")).toBeVisible();
  await expectNoOverflow(page);

  // Library catalogue & issues
  await page.goto("/app/library");
  await expect(page.getByText("Concepts of Physics")).toBeVisible();
  await expectNoOverflow(page);
  await page.goto("/app/library/issues");
  await expect(page.getByText(/^1–\d+ of \d+$/)).toBeVisible();
  await expectNoOverflow(page);

  // Transport assignments & setup
  await page.goto("/app/transport");
  await expect(page.getByText("North Loop").first()).toBeVisible();
  await expectNoOverflow(page);
  await page.goto("/app/transport/routes");
  await expect(page.getByText("South Express").first()).toBeVisible();
  await expectNoOverflow(page);

  // Publish an announcement
  await page.goto("/app/announcements");
  await page.getByRole("button", { name: "New announcement" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Title" }).fill(title);
  await dialog.getByRole("textbox", { name: "Message" }).fill("This is a test announcement for all users.");
  await dialog.getByRole("button", { name: "Save announcement" }).click();
  await expect(page.getByText("Announcement published")).toBeVisible();
  await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 15_000 });

  // Reports tabs + CSV export
  await page.goto("/app/reports");
  await expect(page.getByRole("tab", { name: "Academic" })).toBeVisible();
  await page.getByRole("tab", { name: "Financial" }).click();
  await expect(page.getByText("Collected")).toBeVisible();
  await page.getByRole("tab", { name: "Administrative" }).click();
  await expect(page.getByText("Library copies")).toBeVisible();
  const csv = await page.request.get("/api/v1/reports/export?type=administrative");
  expect([csv.status(), csv.headers()["content-type"]?.includes("text/csv")]).toEqual([200, true]);
  await expectNoOverflow(page);

  // Parent portal sees transport, announcement, and notification bell
  await page.context().clearCookies();
  await signIn(page, "parent");
  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(page.getByText(title).first()).toBeVisible();
  await page.goto("/app/transport");
  await expect(page.getByRole("heading", { name: "Transport" })).toBeVisible();
  await expect(page.getByRole("tablist")).toBeVisible();
  await expect(page.getByText(/North Loop|South Express|Not enrolled in school transport/).first()).toBeVisible();
  await expectNoOverflow(page);
});
