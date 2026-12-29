"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageUp, School as School2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormSkeleton, LoadingButton, Spinner } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { FormLimits, showFormError, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Panel } from "@/features/records/panels";
import { emailText, optionalPin, optionalText, phoneText, requiredText } from "@/features/resources/schemas";
import { api, fileUrl, messageOf, uploadFile } from "@/lib/api";
import { useSession } from "@/lib/session";

const schema = z.object({ name: requiredText("the school name", 200).min(3, "Enter the full school name"), email: emailText, phone: phoneText, addressLine: requiredText("the address", 255), city: requiredText("the city"), state: requiredText("the state"), postalCode: optionalPin, board: optionalText(60), website: z.union([z.literal("").transform(() => null), z.url({ protocol: /^https?$/, error: "Enter a full address such as https://school.example" }).max(255, "Use at most 255 characters").meta({ input: "url", maxLength: 255 })]) });
type Output = z.output<typeof schema>;
type Input = { [K in keyof Output]: string };
type School = { [K in keyof Output]: string | null } & { logoFileId: string | null };
const names = Object.keys(schema.shape) as (keyof Output)[];

const useProfile = () => useQuery({ queryKey: ["school-profile"], queryFn: () => api.get<School>("/school/profile"), staleTime: 0 });
function useRefresh() { const client = useQueryClient(); return () => Promise.all([["school-profile"], ["session"], ["onboarding"]].map((queryKey) => client.invalidateQueries({ queryKey }))); }

function DetailsForm({ school }: { school: School }) {
  const { can } = useSession();
  const refresh = useRefresh();
  const { control, handleSubmit, setError, formState } = useForm<Input, unknown, Output>({ mode: "onTouched", resolver: zodResolver(schema) as unknown as Resolver<Input, unknown, Output>, defaultValues: Object.fromEntries(names.map((n) => [n, school[n] ?? ""])) as Input });
  const submit = handleSubmit(async (v) => { try { await api.patch("/school/profile", v); toast.success("School profile saved"); await refresh(); } catch (e) { showFormError(e, setError, names); } });
  return (
    <FormLimits schema={schema}><form onSubmit={(e) => void submit(e)} noValidate>
      <fieldset disabled={!can("school.update")} className="grid gap-4 sm:grid-cols-2">
        <TextField control={control} name="name" label="School name" required className="sm:col-span-2" /><TextField control={control} name="email" label="Email" type="email" required /><TextField control={control} name="phone" label="Phone" type="tel" required />
        <TextField control={control} name="addressLine" label="Address" required className="sm:col-span-2" /><TextField control={control} name="city" label="City" required /><TextField control={control} name="state" label="State" required /><TextField control={control} name="postalCode" label="PIN code" /><TextField control={control} name="board" label="Board" /><TextField control={control} name="website" label="Website" className="sm:col-span-2" placeholder="https://" />
        {can("school.update") && <div><LoadingButton type="submit" size="sm" loading={formState.isSubmitting}>Save profile</LoadingButton></div>}
      </fieldset>
    </form></FormLimits>
  );
}
function LogoEditor({ logoFileId }: { logoFileId: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const { can } = useSession();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>) => { setBusy(true); try { await work(); await refresh(); } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); } };
  const upload = (file: File) => run(async () => {
    const { id } = await uploadFile("logo", file);
    await api.patch("/school/profile", { logoFileId: id });
    toast.success("Logo updated");
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="squared flex size-28 shrink-0 items-center justify-center rounded-xl border bg-muted">
        {/* Private file behind the session cookie, so the image optimizer cannot fetch it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logoFileId ? <img src={fileUrl(logoFileId)} alt="School logo" className="size-full rounded-lg object-contain" /> : <ImageUp aria-hidden className="size-6 text-muted-foreground" />}
      </div>
      <div className="min-w-44 flex-1 space-y-3">
        <p className="text-xs text-muted-foreground">PNG, JPG or WebP, up to 2 MB. A square image works best.</p>
        {can("school.update") && <div className="flex gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="School logo" tabIndex={-1} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Spinner /> : <ImageUp />} {logoFileId ? "Replace logo" : "Upload logo"}</Button>
          {logoFileId && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => api.patch("/school/profile", { logoFileId: null }))}><Trash2 /> Remove</Button>}
        </div>}
      </div>
    </div>
  );
}
export function ProfileSection({ part }: { part: "details" | "logo" }) {
  const { data, error, refetch } = useProfile();
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton />;
  return part === "logo" ? <LogoEditor logoFileId={data.logoFileId} /> : <DetailsForm school={data} />;
}
export function SchoolProfilePage() {
  return <><PageHeader title="School profile" description="Shown on receipts, report cards and to parents" /><div className="stagger grid items-start gap-4 lg:grid-cols-[1fr_20rem]"><Panel title="Details" icon={School2}><div className="p-5"><ProfileSection part="details" /></div></Panel><Panel title="Logo" icon={ImageUp}><div className="p-5"><ProfileSection part="logo" /></div></Panel></div></>;
}
