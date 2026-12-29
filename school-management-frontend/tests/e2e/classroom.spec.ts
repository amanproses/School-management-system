import type { Page } from "@playwright/test";
import { choose, expect, expectNoOverflow, signIn, test } from "./helpers";

const shotOf = (page: Page, project: string) => (name: string) => page.screenshot({ path: `test-results/shots/${name}-${project}.png` });
/** A weekday of its own for each run, so repeated runs do not meet attendance that is already saved. */
function freeDay(project: string) {
  const days = Array.from({ length: 200 }, (_, i) => new Date(Date.now() - (30 + i) * 86_400_000).toISOString().slice(0, 10));
  return days[(Math.floor(Date.now() / 1000) % 100) * 2 + (project === "mobile" ? 1 : 0)]!;
}

test("a teacher marks attendance, a correction is recorded, and the parent sees it", async ({ page }, info) => {
  test.setTimeout(90_000);
  const shot = shotOf(page, info.project.name);
  const date = freeDay(info.project.name);
  await signIn(page, "teacher", "riverside");
  await page.goto("/app/attendance");
  await page.getByLabel("Date").fill(date);
  await page.getByRole("button", { name: /Class 1 – A/ }).click();
  const child = page.getByRole("listitem").filter({ hasText: "ADM00001" });
  await expect(child).toBeVisible();
  const name = (await child.locator("span.font-medium").first().textContent())!;
  if (await page.getByRole("button", { name: "Save attendance" }).count()) {
    await child.getByText("Absent", { exact: true }).click();
    await page.getByRole("button", { name: "Mark the rest present" }).click();
    await expect(child.getByRole("radio", { name: "Absent" })).toBeChecked();
    await expectNoOverflow(page);
    await shot("attendance-mark");
    await page.getByRole("button", { name: "Save attendance" }).click();
    await expect(page.getByText("Attendance saved")).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Save attendance" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Correct/ })).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, "school.admin", "riverside");
  await page.goto("/app/attendance");
  await page.getByLabel("Date").fill(date);
  await page.getByRole("button", { name: /Class 1 – A/ }).click();
  const target = (await child.getByText("Late", { exact: true }).count()) ? "Absent" : "Late";
  await page.getByRole("button", { name: `Correct ${name}` }).click();
  await choose(page, "Correct status", target);
  await page.getByRole("textbox", { name: "Reason" }).fill("Arrived after the roll call");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Attendance corrected")).toBeVisible();
  await expect(child.getByText(target, { exact: true })).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, "parent", "riverside");
  await page.goto("/app/attendance");
  const shown = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(date));
  await expect(page.getByRole("region", { name: new RegExp(name) }).or(page.locator("section", { hasText: name })).first().getByRole("listitem").filter({ hasText: shown })).toContainText(target);
  await expectNoOverflow(page);
  await shot("attendance-parent");
});

test("homework goes to the student and back with marks", async ({ page }, info) => {
  test.setTimeout(90_000);
  const shot = shotOf(page, info.project.name);
  const title = `Essay ${info.project.name}${Date.now()}`;
  const due = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
  await signIn(page, "teacher");
  await page.goto("/app/homework");
  await page.getByRole("button", { name: "Give homework" }).click();
  await choose(page, "Class and subject", "Class 1 – A, Mathematics");
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.getByRole("dialog").getByLabel("Due").fill(due);
  await page.getByRole("spinbutton", { name: "Marks" }).fill("20");
  await page.getByLabel("Attachment", { exact: true }).setInputFiles({ name: "task.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
  await expect(page.getByRole("button", { name: "Remove task.png" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Give homework" }).click();
  await expect(page.getByText("Homework given")).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, "student");
  await page.goto("/app/homework");
  await page.getByRole("button", { name: title }).click();
  await expect(page.getByRole("link", { name: "task.png" })).toBeVisible();
  await page.getByRole("button", { name: "Submit work" }).click();
  await page.getByRole("textbox", { name: "Answer" }).fill("My essay");
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText("Work submitted")).toBeVisible();
  const url = page.url();

  await page.context().clearCookies();
  await signIn(page, "teacher");
  await page.goto(url);
  await page.getByRole("button", { name: /^Review / }).click();
  await expect(page.getByText("My essay")).toBeVisible();
  await page.getByRole("spinbutton", { name: "Marks out of 20" }).fill("25");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("Not more than 20")).toBeVisible();
  await page.getByRole("spinbutton", { name: "Marks out of 20" }).fill("17.5");
  await page.getByRole("textbox", { name: "Feedback" }).fill("Well argued");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("17.5 / 20")).toBeVisible();
  await expectNoOverflow(page);
  await shot("homework");

  await page.context().clearCookies();
  await signIn(page, "student");
  await page.goto(url);
  await expect(page.getByText("Well argued")).toBeVisible();
  await expect(page.getByRole("button", { name: "Change your work" })).toHaveCount(0);
});

test("the timetable refuses clashes and shows each person their own week", async ({ page }, info) => {
  test.setTimeout(60_000);
  const shot = shotOf(page, info.project.name);
  const mobile = info.project.name === "mobile";
  const school = mobile ? "riverside" : "greenfield";
  await signIn(page, "school.admin", school);
  await page.goto("/app/timetable");
  await choose(page, "Show", "Section");
  await choose(page, "Section", "Class 1 – A");
  if (mobile) await choose(page, "Day", "Saturday");
  const slot = (action: string) => page.getByRole("button", { name: new RegExp(`^${action}.*, Saturday, Period 1$`) });
  await expect(slot("(Add|Edit)")).toBeVisible();
  // An earlier run that stopped halfway may have left its lesson.
  if (await slot("Edit").count()) {
    await slot("Edit").click();
    await page.getByRole("button", { name: "Remove lesson" }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
  }
  await slot("Add lesson").click();
  await choose(page, "Subject", "English");
  await page.getByRole("dialog").getByRole("button", { name: "Add lesson" }).click();
  await expect(slot("Edit English")).toBeVisible();
  await expectNoOverflow(page);
  await shot("timetable");
  await slot("Edit English").click();
  await page.getByRole("button", { name: "Remove lesson" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(slot("Add lesson")).toBeVisible();

  if (mobile) await choose(page, "Day", "Monday");
  await page.getByRole("button", { name: /^Edit .*, Monday, Period 1$/ }).click();
  const teacher = (await page.getByRole("combobox", { name: "Teacher" }).textContent())!.trim();
  await page.getByRole("button", { name: "Cancel" }).click();
  await choose(page, "Section", "Class 1 – B");
  // Another section opens on today again.
  if (mobile) await choose(page, "Day", "Monday");
  await page.getByRole("button", { name: /, Monday, Period 1$/ }).click();
  await page.getByRole("combobox", { name: "Teacher" }).click();
  await page.getByPlaceholder("Type to search").fill(teacher);
  await page.getByRole("option", { name: teacher }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /Save changes|Add lesson/ }).click();
  await expect(page.getByText(`${teacher} already teaches Class 1 – A in this period`)).toBeVisible();

  for (const role of ["teacher", "student", "parent"]) {
    await page.context().clearCookies();
    await signIn(page, role, school);
    await page.goto("/app/timetable");
    await expect(page.getByText("Period 1").locator("visible=true").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Add|Edit)/ })).toHaveCount(0);
    await expectNoOverflow(page);
  }
});
