"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { FormModal, formSchema, RecordForm, type FieldGroup, type FormField, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { addressFields, addressShape, personFields, personShape } from "@/features/records/people-fields";
import { emailText, optionalAmount, optionalChoice, optionalEmail, optionalInt, optionalText, phoneText, requiredDate } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { localToday } from "@/lib/format";
import { useSession } from "@/lib/session";

export interface Qualification { title: string; institution?: string | null; year?: number | null }
/** One qualification on each line, for example: B.Ed, Pune University, 2015 */
export function parseQualifications(text: string): Qualification[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
    const parts = line.split(",").map((p) => p.trim()).filter(Boolean);
    const year = /^(19|20)\d{2}$/.test(parts.at(-1) ?? "") && parts.length > 1 ? Number(parts.pop()) : null;
    return { title: parts[0]!, institution: parts.slice(1).join(", ") || null, year };
  });
}
export const formatQualification = (q: Qualification) => [q.title, q.institution, q.year].filter(Boolean).join(", ");

const shape = {
  ...personShape, phone: phoneText, email: optionalEmail, ...addressShape, isTeacher: z.boolean(), departmentId: optionalChoice, designationId: optionalChoice, joinedOn: requiredDate, experienceYears: optionalInt(0, 70), emergencyContact: optionalText(150),
  qualifications: z.string().max(2000).refine((v) => parseQualifications(v).every((q) => q.title && q.title.length <= 120), "Start each line with the qualification").transform(parseQualifications),
};
/** Staff are adults. The API refuses younger people too. */
const adultBy = () => { const today = localToday(); return `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`; };
const staffFields = personFields.map((f) => (f.name === "dateOfBirth" ? { ...f, max: adultBy } : f));
function useGroups(isNew: boolean): FieldGroup[] {
  const { can } = useSession();
  return useMemo(() => [
    { title: "Person", fields: [...staffFields, { name: "phone", label: "Phone", kind: "tel", required: true }, { name: "email", label: "Email", kind: "email" }] },
    { title: "Work", fields: [
      ...(isNew ? [{ name: "employeeCode", label: "Staff code", hint: "Leave empty to create one" }] : []), { name: "departmentId", label: "Department", source: { endpoint: "/academics/departments" } }, { name: "designationId", label: "Designation", source: { endpoint: "/academics/designations" } }, { name: "joinedOn", label: "Joined on", kind: "date", required: true },
      { name: "experienceYears", label: "Years of experience", kind: "number" }, ...(can("employee.salary.view") ? [{ name: "salary", label: "Monthly salary", hint: "Visible only to people with salary access" }] : []), { name: "qualifications", label: "Qualifications", kind: "multiline", placeholder: "B.Ed, Pune University, 2015", hint: "One on each line" }, { name: "isTeacher", label: "This person teaches", kind: "switch", hint: "Teachers can be given classes and subjects." },
    ] as FormField[] },
    { title: "Address and emergency", fields: [...addressFields, { name: "emergencyContact", label: "Emergency contact", hint: "Name and phone number", wide: true }] },
  ], [can, isNew]);
}
export function useRoleOptions(enabled: boolean) {
  return useQuery({ queryKey: ["grid", "/roles", "options"], enabled, queryFn: async () => (await api.page<{ id: string; name: string; code: string; isActive: boolean }>("/roles?pageSize=100")).rows.filter((r) => r.isActive && !["parent", "student"].includes(r.code)).map((r) => ({ value: r.id, label: r.name })) }).data ?? [];
}
const withAccount = (v: Values) => Boolean(v.createAccount);
const accountRefine = (v: { createAccount: boolean; accountEmail: string; roleIds: string[] }, ctx: z.RefinementCtx) => {
  if (!v.createAccount) return;
  if (!emailText.safeParse(v.accountEmail).success) ctx.addIssue({ code: "custom", path: ["accountEmail"], message: "Enter a valid email address" });
  if (!v.roleIds.length) ctx.addIssue({ code: "custom", path: ["roleIds"], message: "Choose at least one role" });
};
export function NewStaffPage() {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const mayInvite = can("user.manage") && can("role.view");
  const roles = useRoleOptions(mayInvite);
  const base = useGroups(true);
  const pay = can("employee.salary.view");
  const schema = useMemo(() => formSchema(z.object({ ...shape, ...(pay ? { salary: optionalAmount } : {}), employeeCode: optionalText(30), createAccount: z.boolean().default(false), accountEmail: z.string().trim().default(""), roleIds: z.array(z.string()).default([]) }).superRefine(accountRefine)), [pay]);
  const groups: FieldGroup[] = mayInvite ? [...base, { title: "Sign-in account", fields: [{ name: "createAccount", label: "Invite this person to sign in", kind: "switch", hint: "They get an email with a link to choose a password." }, { name: "accountEmail", label: "Sign-in email", kind: "email", required: true, showIf: withAccount }, { name: "roleIds", label: "Roles", kind: "checkboxes", options: roles, required: true, showIf: withAccount }] }] : base;
  return (
    <>
      <PageHeader title="Register staff" description="Teachers and all other staff" />
      <RecordForm layout="page" groups={groups} schema={schema} defaults={{ joinedOn: localToday() }} submitLabel="Register staff" onCancel={() => router.push("/app/staff")} aliases={{ "account.email": "accountEmail", "account.roleIds": "roleIds" }}
        onSubmit={async ({ createAccount, accountEmail, roleIds, employeeCode, ...v }) => {
          const res = await api.post<{ id: string; employeeCode: string; invitationSent: boolean | null }>("/employees", { ...v, ...(employeeCode ? { employeeCode } : {}), ...(createAccount ? { account: { email: accountEmail, roleIds } } : {}) });
          if (res.invitationSent === false) toast.warning(`Registered as ${res.employeeCode}, but the invitation email could not be sent.`); else toast.success(`Registered as ${res.employeeCode}`);
          await client.invalidateQueries({ queryKey: ["grid"] });
          router.push(`/app/staff/${res.id}`);
        }} />
    </>
  );
}
export function EditStaffModal({ employee, onClose, onDone }: { employee: Values; onClose: () => void; onDone: () => Promise<unknown> }) {
  const groups = useGroups(false);
  const pay = useSession().can("employee.salary.view");
  const schema = useMemo(() => formSchema(z.object({ ...shape, ...(pay ? { salary: optionalAmount } : {}) })), [pay]);
  return <FormModal size="lg" title="Edit staff" description={String(employee.fullName)} groups={groups} schema={schema} record={{ ...employee, qualifications: (employee.qualifications as Qualification[]).map(formatQualification).join("\n") }} submitLabel="Save changes" onClose={onClose} onSubmit={async (v) => { await api.patch(`/employees/${String(employee.id)}`, v); toast.success("Changes saved"); await onDone(); }} />;
}
