"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CircleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { LoadingButton, PageSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { ClassesPage, DepartmentsPage, DesignationsPage, FeeCategoriesPage, SectionsPage, SessionsPage, SubjectsPage } from "@/features/academics/pages";
import { FeeStructuresPage } from "@/features/fees/structures-page";
import { ProfileSection } from "@/features/school/profile-form";
import { UsersPage } from "@/features/users/users-page";
import { api, messageOf } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Status { currentStep: number; completedAt: string | null; steps: { step: number; key: string; required: boolean; ready: boolean; missing: string | null }[] }
const Card = ({ children }: { children: ReactNode }) => <div className="erp-card max-w-3xl rounded-xl p-5">{children}</div>;
const views: { title: string; hint: string; body: ReactNode }[] = [
  { title: "School information", hint: "Your address appears on receipts and report cards.", body: <Card><ProfileSection part="details" /></Card> },
  { title: "Logo", hint: "Optional. You can add it later.", body: <Card><ProfileSection part="logo" /></Card> },
  { title: "Academic session", hint: "Add this school year, then choose Make current from its menu.", body: <SessionsPage embedded /> },
  { title: "Classes and sections", hint: "Add each class, then at least one section for it.", body: <div className="space-y-6"><ClassesPage embedded /><SectionsPage embedded /></div> },
  { title: "Subjects", hint: "Add subjects, then assign them from the class menu.", body: <div className="space-y-6"><SubjectsPage embedded /><ClassesPage embedded /></div> },
  { title: "Departments and designations", hint: "Used when you register staff.", body: <div className="space-y-6"><DepartmentsPage embedded /><DesignationsPage embedded /></div> },
  { title: "Staff accounts", hint: "Invite the people who will help you run the school.", body: <UsersPage embedded /> },
  { title: "Fees", hint: "Add categories, then the fees for each class.", body: <div className="space-y-6"><FeeCategoriesPage embedded /><FeeStructuresPage embedded /></div> },
];
const REVIEW = views.length + 1;

export function SetupPage() {
  const client = useQueryClient();
  const router = useRouter();
  const { data, error, refetch } = useQuery({ queryKey: ["onboarding"], queryFn: () => api.get<Status>("/school/onboarding") });
  const go = useMutation({ mutationFn: (step: number) => api.put<Status>("/school/onboarding", { currentStep: step }), onSuccess: (s) => client.setQueryData(["onboarding"], s), onError: (e) => toast.error(messageOf(e)) });
  const finish = useMutation({
    mutationFn: () => api.post<Status>("/school/onboarding/finish"), onError: (e) => toast.error(messageOf(e)),
    onSuccess: async (s) => { client.setQueryData(["onboarding"], s); await client.invalidateQueries({ queryKey: ["session"] }); toast.success("Your school is ready"); router.push("/app"); },
  });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <PageSkeleton />;
  const current = data.currentStep;
  const done = data.steps.filter((s) => s.ready).length;
  const blocked = data.steps.filter((s) => s.required && !s.ready);
  const view = views[current - 1];
  const finished = Boolean(data.completedAt);
  if (finished) return <><PageHeader title="Setup finished" description="Change any of this from the menu whenever you need to." /><Button size="sm" onClick={() => router.push("/app")}>Go to the dashboard</Button></>;
  return (
    <>
      <PageHeader title="Set up your school" description="Your progress is saved, so you can stop and continue later." />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="Setup steps" className="erp-card self-start rounded-xl p-3 lg:sticky lg:top-20">
          <div className="mb-3 px-1 pt-1"><div role="progressbar" aria-label="Setup progress" aria-valuenow={done} aria-valuemin={0} aria-valuemax={views.length} className="h-2 overflow-hidden rounded-full bg-muted"><motion.div className="h-full rounded-full bg-area" initial={false} animate={{ width: `${(done / views.length) * 100}%` }} /></div><p className="mt-1.5 text-xs text-secondary-foreground">{done} of {views.length} steps have data</p></div>
          <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col">
            {[...views.map((v) => v.title), "Review and finish"].map((title, i) => {
              const step = data.steps[i];
              return (
                <li key={title} className="shrink-0"><button type="button" aria-current={current === i + 1 ? "step" : undefined} disabled={go.isPending} onClick={() => go.mutate(i + 1)} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-secondary-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", current === i + 1 && "bg-area/12 font-semibold text-foreground")}>
                  <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums", current === i + 1 && "border-area text-area", step?.ready && "border-success bg-success text-white")}>{step?.ready ? <Check aria-label="Has data" className="size-3" /> : i + 1}</span>{title}
                </button></li>
              );
            })}
          </ol>
        </nav>
        <div className="min-w-0">
          <AnimatePresence mode="wait" initial={false}>
            <motion.section key={current} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              <h2 className="font-heading text-xl font-semibold tracking-tight">{view?.title ?? "Review and finish"}</h2>
              <p className="mb-4 text-sm text-muted-foreground">{view?.hint ?? (blocked.length ? "A few required steps still need data." : "Everything required is in place.")}</p>
              {view?.body ?? (
                <ul className="sheet-rows erp-card max-w-3xl divide-y rounded-xl">
                  {data.steps.map((s) => <li key={s.key} className="flex items-center justify-between gap-3 px-4 py-3 text-sm"><span className="flex items-center gap-3">{s.ready ? <Check aria-hidden className="size-4 text-success" /> : <CircleAlert aria-hidden className={cn("size-4", s.required ? "text-destructive" : "text-muted-foreground")} />}<span>{views[s.step - 1]!.title}{!s.ready && <span className="block text-xs text-muted-foreground">{s.missing}{s.required ? "" : " (optional)"}</span>}</span></span>{!s.ready && <Button variant="ghost" size="sm" onClick={() => go.mutate(s.step)}>Open</Button>}</li>)}
                </ul>
              )}
            </motion.section>
          </AnimatePresence>
          <div className="mt-5 flex justify-between border-t pt-4">
            <Button variant="outline" size="sm" disabled={current === 1 || go.isPending} onClick={() => go.mutate(current - 1)}>Back</Button>
            {current < REVIEW ? <LoadingButton size="sm" loading={go.isPending} onClick={() => go.mutate(current + 1)}>Continue</LoadingButton> : <LoadingButton size="sm" loading={finish.isPending} disabled={blocked.length > 0} onClick={() => finish.mutate()}>Finish setup</LoadingButton>}
          </div>
        </div>
      </div>
    </>
  );
}
