import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { everyMonth } from "@/components/dashboard/charts";
import { nativeProps } from "@/components/forms/fields";
import { formSchema, outside, RecordForm, type FormField } from "@/components/forms/record-form";
import { paperProblem } from "@/features/exams/papers-editor";
import { bandProblem } from "@/features/exams/setup-page";
import { amountOrZero, amountText, emailText, markText, optionalAmount, optionalDate, optionalInt, optionalPhone, optionalPin, optionalText, optionalTime, requiredDate, requiredInt, requiredText } from "@/features/resources/schemas";
import { addDays, localToday } from "@/lib/format";
import { limitsOf } from "@/lib/limits";

const shape = {
  name: requiredText("a name", 60), note: optionalText(500), seats: requiredInt(1, 200), age: optionalInt(0, 70), fee: amountText, fine: amountOrZero, salary: optionalAmount, marks: markText,
  day: requiredDate, until: optionalDate, at: optionalTime, phone: optionalPhone, email: emailText, pin: optionalPin, rows: z.array(z.object({ amount: amountText })),
};
describe("limits read from a schema", () => {
  it.each([["a plain object", z.object(shape)], ["an object with a rule across fields", z.object(shape).refine(() => true)]])("knows input, range and length in %s", (_, schema) => {
    const of = (path: string) => limitsOf(schema, path);
    expect(of("name")).toMatchObject({ maxLength: 60 });
    expect(of("note")).toMatchObject({ maxLength: 500 });
    expect(of("seats")).toEqual({ input: "number", min: 1, max: 200, int: true });
    expect(of("age")).toEqual({ input: "number", min: 0, max: 70, int: true });
    expect(of("fee")).toMatchObject({ input: "money", min: 0.01, max: 99_999_999.99 });
    expect(of("fine")).toMatchObject({ input: "money", min: 0 });
    expect(of("salary")).toMatchObject({ input: "money", min: 0.01 });
    expect(of("marks")).toMatchObject({ input: "number", min: 0, max: 9999.99 });
    expect(of("day")).toMatchObject({ input: "date", min: "1900-01-01", max: "2100-12-31" });
    expect(of("until").input).toBe("date");
    expect(of("at").input).toBe("time");
    expect(of("phone")).toMatchObject({ input: "tel", maxLength: 20 });
    expect(of("email")).toMatchObject({ input: "email", maxLength: 190 });
    expect(of("pin")).toMatchObject({ input: "digits", maxLength: 6 });
    expect(of("rows.0.amount").input).toBe("money");
    expect(of("unknown")).toEqual({});
  });
  it("survives a later rule on the same field", () => {
    expect(limitsOf(z.object({ fee: amountText.refine((v) => Number(v) < 5) }), "fee")).toMatchObject({ input: "money", min: 0.01 });
    expect(limitsOf(z.object({ isbn: optionalText(32).refine((v) => v === null || v.length > 9) }), "isbn")).toMatchObject({ maxLength: 32 });
  });
  it("turns limits into browser attributes", () => {
    expect(nativeProps({ input: "number", min: 1, max: 5, int: true })).toMatchObject({ type: "number", min: 1, max: 5, step: 1, inputMode: "numeric" });
    expect(nativeProps({ input: "money", min: 0 })).toMatchObject({ type: "number", step: 0.01, inputMode: "decimal" });
    expect(nativeProps({ input: "digits", maxLength: 6 })).toMatchObject({ type: "text", inputMode: "numeric", maxLength: 6 });
  });
});
describe("values the schemas refuse", () => {
  it.each([[amountText, "0"], [amountText, "-5"], [amountText, "1.234"], [amountText, "100000000"], [markText, "10000"], [requiredInt(1, 50), "1.5"], [requiredInt(1, 50), "51"], [requiredInt(1, 50), ""], [requiredDate, "1899-12-31"], [requiredDate, "2101-01-01"], [optionalPin, "012345"], [optionalPin, "12345"], [optionalPhone, "abc"], [optionalTime, "24:00"]])("%# refuses %s", (schema, value) => {
    expect((schema as z.ZodType).safeParse(value).success).toBe(false);
  });
  it.each([[amountOrZero, "0"], [amountText, "99999999.99"], [optionalPin, ""], [optionalPhone, null], [optionalTime, "23:59"], [optionalAmount, ""]])("%# accepts %s", (schema, value) => {
    expect((schema as z.ZodType).safeParse(value).success).toBe(true);
  });
});
describe("limits that depend on other answers", () => {
  const end: FormField = { name: "end", label: "End", kind: "date", min: (v) => v.start as string, max: localToday };
  it("compares dates and numbers", () => {
    expect(outside(end, { start: "2026-05-02", end: "2026-05-01" })).toBe("Must be 02 May 2026 or later");
    expect(outside(end, { start: "2026-05-02", end: "2026-05-02" })).toBeUndefined();
    expect(outside(end, { start: "", end: addDays(localToday(), 1) })).toMatch(/or earlier$/);
    expect(outside(end, { start: "2026-05-02", end: "" })).toBeUndefined();
    expect(outside({ name: "n", label: "N", max: 9 }, { n: "10" })).toBe("Must be at most 9");
    expect(outside({ name: "n", label: "N", max: 9, showIf: () => false }, { n: "10" })).toBeUndefined();
  });
  it("shows the message and does not send the form", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => undefined);
    render(<RecordForm layout="page" groups={[{ fields: [{ name: "count", label: "Count", kind: "number", max: 5 }] }]} schema={formSchema(z.object({ count: requiredInt(1, 50) }))} submitLabel="Save" onSubmit={send} onCancel={vi.fn()} />);
    const box = screen.getByRole("spinbutton", { name: "Count" });
    expect([box.getAttribute("min"), box.getAttribute("max")]).toEqual(["1", "5"]);
    await user.type(box, "-e8");
    expect(box).toHaveValue(8);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Must be at most 5");
    expect(send).not.toHaveBeenCalled();
    await user.clear(box);
    await user.type(box, "3");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(send).toHaveBeenCalledWith({ count: 3 });
  });
});
describe("examination rules", () => {
  const exam = { startsOn: "2026-05-01", endsOn: "2026-05-10" };
  const paper = { name: "English", date: "2026-05-02", startsAt: "09:00", endsAt: "12:00", maxMarks: "50", passMarks: "17" };
  it("names the subject that is wrong", () => {
    expect(paperProblem(paper, exam)).toBeUndefined();
    expect(paperProblem({ ...paper, date: "2026-05-11" }, exam)).toMatch(/^English: choose a date/);
    expect(paperProblem({ ...paper, endsAt: "09:00" }, exam)).toMatch(/end must be after/);
    expect(paperProblem({ ...paper, passMarks: "51" }, exam)).toMatch(/0 to 50/);
    expect(paperProblem({ ...paper, maxMarks: "0" }, exam)).toMatch(/maximum/);
    expect(paperProblem({ ...paper, date: "" }, exam)).toMatch(/^Fill in/);
  });
  it("checks a grade scale", () => {
    const band = (grade: string, from: number | string) => ({ grade, from, remark: "" }) as never;
    expect(bandProblem([band("A", 50), band("F", 0)])).toBeUndefined();
    expect(bandProblem([band("A", 101), band("F", 0)])).toMatch(/0 to 100/);
    expect(bandProblem([band("A", 50), band("A", 0)])).toMatch(/used once/);
    expect(bandProblem([band("A", 50), band("F", 10)])).toMatch(/start at 0/);
    expect(bandProblem([band("", 50), band("F", 0)])).toMatch(/needs a grade/);
  });
});
it("shows months without payments", () => {
  expect(everyMonth([{ month: "2026-11", total: "5.00" }, { month: "2027-02", total: "7.00" }]).map((m) => [m.month, m.total])).toEqual([["2026-11", 5], ["2026-12", 0], ["2027-01", 0], ["2027-02", 7]]);
  expect(everyMonth([])).toEqual([]);
});
