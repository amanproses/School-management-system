"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import { FormModal, formSchema, RecordForm, type FieldGroup, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { addressFields, addressShape, parentLookup, personFields, personShape, relations, sectionField, sessionField } from "@/features/records/people-fields";
import { choice, optionalChoice, optionalDate, optionalEmail, optionalPhone, optionalText, phoneText } from "@/features/resources/schemas";
import { api } from "@/lib/api";

const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((v) => ({ value: v, label: v }));
const profileShape = { ...personShape, ...addressShape, bloodGroup: optionalChoice, nationality: optionalText(60), email: optionalEmail, phone: optionalPhone, previousSchool: optionalText(200), medicalNotes: optionalText(2000) };
const profileGroups: FieldGroup[] = [
  { title: "Student", fields: [...personFields, { name: "bloodGroup", label: "Blood group", kind: "select", options: bloodGroups }, { name: "nationality", label: "Nationality" }] },
  { title: "Contact", fields: [{ name: "phone", label: "Phone", kind: "tel" }, { name: "email", label: "Email", kind: "email" }, ...addressFields] },
  { title: "Background", fields: [{ name: "previousSchool", label: "Previous school", wide: true }, { name: "medicalNotes", label: "Medical notes", kind: "multiline", hint: "Allergies, conditions or medicines the school should know about" }] },
];
const isNew = (v: Values) => v.guardianMode !== "existing";
const createSchema = formSchema(z.object({
  ...profileShape, sessionId: choice("a session"), sectionId: choice("a section"), rollNumber: optionalText(20), admissionNumber: optionalText(30), admittedOn: optionalDate, relation: choice("a relation"), guardianMode: z.string(), parentId: z.string(), guardianName: z.string().trim().max(150), guardianPhone: z.string().trim().max(20).meta({ input: "tel", maxLength: 20 }), guardianEmail: optionalEmail, occupation: optionalText(100),
}).superRefine((v, ctx) => {
  if (v.guardianMode === "existing") { if (!v.parentId) ctx.addIssue({ code: "custom", path: ["parentId"], message: "Choose a parent" }); return; }
  if (v.guardianName.length < 2) ctx.addIssue({ code: "custom", path: ["guardianName"], message: "Enter the full name" });
  if (!phoneText.safeParse(v.guardianPhone).success) ctx.addIssue({ code: "custom", path: ["guardianPhone"], message: "Enter a valid phone number" });
}));
const createGroups: FieldGroup[] = [
  { title: "Class", fields: [sessionField, sectionField, { name: "rollNumber", label: "Roll number" }, { name: "admissionNumber", label: "Admission number", hint: "Leave empty to create one" }, { name: "admittedOn", label: "Admission date", kind: "date", hint: "Today if empty" }] },
  ...profileGroups,
  { title: "Parent or guardian", fields: [
    { name: "guardianMode", label: "Parent record", kind: "select", required: true, options: [{ value: "new", label: "Add a new parent" }, { value: "existing", label: "Use an existing parent" }], hint: "Brothers and sisters should share one parent record" }, { name: "relation", label: "Relation", kind: "select", options: relations, required: true },
    { name: "parentId", label: "Parent", lookup: parentLookup, required: true, showIf: (v) => !isNew(v) }, { name: "guardianName", label: "Full name", required: true, showIf: isNew }, { name: "guardianPhone", label: "Phone number", kind: "tel", required: true, showIf: isNew }, { name: "guardianEmail", label: "Email address", kind: "email", showIf: isNew }, { name: "occupation", label: "Occupation", showIf: isNew },
  ] },
];
export function NewStudentPage() {
  const router = useRouter();
  const client = useQueryClient();
  const submit = async ({ guardianMode, relation, parentId, guardianName, guardianPhone, guardianEmail, occupation, admissionNumber, admittedOn, ...rest }: Values) => {
    const parent = { name: guardianName, phone: guardianPhone, email: guardianEmail, occupation, addressLine: rest.addressLine, city: rest.city, state: rest.state, postalCode: rest.postalCode };
    const created = await api.post<{ id: string; admissionNumber: string }>("/students", { ...rest, ...(admissionNumber ? { admissionNumber } : {}), ...(admittedOn ? { admittedOn } : {}), guardian: { relation, ...(guardianMode === "existing" ? { parentId } : { parent }) } });
    toast.success(`Student registered as ${created.admissionNumber}`);
    await client.invalidateQueries({ queryKey: ["grid"] });
    router.push(`/app/students/${created.id}`);
  };
  return (
    <>
      <PageHeader title="Register student" description="Use this for direct registration. Applications are enrolled from Admissions." />
      <RecordForm layout="page" groups={createGroups} schema={createSchema} defaults={{ guardianMode: "new" }} submitLabel="Register student" onSubmit={submit} onCancel={() => router.push("/app/students")} aliases={{ "guardian.relation": "relation", "guardian.parentId": "parentId", "guardian.parent.name": "guardianName", "guardian.parent.phone": "guardianPhone", "guardian.parent.email": "guardianEmail" }} />
    </>
  );
}
const editSchema = formSchema(z.object(profileShape));
export const EditStudentModal = ({ student, onClose, onDone }: { student: Values; onClose: () => void; onDone: () => Promise<unknown> }) => (
  <FormModal size="lg" title="Edit student" description={String(student.fullName)} groups={profileGroups} schema={editSchema} record={student} submitLabel="Save changes" onClose={onClose} onSubmit={async (v) => { await api.patch(`/students/${String(student.id)}`, v); toast.success("Changes saved"); await onDone(); }} />
);
