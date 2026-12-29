"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Pencil, Plus, UserCheck, UserX } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { CheckboxGroupField, FormLimits, showFormError, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { emailText, phoneText, requiredText } from "@/features/resources/schemas";
import { api, messageOf, type Page } from "@/lib/api";
import { humanize } from "@/lib/format";
import { useSession } from "@/lib/session";

interface UserRow extends GridRow { name: string; email: string; userType: string; status: "invited" | "active" | "inactive"; roles: string[] }
interface UserDetail { id: string; name: string; email: string; phone: string | null; userType: string; status: string; roles: { id: string; name: string }[]; permissions: string[] }
interface RoleRow extends GridRow { name: string; description: string | null; isActive: boolean }

export const userSchema = z.object({
  name: requiredText("the full name", 150).min(2, "Enter the full name"),
  email: emailText,
  phone: z.union([z.literal(""), phoneText]),
  roleIds: z.array(z.string()),
});
type UserForm = z.infer<typeof userSchema>;

function UserSheet({ id, onClose }: { id: string | "new"; onClose: () => void }) {
  const isNew = id === "new";
  const user = useQuery({ queryKey: ["user", id], queryFn: () => api.get<UserDetail>(`/users/${id}`), enabled: !isNew, staleTime: 0 });
  const roles = useQuery({ queryKey: ["roles", "options"], queryFn: () => api.page<RoleRow>("/roles?pageSize=100") });
  const error = user.error ?? roles.error;
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b"><SheetTitle>{isNew ? "Add user" : (user.data?.name ?? "User")}</SheetTitle><SheetDescription>{isNew ? "They will get an email to set a password." : (user.data?.email ?? "Loading details")}</SheetDescription></SheetHeader>
        {error ? <ErrorState error={error} onRetry={() => { void user.refetch(); void roles.refetch(); }} />
          : roles.data && (isNew || user.data) ? <UserEditor user={user.data} roles={roles.data} onClose={onClose} /> : <div className="p-4"><FormSkeleton rows={5} /></div>}
      </SheetContent>
    </Sheet>
  );
}
function UserEditor({ user, roles, onClose }: { user?: UserDetail; roles: Page<RoleRow>; onClose: () => void }) {
  const client = useQueryClient();
  const session = useSession();
  const editable = session.can("user.manage");
  const isSelf = user?.id === session.user.id;
  const editsRoles = !isSelf && (!user || user.userType === "staff");
  const current = user?.roles.map((r) => r.id) ?? [];
  const { control, handleSubmit, setError, formState } = useForm<UserForm>({
    mode: "onTouched",
    resolver: zodResolver(editsRoles ? userSchema.extend({ roleIds: z.array(z.string()).min(1, "Choose at least one role") }) : userSchema),
    defaultValues: { name: user?.name ?? "", email: user?.email ?? "", phone: user?.phone ?? "", roleIds: current },
  });
  const submit = handleSubmit(async ({ roleIds, ...values }) => {
    const details = { ...values, phone: values.phone || null };
    try {
      if (!user) {
        const res = await api.post<{ invitationSent: boolean }>("/users", { ...details, roleIds });
        if (res.invitationSent) toast.success("User added and invited");
        else toast.warning("User added, but the invitation email could not be sent. Use Resend invitation.");
      } else {
        await api.patch(`/users/${user.id}`, details);
        if (editsRoles && [...roleIds].sort().join() !== [...current].sort().join()) await api.put(`/users/${user.id}/roles`, { roleIds });
        toast.success("Changes saved");
      }
      await Promise.all([client.invalidateQueries({ queryKey: ["onboarding"] }), client.invalidateQueries({ queryKey: ["grid", "/users"] }), client.invalidateQueries({ queryKey: ["user", user?.id] })]);
      onClose();
    } catch (error) {
      showFormError(error, setError, ["name", "email", "phone", "roleIds"]);
    }
  });
  const options = roles.rows.filter((r) => r.isActive || current.includes(r.id)).filter((r) => !["Parent", "Student"].includes(r.name)).map((r) => ({ value: r.id, label: r.name, description: r.description }));
  return (
    <FormLimits schema={userSchema}><form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
      <fieldset disabled={!editable} className="flex-1 space-y-4 overflow-y-auto p-4">
        <TextField control={control} name="name" label="Full name" required />
        <TextField control={control} name="email" label="Email" type="email" required hint="Used to sign in" />
        <TextField control={control} name="phone" label="Phone" type="tel" />
        {editsRoles ? <CheckboxGroupField control={control} name="roleIds" label="Roles" required options={options} hint="Permissions from every role are combined." />
          : <p className="text-sm text-muted-foreground">{isSelf ? "Another administrator must change your roles." : "Access for parents and students comes from their profile."}</p>}
        {user && user.permissions.length > 0 && (
          <details className="rounded-md border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium">{user.permissions.length} permissions in effect</summary>
            <ul className="mt-2 columns-2 gap-4 text-xs text-secondary-foreground">{user.permissions.map((p) => <li key={p} className="break-words">{p}</li>)}</ul>
          </details>
        )}
      </fieldset>
      <SheetFooter className="flex-row justify-end border-t">
        <Button type="button" variant="outline" onClick={onClose}>{editable ? "Cancel" : "Close"}</Button>
        {editable && <LoadingButton type="submit" loading={formState.isSubmitting}>{user ? "Save changes" : "Add user"}</LoadingButton>}
      </SheetFooter>
    </form></FormLimits>
  );
}
export function UsersPage({ embedded }: { embedded?: boolean }) {
  const client = useQueryClient();
  const { can, user: me } = useSession();
  const [open, setOpen] = useState<string>();
  const [statusFor, setStatusFor] = useState<UserRow>();
  const refresh = () => client.invalidateQueries({ queryKey: ["grid", "/users"] });
  const config = useMemo<GridConfig<UserRow>>(() => ({
    module: "users", title: "Users", endpoint: "/users", defaultSort: "name:asc", searchPlaceholder: "Name, email or phone",
    onRowOpen: (row) => setOpen(row.id),
    columns: [
      { key: "name", header: "Name", type: "text", width: 200, pinned: "start" },
      { key: "email", header: "Email", type: "text", width: 240 },
      { key: "roles", header: "Roles", type: "text", width: 200, queryable: false, render: (r) => r.roles.join(", ") },
      { key: "status", header: "Status", type: "enum", width: 110, options: ["active", "invited", "inactive"].map((value) => ({ value, label: humanize(value) })), render: (r) => <StatusBadge status={r.status} /> },
      { key: "userType", header: "Type", type: "enum", width: 100, options: ["staff", "parent", "student"].map((value) => ({ value, label: humanize(value) })) },
      { key: "phone", header: "Phone", type: "text", width: 150 },
      { key: "lastLoginAt", header: "Last sign-in", type: "datetime", width: 180 },
      { key: "createdAt", header: "Created", type: "datetime", width: 180, hidden: true },
    ],
    rowActions: [
      { label: "Edit", icon: Pencil, permission: "user.manage", onSelect: (r) => setOpen(r.id) },
      { label: "Resend invitation", icon: Mail, permission: "user.manage", visible: (r) => r.status === "invited", onSelect: (r) => void api.post<{ invitationSent: boolean }>(`/users/${r.id}/invitation`)
        .then((x) => (x.invitationSent ? toast.success(`Invitation sent to ${r.email}`) : toast.error("The email could not be sent. Try again later.")), (e: unknown) => toast.error(messageOf(e))) },
      { label: "Deactivate", icon: UserX, permission: "user.manage", destructive: true, visible: (r) => r.status !== "inactive" && r.id !== me.id, onSelect: setStatusFor },
      { label: "Activate", icon: UserCheck, permission: "user.manage", visible: (r) => r.status === "inactive", onSelect: setStatusFor },
    ],
  }), [me.id]);
  const add = can("user.manage") && <Button size="sm" onClick={() => setOpen("new")}><Plus /> Add user</Button>;
  const deactivating = statusFor?.status !== "inactive";
  return (
    <>
      {embedded ? <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Users</h3>{add}</div> : <PageHeader title="Users" description="People who can sign in to your school" actions={add} />}
      <CommonDataGrid config={config} embedded={embedded} />
      {open && <UserSheet id={open} onClose={() => setOpen(undefined)} />}
      {statusFor && <ConfirmDialog open onOpenChange={(o) => !o && setStatusFor(undefined)} destructive={deactivating}
        title={`${deactivating ? "Deactivate" : "Activate"} ${statusFor.name}?`} confirmLabel={deactivating ? "Deactivate" : "Activate"}
        description={deactivating ? "They will be signed out everywhere and cannot sign in until you activate them again." : "They will be able to sign in with their existing password."}
        onConfirm={async () => { await api.put(`/users/${statusFor.id}/status`, { status: deactivating ? "inactive" : "active" }); toast.success(deactivating ? "User deactivated" : "User activated"); await refresh(); }} />}
    </>
  );
}
