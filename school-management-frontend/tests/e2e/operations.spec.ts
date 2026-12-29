import { choose, expect, expectNoOverflow, lookup, signIn, test } from "./helpers";

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test("a book is added, lent, returned with a fine, and deleted", async ({ page }) => {
  test.setTimeout(90_000);
  const title = `Test Book ${Date.now()}`;
  await signIn(page, "librarian");
  await page.goto("/app/library");
  await page.getByRole("button", { name: "Add book" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("textbox", { name: "Title" }).fill(title);
  await form.getByRole("textbox", { name: "Author" }).fill("Sample Author");
  await form.getByRole("spinbutton", { name: "Copies to add" }).fill("51");
  await form.getByRole("spinbutton", { name: "Year published" }).fill("1200");
  await form.getByRole("button", { name: "Add book" }).click();
  await expect(form.getByText("Must be at most 50")).toBeVisible();
  await expect(form.getByText("Must be at least 1400")).toBeVisible();
  await form.getByRole("spinbutton", { name: "Copies to add" }).fill("2");
  await form.getByRole("spinbutton", { name: "Year published" }).fill("2020");
  await form.getByRole("button", { name: "Add book" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("2 of 2")).toBeVisible();
  await expectNoOverflow(page);

  await page.getByRole("button", { name: /^Issue ACC/ }).first().click();
  await expect(form.getByLabel("Due date")).toHaveAttribute("min", /^\d{4}-/);
  await lookup(page, "Student", "Aarav Sample");
  await form.getByRole("button", { name: "Issue book" }).click();
  await expect(page.getByText("1 of 2")).toBeVisible();
  await expect(page.getByText("Aarav Sample")).toBeVisible();

  await page.goto(`/app/library/issues?q=${encodeURIComponent(title)}`);
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.getByRole("button", { name: "Return book" }).click();
  await form.getByRole("spinbutton", { name: "Fine" }).fill("10");
  await form.getByRole("button", { name: "Save return" }).click();
  await expect(page.getByText("Book returned")).toBeVisible();
  await page.getByRole("button", { name: "Mark fine paid" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Mark paid" }).click();
  await expect(page.getByText("Fine marked paid")).toBeVisible();

  await page.goto(`/app/library?q=${encodeURIComponent(title)}`);
  await page.getByRole("button", { name: title }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  await form.getByRole("textbox", { name: "Shelf location" }).fill("Z-9");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Z-9")).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
});

test("a student is put on a bus route and taken off again", async ({ page }, info) => {
  test.setTimeout(90_000);
  const student = info.project.name === "mobile" ? "Meera Testwala" : "Rohan Mockridge";
  await signIn(page, "transport.manager");
  await page.goto("/app/transport/routes");
  await page.getByRole("button", { name: "Stops and students" }).first().click();
  await expect(page.getByText(/seats taken/)).toBeVisible();
  await expectNoOverflow(page);

  await page.goto("/app/transport");
  await page.getByRole("button", { name: "Assign student" }).click();
  const form = page.getByRole("dialog");
  await lookup(page, "Student", student);
  await expect(form.getByRole("combobox", { name: "Stop" })).toBeDisabled();
  await choose(page, "Route", "North Loop");
  await form.getByRole("combobox", { name: "Stop" }).click();
  await page.getByRole("option").first().click();
  await form.getByLabel("End date").fill(day(-400));
  await form.getByRole("button", { name: "Assign" }).click();
  await expect(form.getByText(/or later$/)).toBeVisible();
  await form.getByLabel("End date").fill("");
  await form.getByRole("button", { name: "Assign" }).click();
  await expect(page.getByText("Student assigned")).toBeVisible();
  await page.goto(`/app/transport?q=${encodeURIComponent(student)}`);
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Assignment removed")).toBeVisible();
});

test("an announcement reaches only the people it was written to", async ({ page }) => {
  test.setTimeout(120_000);
  const title = `Notice ${Date.now()}`;
  await signIn(page, "school.admin");
  await page.goto("/app/announcements");
  await page.getByRole("button", { name: "New announcement" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("textbox", { name: "Title" }).fill(title);
  await form.getByRole("textbox", { name: "Message" }).fill("Please bring the signed form.");
  await choose(page, "Send to", /Chosen/);
  await form.getByRole("button", { name: "Save draft" }).click();
  await expect(form.getByText("Choose at least one role, class, section or person")).toBeVisible();
  await form.getByRole("checkbox", { name: "Parent", exact: true }).click();
  await form.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("To: Parent")).toBeVisible();
  await page.getByRole("button", { name: "Publish" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Announcement published")).toBeVisible();
  const url = page.url();

  await page.context().clearCookies();
  await signIn(page, "parent");
  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(page.getByText(title).first()).toBeVisible();
  await page.context().clearCookies();
  await signIn(page, "student");
  await page.goto(url);
  await expect(page.getByRole("alert").filter({ hasText: /not found/i })).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, "school.admin");
  await page.goto(url);
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("heading", { name: "Announcements" })).toBeVisible();
});

test("reports show their figures and download in every format", async ({ page }) => {
  await signIn(page, "school.admin");
  await expect(page.getByText("Active students")).toBeVisible();
  await expect(page.getByText("Library books issued")).toBeVisible();
  await expectNoOverflow(page);
  await page.goto("/app/reports");
  await page.getByRole("tab", { name: "Financial" }).click();
  await expect(page.getByText("Outstanding")).toBeVisible();
  await page.getByRole("tab", { name: "Administrative" }).click();
  await expect(page.getByRole("heading", { name: "Transport routes" })).toBeVisible();
  for (const [label, end] of [["CSV", ".csv"], ["Excel", ".xlsx"], ["PDF", ".pdf"]] as const) {
    await page.getByRole("button", { name: "Export" }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: label, exact: true }).click()]);
    expect(file.suggestedFilename()).toContain(end);
    await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
  }
  await expectNoOverflow(page);
});

test("a parent sees each child and nothing of other riders", async ({ page }) => {
  await signIn(page, "parent");
  await expect(page.getByRole("region", { name: "Attendance" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Fees" })).toBeVisible();
  await page.goto("/app/transport");
  await expect(page.getByText(/North Loop|South Express|Not enrolled in school transport/).first()).toBeVisible();
  expect((await page.request.get("/api/v1/transport/drivers")).status()).toBe(403);
  await expectNoOverflow(page);
});
