import { expect, expectNoOverflow, signIn, test } from "./helpers";

/** Needs ASSISTANT_ENABLED=true in the backend. The typed answer is made up here, so the test needs no AI and does not wait for one. */
test("quick answers come from the records and typed answers from the AI", async ({ page }, info) => {
  await signIn(page, "school.admin");
  await page.getByRole("button", { name: "Ask" }).click();
  const panel = page.getByRole("dialog", { name: "Ask about your school" });
  await panel.getByRole("button", { name: "Students and staff" }).click();
  await expect(panel.getByText(/Active students: \d+/)).toBeVisible();
  await expect(panel.getByText(/Checked at/)).toBeVisible();

  await page.route("**/api/v1/assistant/ask", (route) => route.fulfill({ contentType: "application/x-ndjson", body: ['{"type":"text","text":"There are 80 students."}', '{"type":"done","pages":["/app/students"],"checkedAt":"2026-12-29T10:00:00Z"}'].join("\n") }));
  await panel.getByLabel("Your question").fill("How many students are there?");
  await page.keyboard.press("Enter");
  await expect(panel.getByText("There are 80 students.")).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({ path: `test-results/shots/assistant-${info.project.name}.png` });
  await panel.getByRole("link", { name: /Students/ }).click();
  await expect(page).toHaveURL(/\/app\/students/);
  await expect(panel).toHaveCount(0);
});
test("a student gets only their own quick answers", async ({ page }) => {
  await signIn(page, "student");
  await page.getByRole("button", { name: "Ask" }).click();
  const quick = page.getByRole("group", { name: "Quick answers" });
  await expect(quick.getByRole("button", { name: "Pending fees" })).toBeVisible();
  await expect(quick.getByRole("button", { name: "Fee summary" })).toHaveCount(0);
});
