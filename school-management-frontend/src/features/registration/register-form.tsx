"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { z } from "zod";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { FormLimits, showFormError, TextField } from "@/components/forms/fields";
import { emailText, optionalInt, optionalPin, optionalText, phoneText, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";

export const registerSchema = z.object({
  schoolName: requiredText("the school name", 200).min(3, "Enter the full school name"), schoolEmail: emailText, schoolPhone: phoneText, addressLine: optionalText(), city: optionalText(100), state: optionalText(100), postalCode: optionalPin, board: optionalText(60), expectedStudents: optionalInt(1, 100000),
  adminName: requiredText("the administrator's name", 150).min(2, "Enter the full name"), adminEmail: emailText, adminPhone: phoneText,
});
type Output = z.output<typeof registerSchema>;
type Input = { [K in keyof Output]: string };
const names = Object.keys(registerSchema.shape) as (keyof Output)[];
interface Info { registrationsOpen: boolean; supportEmail: string; supportPhone: string }

export function RegisterForm() {
  const info = useQuery({ queryKey: ["registration-info"], queryFn: () => api.get<Info>("/registrations/info") });
  const [sentTo, setSentTo] = useState<string>();
  const { control, handleSubmit, setError, formState } = useForm<Input, unknown, Output>({ mode: "onTouched", resolver: zodResolver(registerSchema) as unknown as Resolver<Input, unknown, Output>, defaultValues: Object.fromEntries(names.map((n) => [n, ""])) as Input });
  const signIn = <Link href="/login" className="text-sm font-medium text-primary underline-offset-4 hover:underline">Go to sign in</Link>;
  if (info.error) return <ErrorState error={info.error} onRetry={() => void info.refetch()} />;
  if (!info.data) return <FormSkeleton rows={6} />;
  if (sentTo) return <div className="space-y-2"><h1 className="text-base font-semibold">Application received</h1><p className="text-sm text-muted-foreground">We will review it and write to {sentTo}. If it is approved, that email will contain a link to activate the administrator account.</p>{signIn}</div>;
  if (!info.data.registrationsOpen) return <div className="space-y-2"><h1 className="text-base font-semibold">Registrations are closed</h1><p className="text-sm text-muted-foreground">We are not taking new schools at the moment.{info.data.supportEmail && ` For questions, write to ${info.data.supportEmail}.`}</p>{signIn}</div>;
  const submit = handleSubmit(async (values) => {
    try {
      await api.post("/registrations", values);
      setSentTo(values.adminEmail);
    } catch (error) {
      showFormError(error, setError, names);
    }
  });
  return (
    <FormLimits schema={registerSchema}><form onSubmit={(e) => void submit(e)} noValidate className="space-y-6">
      <div><h1 className="text-lg font-semibold tracking-tight">Register your school</h1><p className="text-sm text-muted-foreground">We review every application before creating an account.</p></div>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold">School</legend>
        <TextField control={control} name="schoolName" label="School name" required className="sm:col-span-2" autoComplete="organization" />
        <TextField control={control} name="schoolEmail" label="School email" type="email" required /><TextField control={control} name="schoolPhone" label="School phone" type="tel" required />
        <TextField control={control} name="addressLine" label="Address" className="sm:col-span-2" autoComplete="street-address" />
        <TextField control={control} name="city" label="City" /><TextField control={control} name="state" label="State" /><TextField control={control} name="postalCode" label="PIN code" />
        <TextField control={control} name="board" label="Board" placeholder="CBSE, ICSE or state board" /><TextField control={control} name="expectedStudents" label="Number of students" />
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold">Administrator</legend>
        <TextField control={control} name="adminName" label="Full name" required className="sm:col-span-2" autoComplete="name" />
        <TextField control={control} name="adminEmail" label="Email" type="email" required hint="Used to sign in once approved" /><TextField control={control} name="adminPhone" label="Phone" type="tel" required />
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-3">{signIn}<LoadingButton type="submit" loading={formState.isSubmitting}>Submit application</LoadingButton></div>
    </form></FormLimits>
  );
}
