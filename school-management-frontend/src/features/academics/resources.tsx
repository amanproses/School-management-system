import { z } from "zod";
import type { GridRow } from "@/components/data-grid/types";
import { StatusBadge } from "@/components/feedback/states";
import { choice, codeText, optionalInt, optionalText, requiredDate, requiredInt, requiredText } from "@/features/resources/schemas";
import type { FormField } from "@/components/forms/record-form";
import type { Resource } from "@/features/resources/resource-page";

const active: FormField = { name: "isActive", label: "Active", kind: "switch", hint: "Inactive records are kept but not offered for new work." };
const name: FormField = { name: "name", label: "Name", required: true };
const activeColumn = { key: "isActive", header: "Status", type: "boolean", width: 110, render: (r: GridRow) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> } as const;
const nameColumn = { key: "name", header: "Name", type: "text", width: 220, pinned: "start", mark: "thing" } as const;
const manage = "academic.manage";
const schema = (shape: z.ZodRawShape) => z.object(shape) as unknown as Resource<GridRow>["schema"];
const subjectTypes = [{ value: "theory", label: "Theory" }, { value: "practical", label: "Practical" }, { value: "both", label: "Theory and practical" }];

export const sessions: Resource<GridRow> = {
  key: "sessions", title: "Academic sessions", singular: "Session", description: "School years. Records such as attendance and fees belong to a session.", endpoint: "/academics/sessions", manage, defaultSort: "startsOn:desc",
  columns: [nameColumn, { key: "startsOn", header: "Starts", type: "date", width: 130 }, { key: "endsOn", header: "Ends", type: "date", width: 130 }, { key: "isCurrent", header: "Current", type: "boolean", width: 110, render: (r) => (r.isCurrent ? <StatusBadge status="active" label="Current" /> : null) }],
  fields: [{ ...name, hint: "For example 2026-27" }, { name: "startsOn", label: "Starts on", kind: "date", required: true }, { name: "endsOn", label: "Ends on", kind: "date", required: true, min: (v) => v.startsOn as string }],
  schema: z.object({ name: requiredText("a name", 60), startsOn: requiredDate, endsOn: requiredDate }).refine((v) => v.endsOn > v.startsOn, { path: ["endsOn"], message: "Must be after the start date" }) as never,
  defaults: {}, emptyHint: "Add the current school year first.",
};
export const classes: Resource<GridRow> = {
  key: "classes", title: "Classes", singular: "Class", description: "Year groups, listed in teaching order", endpoint: "/academics/classes", manage, defaultSort: "sortOrder:asc,name:asc",
  columns: [nameColumn, { key: "code", header: "Code", type: "text", width: 100 }, { key: "sections", header: "Sections", type: "text", width: 200, queryable: false, render: (r) => (r.sections as string[]).join(", ") || "–" }, { key: "subjectCount", header: "Subjects", type: "number", width: 100, queryable: false }, { key: "sortOrder", header: "Order", type: "number", width: 90 }, activeColumn],
  fields: [name, { name: "code", label: "Code", required: true, hint: "A short label such as C1" }, { name: "sortOrder", label: "Order", kind: "number", hint: "Lower numbers come first" }, active],
  schema: schema({ name: requiredText("a name", 60), code: codeText, sortOrder: requiredInt(0, 1000), isActive: z.boolean() }), defaults: { sortOrder: 0, isActive: true }, emptyHint: "Add a class, then its sections and subjects.",
};
export const sections: Resource<GridRow> = {
  key: "sections", title: "Sections", singular: "Section", description: "Groups within a class", endpoint: "/academics/sections", manage, defaultSort: "classOrder:asc,name:asc",
  columns: [{ key: "className", header: "Class", type: "text", width: 200, pinned: "start", mark: "thing" }, { key: "name", header: "Section", type: "text", width: 120 }, { key: "capacity", header: "Capacity", type: "number", width: 110 }, activeColumn],
  fields: [{ name: "classId", label: "Class", required: true, createOnly: true, source: { endpoint: "/academics/classes" } }, { ...name, label: "Section", hint: "For example A" }, { name: "capacity", label: "Capacity", kind: "number" }, active],
  schema: schema({ classId: choice("a class"), name: requiredText("a name", 30), capacity: optionalInt(1, 500), isActive: z.boolean() }), defaults: { isActive: true }, emptyHint: "Every class needs at least one section.",
};
export const subjects: Resource<GridRow> = {
  key: "subjects", title: "Subjects", singular: "Subject", description: "What the school teaches. Assign subjects from the Classes screen.", endpoint: "/academics/subjects", manage, defaultSort: "name:asc",
  columns: [nameColumn, { key: "code", header: "Code", type: "text", width: 110 }, { key: "type", header: "Type", type: "enum", width: 170, options: subjectTypes }, activeColumn],
  fields: [name, { name: "code", label: "Code", required: true }, { name: "type", label: "Type", kind: "select", required: true, options: subjectTypes }, active],
  schema: schema({ name: requiredText("a name"), code: codeText, type: choice("a type"), isActive: z.boolean() }), defaults: { type: "theory", isActive: true }, emptyHint: "Add the subjects you teach.",
};
export const departments: Resource<GridRow> = {
  key: "departments", title: "Departments", singular: "Department", description: "Groups of staff", endpoint: "/academics/departments", manage, defaultSort: "name:asc",
  columns: [nameColumn, { key: "description", header: "Description", type: "text", width: 300 }, activeColumn], fields: [name, { name: "description", label: "Description", kind: "multiline" }, active],
  schema: schema({ name: requiredText("a name"), description: optionalText(), isActive: z.boolean() }), defaults: { isActive: true }, emptyHint: "For example Science or Administration.",
};
export const designations: Resource<GridRow> = {
  key: "designations", title: "Designations", singular: "Designation", description: "Job titles for staff", endpoint: "/academics/designations", manage, defaultSort: "name:asc",
  columns: [nameColumn, activeColumn], fields: [name, active], schema: schema({ name: requiredText("a name"), isActive: z.boolean() }), defaults: { isActive: true }, emptyHint: "For example Senior Teacher.",
};
export const rooms: Resource<GridRow> = {
  key: "rooms", title: "Rooms", singular: "Room", description: "Places that can be scheduled in a timetable", endpoint: "/academics/rooms", manage, defaultSort: "name:asc",
  columns: [nameColumn, { key: "capacity", header: "Capacity", type: "number", width: 110 }, activeColumn], fields: [name, { name: "capacity", label: "Capacity", kind: "number" }, active],
  schema: schema({ name: requiredText("a name", 60), capacity: optionalInt(1, 5000), isActive: z.boolean() }), defaults: { isActive: true }, emptyHint: "Add classrooms and labs.",
};
export const feeCategories: Resource<GridRow> = {
  key: "fee-categories", title: "Fee categories", singular: "Category", description: "Types of charge, such as tuition or lab fees", endpoint: "/fee-setup/categories", manage: "fee.create", defaultSort: "name:asc",
  columns: [nameColumn, { key: "description", header: "Description", type: "text", width: 300 }, activeColumn], fields: [name, { name: "description", label: "Description", kind: "multiline" }, active],
  schema: schema({ name: requiredText("a name"), description: optionalText(), isActive: z.boolean() }), defaults: { isActive: true }, emptyHint: "Add at least one before creating a fee structure.",
};
