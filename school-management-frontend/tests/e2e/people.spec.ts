import type { Page } from "@playwright/test";
import { activate, choose, expect, expectNoOverflow, lookup, signIn, signInAs, test } from "./helpers";

const box = (page: Page, name: string | RegExp) => page.getByRole("textbox", { name });
const shotOf = (page: Page, project: string) => (name: string) => page.screenshot({ path: `test-results/shots/${name}-${project}.png` });

test("an enquiry becomes a student whose parent can sign in", async ({ page }, info) => {
  test.setTimeout(90_000);
  const shot = shotOf(page, info.project.name);
  const tag = `${info.project.name}${Date.now()}`;
  const [name, email] = [`Applicant ${tag}`, `guardian@${tag}.test`];
  await signIn(page, "school.admin");
  await page.goto("/app/admissions");
  await page.getByRole("button", { name: "Add applicant" }).click();
  await choose(page, "Class", "Class 4");
  await box(page, "First name").fill("Applicant");
  await box(page, "Last name").fill(tag);
  await box(page, "Full name").fill(`Guardian ${tag}`);
  await choose(page, "Relation", "Mother");
  await box(page, "Phone").fill("+91 9000000077");
  await box(page, "Email").fill(email);
  await page.getByRole("dialog").getByRole("button", { name: "Add applicant" }).click();
  await page.getByRole("button", { name }).click();
  for (const step of ["Mark as applied", "Start review", "Approve"]) {
    await page.getByRole("button", { name: step, exact: true }).click();
    await page.getByRole("dialog").last().getByRole("button", { name: step, exact: true }).last().click();
    await expect(page.getByText("Application updated").first()).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
  }
  await page.getByLabel("Document file").setInputFiles({ name: "birth.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
  await page.getByRole("button", { name: "Add document" }).last().click();
  await expect(page.getByRole("link", { name: "birth" })).toBeVisible();
  await shot("application");
  await page.getByRole("button", { name: "Enrol student" }).click();
  await choose(page, "Section of Class 4", "A");
  await page.getByRole("dialog").last().getByRole("button", { name: "Enrol student" }).last().click();
  await page.getByRole("link", { name: "Open student profile" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
  await expectNoOverflow(page);
  await shot("student");
  await page.getByRole("tab", { name: "Documents" }).click();
  await expect(page.getByRole("link", { name: "birth" })).toBeVisible();
  await page.getByRole("tab", { name: "Parents" }).click();
  await page.getByRole("link", { name: `Guardian ${tag}` }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Invitation sent")).toBeVisible();

  await activate(page, email);
  await signInAs(page, email);
  await page.goto("/app/students");
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.getByRole("button", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
});

test("a new teacher is registered, assigned a class and sees only those students", async ({ page }, info) => {
  test.setTimeout(90_000);
  const shot = shotOf(page, info.project.name);
  const tag = `${info.project.name}${Date.now()}`;
  const [name, email] = [`Teacher ${tag}`, `teacher@${tag}.test`];
  await signIn(page, "school.admin", "riverside");
  // Its own section, so repeated runs never compete for the same class.
  await page.goto("/app/academics/sections");
  await page.getByRole("button", { name: "Add section" }).click();
  await choose(page, "Class", "Class 5");
  await box(page, /^Section/).fill(tag.slice(-12));
  await page.getByRole("dialog").getByRole("button", { name: "Add section" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/app/staff/new");
  await box(page, "First name").fill("Teacher");
  await box(page, "Last name").fill(tag);
  await box(page, "Phone").fill("+91 9000000066");
  await box(page, "Qualifications").fill("B.Ed, Example University, 2015");
  await page.getByRole("switch", { name: "This person teaches" }).click();
  await page.getByRole("switch", { name: "Invite this person to sign in" }).click();
  await box(page, "Sign-in email").fill(email);
  await page.getByRole("checkbox", { name: "Teacher", exact: true }).click();
  await expectNoOverflow(page);
  await shot("staff-form");
  await page.getByRole("button", { name: "Register staff" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
  await expect(page.getByText("B.Ed, Example University, 2015")).toBeVisible();

  await page.getByRole("link", { name: "Manage assignments" }).click();
  await page.getByRole("button", { name: "Assign teacher" }).click();
  await choose(page, "Class and section", `Class 5 – ${tag.slice(-12)}`);
  await lookup(page, "Teacher", name);
  await page.getByRole("dialog").getByRole("button", { name: "Assign teacher" }).click();
  await expect(page.getByText("Teacher assigned")).toBeVisible();

  await page.goto("/app/students/new");
  await choose(page, "Class and section", `Class 5 – ${tag.slice(-12)}`);
  await box(page, "First name").fill("Pupil");
  await box(page, "Last name").fill(tag);
  await box(page, "Full name").fill("Sample Parent");
  await choose(page, "Relation", "Father");
  await box(page, "Phone number").fill("+91 9000000055");
  await page.getByRole("button", { name: "Register student" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`Pupil ${tag}`) })).toBeVisible();

  await activate(page, email);
  await signInAs(page, email);
  await page.goto("/app/students");
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await expect(page.getByRole("button", { name: `Pupil ${tag}` })).toBeVisible();
});

test("people screens work for each role", async ({ page }, info) => {
  const shot = shotOf(page, info.project.name);
  await signIn(page, "hr.staff");
  await page.goto("/app/staff/attendance");
  const row = page.getByRole("listitem").filter({ hasText: "Grace Placeholder" });
  await row.getByText("Late", { exact: true }).click();
  await expect(row.getByRole("radio", { name: "Late" })).toBeChecked();
  await expectNoOverflow(page);
  await shot("staff-attendance");
  await page.goto("/app/leave");
  await expect(page.getByText("12 of 12 days left")).toBeVisible();
  await expectNoOverflow(page);
  await page.context().clearCookies();
  await signIn(page, "parent");
  await page.goto("/app/students");
  await expect(page.getByText("1–2 of 2")).toBeVisible();
  await page.context().clearCookies();
  await signIn(page, "school.admin");
  await page.goto("/app/students/promotion");
  await choose(page, "From session", /^2026/);
  await choose(page, "From section", "Class 2 – B");
  await choose(page, "To session", /^2027/);
  await choose(page, "To section", "Class 3 – A");
  await expect(page.getByText("8 to promote")).toBeVisible();
  await expectNoOverflow(page);
  await shot("promotion");
  for (const path of ["students", "parents", "staff", "staff/assignments", "admissions"]) {
    await page.goto(`/app/${path}`);
    await expect(page.getByText(/^1–\d+ of \d+$/)).toBeVisible();
    await expectNoOverflow(page);
  }
});
