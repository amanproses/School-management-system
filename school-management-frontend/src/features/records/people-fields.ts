import type { FormField, Values } from "@/components/forms/record-form";
import { optionalChoice, optionalDate, optionalPin, optionalText, requiredText } from "@/features/resources/schemas";
import { humanize, localToday } from "@/lib/format";

export const asOptions = (values: readonly string[]) => values.map((value) => ({ value, label: humanize(value) }));
export const genders = asOptions(["female", "male", "other"]);
export const relations = asOptions(["mother", "father", "guardian", "other"]);
export const personFields: FormField[] = [{ name: "firstName", label: "First name", required: true }, { name: "lastName", label: "Last name" }, { name: "gender", label: "Gender", kind: "select", options: genders }, { name: "dateOfBirth", label: "Date of birth", kind: "date", max: localToday }];
export const personShape = { firstName: requiredText("the first name", 80), lastName: optionalText(80), gender: optionalChoice, dateOfBirth: optionalDate };
export const addressFields: FormField[] = [{ name: "addressLine", label: "Address", wide: true }, { name: "city", label: "City" }, { name: "state", label: "State" }, { name: "postalCode", label: "PIN code", hint: "6 digits" }];
export const addressShape = { addressLine: optionalText(255), city: optionalText(100), state: optionalText(100), postalCode: optionalPin };
export const addressOf = (r: Values) => [r.addressLine, r.city, r.state, r.postalCode].filter(Boolean).join(", ");
export const sectionLabel = (r: Values) => `${String(r.className)} – ${String(r.name)}`;
export const sectionField: FormField = { name: "sectionId", label: "Class and section", required: true, source: { endpoint: "/academics/sections", label: sectionLabel } };
export const sessionField: FormField = { name: "sessionId", label: "Session", required: true, source: { endpoint: "/academics/sessions", preselect: (r) => r.isCurrent === true } };
export const classField: FormField = { name: "classId", label: "Class", required: true, source: { endpoint: "/academics/classes" } };
export const parentLookup = { endpoint: "/parents", label: (r: Values) => String(r.name), detail: (r: Values) => [r.phone, ...((r.children as string[]) ?? [])].filter(Boolean).join(", ") };
export const studentLookup = { endpoint: "/students", label: (r: Values) => String(r.fullName), detail: (r: Values) => [r.admissionNumber, r.className, r.sectionName].filter(Boolean).join(", ") };
export const teacherLookup = { endpoint: `/employees?filter=${encodeURIComponent(JSON.stringify({ op: "and", conditions: [{ field: "isTeacher", operator: "equals", value: true }, { field: "status", operator: "in", value: ["active"] }] }))}`, label: (r: Values) => String(r.fullName), detail: (r: Values) => [r.employeeCode, r.departmentName].filter(Boolean).join(", ") };
