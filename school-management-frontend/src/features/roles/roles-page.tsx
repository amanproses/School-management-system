"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Controller, useForm, type Control } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import {
  FormLimits,
  showFormError,
  TextField,
} from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { humanize } from "@/lib/format";
import { useSession } from "@/lib/session";

interface RoleRow extends GridRow {
  name: string;
  code: string;
  isSystem: boolean;
  isActive: boolean;
  userCount: number;
  permissionCount: number;
}
interface RoleDetail {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
}
interface PermissionItem {
  code: string;
  module: string;
  description: string;
}
const schema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(100),
  description: z.string().max(255),
  permissions: z.array(z.string()),
});
type RoleForm = z.infer<typeof schema>;
const ADMIN = "school_admin";

function PermissionMatrix({
  control,
  catalogue,
  locked,
}: {
  control: Control<RoleForm>;
  catalogue: PermissionItem[];
  locked: boolean;
}) {
  const { can } = useSession();
  const modules = useMemo(
    () =>
      Object.entries(Object.groupBy(catalogue, (p) => p.module)) as [
        string,
        PermissionItem[],
      ][],
    [catalogue],
  );
  return (
    <Controller
      control={control}
      name="permissions"
      render={({ field }) => {
        const held = new Set(field.value);
        const set = (codes: string[], on: boolean) =>
          field.onChange(
            on
              ? [...new Set([...field.value, ...codes])]
              : field.value.filter((c) => !codes.includes(c)),
          );
        return (
          <div className="space-y-2">
            <p className="text-xs font-medium text-secondary-foreground">
              Permissions ({field.value.length} selected)
            </p>
            {modules.map(([module, items]) => {
              const grantable = items
                .filter((p) => can(p.code))
                .map((p) => p.code);
              const count = items.filter((p) => held.has(p.code)).length;
              return (
                <fieldset key={module} className="rounded-md border">
                  <legend className="sr-only">{humanize(module)}</legend>
                  <label className="flex items-center gap-2.5 border-b bg-muted/60 px-3 py-1.5 text-sm font-medium">
                    <Checkbox
                      disabled={locked || !grantable.length}
                      checked={count === items.length}
                      indeterminate={count > 0 && count < items.length}
                      onCheckedChange={(on) => set(grantable, on)}
                    />
                    {humanize(module)}
                  </label>
                  <div className="grid gap-x-3 px-3 py-1.5 sm:grid-cols-2">
                    {items.map((p) => (
                      <label
                        key={p.code}
                        title={p.code}
                        className="flex items-start gap-2.5 py-1 text-sm has-disabled:text-muted-foreground"
                      >
                        <Checkbox
                          className="mt-0.5"
                          disabled={locked || !can(p.code)}
                          checked={held.has(p.code)}
                          onCheckedChange={(on) => set([p.code], on)}
                        />
                        {p.description}
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
        );
      }}
    />
  );
}
function RoleSheet({
  id,
  onClose,
}: {
  id: string | "new";
  onClose: () => void;
}) {
  const isNew = id === "new";
  const role = useQuery({
    queryKey: ["role", id],
    queryFn: () => api.get<RoleDetail>(`/roles/${id}`),
    enabled: !isNew,
    staleTime: 0,
  });
  const catalogue = useQuery({
    queryKey: ["permissions"],
    queryFn: () => api.get<PermissionItem[]>("/roles/permissions"),
    staleTime: Infinity,
  });
  const error = role.error ?? catalogue.error;
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="border-b">
          <SheetTitle>
            {isNew ? "Add role" : (role.data?.name ?? "Role")}
          </SheetTitle>
          <SheetDescription>
            {role.data?.code === ADMIN
              ? "School Admin always has full access and cannot be changed."
              : "Changes apply to everyone with this role straight away."}
          </SheetDescription>
        </SheetHeader>
        {error ? (
          <ErrorState
            error={error}
            onRetry={() => {
              void role.refetch();
              void catalogue.refetch();
            }}
          />
        ) : catalogue.data && (isNew || role.data) ? (
          <RoleEditor
            role={role.data}
            catalogue={catalogue.data}
            onClose={onClose}
          />
        ) : (
          <div className="p-4">
            <FormSkeleton rows={6} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
function RoleEditor({
  role,
  catalogue,
  onClose,
}: {
  role?: RoleDetail;
  catalogue: PermissionItem[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const { can } = useSession();
  const locked = !can("role.manage") || role?.code === ADMIN;
  const { control, handleSubmit, setError, formState } = useForm<RoleForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: role?.name ?? "",
      description: role?.description ?? "",
      permissions: role?.permissions ?? [],
    },
  });
  const submit = handleSubmit(async (values) => {
    try {
      const body = { ...values, description: values.description || null };
      await (role
        ? api.patch(`/roles/${role.id}`, body)
        : api.post("/roles", body));
      toast.success(role ? "Role updated" : "Role added");
      // The editor may hold this role, so their own menu can change too.
      await Promise.all(
        [["grid", "/roles"], ["roles"], ["role", role?.id], ["session"]].map(
          (queryKey) => client.invalidateQueries({ queryKey }),
        ),
      );
      onClose();
    } catch (error) {
      showFormError(error, setError, ["name", "description"]);
    }
  });
  return (
    <FormLimits schema={schema}>
      <form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <TextField
            control={control}
            name="name"
            label="Name"
            required
            disabled={locked || role?.isSystem}
            hint={role?.isSystem ? "Built-in roles keep their name" : undefined}
          />
          <TextField
            control={control}
            name="description"
            label="Description"
            disabled={locked}
          />
          <PermissionMatrix
            control={control}
            catalogue={catalogue}
            locked={locked}
          />
        </div>
        <SheetFooter className="flex-row justify-end border-t">
          <Button type="button" variant="outline" onClick={onClose}>
            {locked ? "Close" : "Cancel"}
          </Button>
          {!locked && (
            <LoadingButton type="submit" loading={formState.isSubmitting}>
              {role ? "Save changes" : "Add role"}
            </LoadingButton>
          )}
        </SheetFooter>
      </form>
    </FormLimits>
  );
}
export function RolesPage() {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<string>();
  const [pending, setPending] = useState<{
    row: RoleRow;
    kind: "status" | "delete";
  }>();
  const config = useMemo<GridConfig<RoleRow>>(
    () => ({
      module: "roles",
      title: "Roles",
      endpoint: "/roles",
      defaultSort: "name:asc",
      searchPlaceholder: "Role or description",
      onRowOpen: (r) => setOpen(r.id),
      columns: [
        {
          key: "name",
          header: "Role",
          type: "text",
          width: 220,
          pinned: "start",
        },
        { key: "description", header: "Description", type: "text", width: 300 },
        {
          key: "permissionCount",
          header: "Permissions",
          type: "number",
          width: 120,
          queryable: false,
        },
        {
          key: "userCount",
          header: "Users",
          type: "number",
          width: 90,
          queryable: false,
        },
        { key: "isSystem", header: "Built in", type: "boolean", width: 100 },
        {
          key: "isActive",
          header: "Status",
          type: "boolean",
          width: 110,
          render: (r) => (
            <StatusBadge status={r.isActive ? "active" : "inactive"} />
          ),
        },
      ],
      rowActions: [
        {
          label: "Edit",
          icon: Pencil,
          permission: "role.manage",
          visible: (r) => r.code !== ADMIN,
          onSelect: (r) => setOpen(r.id),
        },
        {
          label: "Activate or deactivate",
          icon: Power,
          permission: "role.manage",
          visible: (r) => r.code !== ADMIN,
          onSelect: (row) => setPending({ row, kind: "status" }),
        },
        {
          label: "Delete",
          icon: Trash2,
          permission: "role.manage",
          destructive: true,
          visible: (r) => !r.isSystem,
          onSelect: (row) => setPending({ row, kind: "delete" }),
        },
      ],
    }),
    [],
  );
  const verb =
    pending?.kind === "delete"
      ? "Delete"
      : pending?.row.isActive
        ? "Deactivate"
        : "Activate";
  return (
    <>
      <PageHeader
        title="Roles"
        description="What each group of people can see and do"
        actions={
          can("role.manage") && (
            <Button size="sm" onClick={() => setOpen("new")}>
              <Plus /> Add role
            </Button>
          )
        }
      />
      <CommonDataGrid config={config} />
      {open && <RoleSheet id={open} onClose={() => setOpen(undefined)} />}
      {pending && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setPending(undefined)}
          destructive={verb !== "Activate"}
          title={`${verb} ${pending.row.name}?`}
          confirmLabel={verb}
          description={
            verb === "Delete"
              ? "This cannot be undone. A role that is still assigned to users cannot be deleted."
              : verb === "Deactivate"
                ? `${pending.row.userCount} user(s) will lose the permissions this role gives them.`
                : "Users with this role will get its permissions back."
          }
          onConfirm={async () => {
            await (pending.kind === "delete"
              ? api.delete(`/roles/${pending.row.id}`)
              : api.put(`/roles/${pending.row.id}/status`, {
                  isActive: !pending.row.isActive,
                }));
            await Promise.all([
              client.invalidateQueries({ queryKey: ["grid", "/roles"] }),
              client.invalidateQueries({ queryKey: ["roles"] }),
            ]);
          }}
        />
      )}
    </>
  );
}
