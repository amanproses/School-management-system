import { expect, expectNoOverflow, PASSWORD, signIn, test } from "./helpers";

test("visitors are sent to sign in and returned to the page they wanted", async ({ page }) => {
  await page.goto("/app/users");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fusers/);
  await page.getByLabel("Email").fill("school.admin@greenfield.test");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Email or password is incorrect" })).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app\/users/);
  await expect(page.getByRole("button", { name: "Demo Teacher" })).toBeVisible();
});

test("the menu and pages follow permissions", async ({ page, isMobile }) => {
  await signIn(page, "teacher");
  if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Users" })).toHaveCount(0);
  await page.goto("/app/users");
  await expect(page.getByText("You do not have access to this page")).toBeVisible();
});

test("the grid lists only the user's own school", async ({ page }, info) => {
  await signIn(page, "school.admin", "riverside");
  await page.goto("/app/users");
  await expect(page.getByRole("button", { name: "Demo Teacher" })).toBeVisible();
  await expect(page.getByText("greenfield.test")).toHaveCount(0);
  await expectNoOverflow(page);
  await page.screenshot({ path: `test-results/shots/users-${info.project.name}.png` });
});

test("search, sort, filter and export", async ({ page }) => {
  await signIn(page, "school.admin");
  await page.goto("/app/users");
  await page.getByRole("searchbox", { name: "Search Users" }).fill("princ");
  await expect(page.getByText("1–2 of 2")).toBeVisible();
  await expect(page).toHaveURL(/q=princ/);
  await page.reload();
  await expect(page.getByText("1–2 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: "Add condition" }).click();
  await page.getByLabel("Value").fill("Librarian");
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^users-.*\.csv$/);
});

test("an administrator adds a role and a user, then removes them", async ({ page }, info) => {
  const tag = `${info.project.name}${Date.now()}`;
  await signIn(page, "school.admin");
  await page.goto("/app/roles");
  await page.getByRole("button", { name: "Add role" }).click();
  await page.getByLabel("Name").fill(`Role ${tag}`);
  await page.getByRole("checkbox", { name: "View users" }).check();
  await page.screenshot({ path: `test-results/shots/role-${info.project.name}.png` });
  await page.getByRole("dialog").getByRole("button", { name: "Add role" }).click();
  await expect(page.getByText("Role added")).toBeVisible();

  await page.goto("/app/users");
  await page.getByRole("button", { name: "Add user" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: "Add user" }).click();
  await expect(form.getByText("Enter the full name")).toBeVisible();
  await form.getByLabel("Full name").fill(`Person ${tag}`);
  await form.getByLabel("Email").fill("teacher@greenfield.test");
  await form.getByRole("checkbox", { name: `Role ${tag}` }).check();
  await form.getByRole("button", { name: "Add user" }).click();
  await expect(page.getByText("This email address is already in use")).toBeVisible();
  await form.getByLabel("Email").fill(`${tag}@greenfield.test`);
  await form.getByRole("button", { name: "Add user" }).click();
  await expect(page.getByText("User added and invited")).toBeVisible();

  await page.getByRole("searchbox", { name: "Search Users" }).fill(tag);
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.getByRole("button", { name: "Row actions" }).click();
  await page.getByRole("menuitem", { name: "Deactivate" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("User deactivated")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Inactive" })).toBeVisible();
});

test("a saved view opens by default", async ({ page, isMobile }, info) => {
  test.skip(isMobile, "Views are per account, so one project checks them");
  await signIn(page, "principal");
  await page.goto("/app/users");
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("checkbox", { name: "Phone" }).uncheck();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Views" }).click();
  const name = `View ${info.workerIndex}${Date.now()}`;
  await page.getByLabel("View name").fill(name);
  await page.getByRole("checkbox", { name: "Open with this view" }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`Saved "${name}"`)).toBeVisible();
  await page.goto("/app/users");
  await expect(page.getByRole("columnheader", { name: /^Email/ })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /^Phone/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Views" }).click();
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await expect(page.getByRole("button", { name: `Delete ${name}` })).toHaveCount(0);
});

test("other screens render cleanly", async ({ page }, info) => {
  await signIn(page, "school.admin");
  for (const path of ["", "/audit", "/account", "/roles"]) {
    await page.goto(`/app${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoOverflow(page);
    await page.screenshot({ path: `test-results/shots/${path.slice(1) || "home"}-${info.project.name}.png` });
  }
  await page.goto("/login");
  await page.screenshot({ path: `test-results/shots/login-${info.project.name}.png` });
});
