"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormSkeleton, LoadingButton, Spinner } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { showFormError, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { emailText, optionalText, phoneText, requiredText } from "@/features/resources/schemas";
import { api, fileUrl, messageOf } from "@/lib/api";
import { useSession } from "@/lib/session";

const schema = z.object({ name: requiredText("the school name", 200), email: emailText, phone: phoneText, addressLine: requiredText("the address", 255), city: requiredText("the city"), state: requiredText("the state"), postalCode: optionalText(20), board: optionalText(60), website: z.union([z.literal("").transform(() => null), z.url({ protocol: /^https?$/, error: "Enter a full address such as https://school.example" })]) });
type Output = z.output<typeof schema>;
type Input = { [K in keyof Output]: string };
type School = { [K in keyof Output]: string | null } & { logoFileId: string | null };
const names = Object.keys(schema.shape) as (keyof Output)[];

const useProfile = () => useQuery({ queryKey: ["school-profile"], queryFn: () => api.get<School>("/school/profile"), staleTime: 0 });
function useRefresh() { const client = useQueryClient(); return () => Promise.all([["school-profile"], ["session"], ["onboarding"]].map((queryKey) => client.invalidateQueries({ queryKey }))); }

function DetailsForm({ school }: { school: School }) {
  const { can } = useSession();
  const refresh = useRefresh();
  const { control, handleSubmit, setError, formState } = useForm<Input, unknown, Output>({ resolver: zodResolver(schema) as unknown as Resolver<Input, unknown, Output>, defaultValues: Object.fromEntries(names.map((n) => [n, school[n] ?? ""])) as Input });
  const submit = handleSubmit(async (v) => { try { await api.patch("/school/profile", v); toast.success("School profile saved"); await refresh(); } catch (e) { showFormError(e, setError, names); } });
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <fieldset disabled={!can("school.update")} className="grid gap-4 sm:grid-cols-2">
        <TextField control={control} name="name" label="School name" required className="sm:col-span-2" /><TextField control={control} name="email" label="Email" type="email" required /><TextField control={control} name="phone" label="Phone" type="tel" required />
        <TextField control={control} name="addressLine" label="Address" required className="sm:col-span-2" /><TextField control={control} name="city" label="City" required /><TextField control={control} name="state" label="State" required /><TextField control={control} name="postalCode" label="PIN code" /><TextField control={control} name="board" label="Board" /><TextField control={control} name="website" label="Website" className="sm:col-span-2" placeholder="https://" />
        {can("school.update") && <div><LoadingButton type="submit" size="sm" loading={formState.isSubmitting}>Save profile</LoadingButton></div>}
      </fieldset>
    </form>
  );
}
function LogoEditor({ logoFileId }: { logoFileId: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const { can } = useSession();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>) => { setBusy(true); try { await work(); await refresh(); } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); } };
  const upload = (file: File) => run(async () => {
    const form = new FormData();
    form.append("file", file);
    const { id } = await api.post<{ id: string }>("/files?category=logo", form);
    await api.patch("/school/profile", { logoFileId: id });
    toast.success("Logo updated");
  });
  return (
    <div className="flex items-center gap-4">
      <div className="flex size-20 items-center justify-center rounded-lg border bg-muted">
        {/* Private file behind the session cookie, so the image optimizer cannot fetch it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logoFileId ? <img src={fileUrl(logoFileId)} alt="School logo" className="size-full rounded-lg object-contain" /> : <ImageUp aria-hidden className="size-6 text-muted-foreground" />}
      </div>
      <div className="space-y-2">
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
  return <><PageHeader title="School profile" description="Shown on receipts, report cards and to parents" /><div className="max-w-2xl space-y-4"><section className="rounded-lg border bg-card p-4"><h2 className="mb-3 text-sm font-semibold">Logo</h2><ProfileSection part="logo" /></section><section className="rounded-lg border bg-card p-4"><h2 className="mb-3 text-sm font-semibold">Details</h2><ProfileSection part="details" /></section></div></>;
}
