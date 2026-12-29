"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bus, MapPin, Pencil, Plus, ReceiptIndianRupee, Trash2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton, PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChildTabs } from "@/features/records/child-tabs";
import { Ring, share } from "@/components/visual/figures";
import { Facts, Panel } from "@/features/records/panels";
import { asOptions, sessionField } from "@/features/records/people-fields";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { amountOrZero, choice, optionalAmountOrZero, optionalChoice, optionalDate, optionalText, optionalTime, phoneText, requiredDate, requiredInt, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatMoney, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";

const vehiclesResource: Resource<GridRow> = {
  key: "vehicles", title: "Vehicles", singular: "Vehicle", description: "School buses and vans", endpoint: "/transport/vehicles", manage: "transport.manage", defaultSort: "registrationNumber:asc", emptyHint: "Add your first school bus or van.",
  columns: [
    { key: "registrationNumber", header: "Registration no.", type: "text", width: 170, pinned: "start" },
    { key: "model", header: "Model", type: "text", width: 180 },
    { key: "capacity", header: "Seats", type: "number", width: 90 },
    { key: "status", header: "Status", type: "enum", width: 130, options: asOptions(["active", "maintenance", "inactive"]), render: (r) => <StatusBadge status={String(r.status)} /> },
    { key: "insuranceExpiresOn", header: "Insurance expiry", type: "date", width: 140 },
    { key: "fitnessExpiresOn", header: "Fitness expiry", type: "date", width: 140 },
  ],
  fields: [
    { name: "registrationNumber", label: "Registration number", required: true },
    { name: "model", label: "Model" },
    { name: "capacity", label: "Seat capacity", kind: "number", required: true },
    { name: "status", label: "Status", kind: "select", options: asOptions(["active", "maintenance", "inactive"]), required: true },
    { name: "insuranceExpiresOn", label: "Insurance expiry", kind: "date" },
    { name: "fitnessExpiresOn", label: "Fitness expiry", kind: "date" },
    { name: "notes", label: "Notes", wide: true },
  ],
  schema: formSchema(z.object({ registrationNumber: requiredText("a registration number", 40), model: optionalText(100), capacity: requiredInt(1, 200), status: choice("a status"), insuranceExpiresOn: optionalDate, fitnessExpiresOn: optionalDate, notes: optionalText(255) })),
  defaults: { status: "active", capacity: "30" },
};

const driversResource: Resource<GridRow> = {
  key: "drivers", title: "Drivers", singular: "Driver", description: "Drivers and license details", endpoint: "/transport/drivers", manage: "transport.manage", defaultSort: "name:asc", emptyHint: "Add drivers before assigning them to routes.",
  columns: [
    { key: "name", header: "Name", type: "text", width: 190, pinned: "start", mark: "person" },
    { key: "phone", header: "Phone", type: "text", width: 150 },
    { key: "licenseNumber", header: "License no.", type: "text", width: 150 },
    { key: "licenseExpiresOn", header: "License expiry", type: "date", width: 140 },
    { key: "status", header: "Status", type: "enum", width: 110, options: asOptions(["active", "inactive"]), render: (r) => <StatusBadge status={String(r.status)} /> },
  ],
  fields: [
    { name: "name", label: "Name", required: true },
    { name: "phone", label: "Phone", kind: "tel", required: true },
    { name: "licenseNumber", label: "License number", required: true },
    { name: "licenseExpiresOn", label: "License expiry", kind: "date" },
    { name: "address", label: "Address" },
    { name: "status", label: "Status", kind: "select", options: asOptions(["active", "inactive"]), required: true },
  ],
  schema: formSchema(z.object({ name: requiredText("a name", 120), phone: phoneText, licenseNumber: requiredText("a license number", 60), licenseExpiresOn: optionalDate, address: optionalText(255), status: choice("a status") })),
  defaults: { status: "active" },
};

const routesResource: Resource<GridRow> = {
  key: "transport-routes", title: "Routes", singular: "Route", description: "Bus routes, vehicles and drivers", endpoint: "/transport/routes", manage: "transport.manage", defaultSort: "name:asc", emptyHint: "Create a route and then add its stops.",
  columns: [
    { key: "name", header: "Route", type: "text", width: 190, pinned: "start", mark: "thing" },
    { key: "vehicleNumber", header: "Vehicle", type: "text", width: 150 },
    { key: "driverName", header: "Driver", type: "text", width: 170 },
    { key: "monthlyFee", header: "Monthly fee", type: "money", width: 130 },
    { key: "isActive", header: "Status", type: "boolean", width: 110, render: (r) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> },
  ],
  fields: [
    { name: "name", label: "Route name", required: true },
    { name: "vehicleId", label: "Vehicle", source: { endpoint: "/transport/vehicles", label: (r) => `${String(r.registrationNumber)} (${String(r.capacity)} seats)` } },
    { name: "driverId", label: "Driver", source: { endpoint: "/transport/drivers" } },
    { name: "monthlyFee", label: "Monthly fee", required: true },
    { name: "morningStart", label: "Morning start", kind: "time" },
    { name: "afternoonStart", label: "Afternoon start", kind: "time" },
    { name: "isActive", label: "Active", kind: "switch" },
  ],
  schema: formSchema(z.object({ name: requiredText("a name", 120), vehicleId: optionalChoice, driverId: optionalChoice, monthlyFee: amountOrZero, morningStart: optionalTime, afternoonStart: optionalTime, isActive: z.boolean() })),
  defaults: { monthlyFee: "0.00", isActive: true },
};

const stopsResource: Resource<GridRow> = {
  key: "transport-stops", title: "Stops", singular: "Stop", description: "Pickup and drop stops along each route", endpoint: "/transport/stops", manage: "transport.manage", defaultSort: "sortOrder:asc", emptyHint: "Add stops to a route.",
  columns: [
    { key: "name", header: "Stop", type: "text", width: 200, pinned: "start", mark: "thing" },
    { key: "routeName", header: "Route", type: "text", width: 170 },
    { key: "sortOrder", header: "Order", type: "number", width: 90 },
    { key: "monthlyFee", header: "Stop fee", type: "money", width: 120 },
  ],
  fields: [
    { name: "routeId", label: "Route", required: true, source: { endpoint: "/transport/routes" } },
    { name: "name", label: "Stop name", required: true },
    { name: "pickupTime", label: "Pickup time", kind: "time" },
    { name: "dropTime", label: "Drop time", kind: "time" },
    { name: "sortOrder", label: "Order on the route", kind: "number", required: true, hint: "Stops are shown from the lowest number" },
    { name: "monthlyFee", label: "Monthly fee at this stop", hint: "Leave empty to use the route fee" },
  ],
  schema: formSchema(z.object({ routeId: choice("a route"), name: requiredText("a stop name", 120), pickupTime: optionalTime, dropTime: optionalTime, sortOrder: requiredInt(0, 1000), monthlyFee: optionalAmountOrZero })),
  defaults: { sortOrder: "1" },
};

interface StudentTransportRecord { id: string; startsOn: string; status: string; session: { name: string }; stop: { name: string; pickupTime: string | null; dropTime: string | null; monthlyFee: string | null }; route: { name: string; monthlyFee: string; vehicle: { registrationNumber: string; model: string | null } | null; driver: { name: string; phone: string } | null } }

/** The two trips of a school day, drawn as a road. */
const TripLine = ({ pickup, drop, stop }: { pickup: string | null; drop: string | null; stop: string }) => (
  <ol className="mx-4 mt-4 grid gap-3 sm:grid-cols-2">{([["Pickup", pickup, stop, "School"], ["Drop", drop, "School", stop]] as const).filter(([, time]) => time).map(([label, time, from, to]) => (
    <li key={label} className="rounded-lg bg-area/8 px-4 py-3 text-sm">
      <span className="flex items-baseline justify-between"><span className="text-muted-foreground">{label}</span><span className="text-lg font-semibold tabular-nums">{time!.slice(0, 5)}</span></span>
      <span aria-hidden className="my-2 flex items-center gap-1.5"><span className="size-2.5 rounded-full border-2 border-area" /><span className="grow-x h-0.5 flex-1 bg-[repeating-linear-gradient(90deg,var(--area)_0_8px,transparent_8px_13px)]" /><Bus className="size-4 text-area" /></span>
      <span className="flex justify-between gap-4 text-xs text-muted-foreground"><span>{from}</span><span className="text-right">{to}</span></span>
    </li>
  ))}</ol>
);
export function StudentTransportCard({ studentId, title = "Transport" }: { studentId: string; title?: string }) {
  const { school } = useSession();
  const { data, error, refetch } = useQuery({ queryKey: ["transport-student", studentId], queryFn: () => api.get<StudentTransportRecord[]>(`/transport/students/${studentId}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={3} />;
  return (
    <Panel title={title}>
      {data.length === 0 ? <EmptyState title="Not enrolled in school transport" className="py-8" /> : (
        <div className="divide-y">
          {data.map((t) => (
            <div key={t.id}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
                <span className="flex items-center gap-3 text-sm font-semibold"><span aria-hidden className="flex size-10 items-center justify-center rounded-lg bg-area text-area-contrast"><Bus className="size-5" /></span> {t.route.name}, {t.stop.name}</span>
                <StatusBadge status={t.status} />
              </div>
              {(t.stop.pickupTime || t.stop.dropTime) && <TripLine pickup={t.stop.pickupTime} drop={t.stop.dropTime} stop={t.stop.name} />}
              <Facts items={[
                ["Session", t.session.name],
                ["Vehicle", t.route.vehicle ? `${t.route.vehicle.registrationNumber}${t.route.vehicle.model ? ` (${t.route.vehicle.model})` : ""}` : undefined],
                ["Driver", t.route.driver?.name],
                ["Driver's phone", t.route.driver && <a className="text-area hover:underline" href={`tel:${t.route.driver.phone}`}>{t.route.driver.phone}</a>],
                ["Monthly fee", formatMoney(t.stop.monthlyFee ?? t.route.monthlyFee, school?.currency, school?.locale)],
                ["From", formatDate(t.startsOn)],
              ]} />
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

const assignSchema = formSchema(z.object({ studentId: choice("a student"), sessionId: choice("a session"), routeId: choice("a route"), stopId: choice("a stop"), startsOn: requiredDate, endsOn: optionalDate }));
const riderLookup = { endpoint: "/transport/students", label: (r: Values) => String(r.fullName), detail: (r: Values) => String(r.admissionNumber) };
/** The stops of the route chosen in the same form */
const stopsOf = (v: Values) => (v.routeId ? { endpoint: `/transport/routes/${String(v.routeId)}/stops`, label: (r: Values) => [r.name, (r.pickupTime as string | null)?.slice(0, 5)].filter(Boolean).join(", ") } : undefined);
const activeRoutes = { endpoint: `/transport/routes?filter=${encodeURIComponent(JSON.stringify({ op: "and", conditions: [{ field: "isActive", operator: "equals", value: true }] }))}` };

const billSchema = formSchema(z.object({ month: choice("a month"), routeId: optionalChoice, dueOn: requiredDate }));
/** Two months back to three months ahead. */
const billMonths = () => { const [y, m] = localToday().split("-").map(Number) as [number, number]; return [-2, -1, 0, 1, 2, 3].map((n) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); return { value: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) }; }); };

/** Used by the transport and the fees screens. The accountant may bill without seeing routes, so the route choice needs its own permission. */
export function BillTransportModal({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const { can } = useSession();
  return (
    <FormModal title="Bill transport fees" description="Creates one invoice for each student on a bus in that month. Students already billed for it are skipped." schema={billSchema} defaults={{ month: localToday().slice(0, 7), dueOn: localToday() }} submitLabel="Create invoices" onClose={onClose}
      groups={[{ fields: [{ name: "month", label: "Month", kind: "select", options: billMonths(), required: true }, ...(can("transport.view") ? [{ name: "routeId", label: "Route", source: activeRoutes, hint: "Leave empty for every route" }] : []), { name: "dueOn", label: "Due", kind: "date", required: true, min: localToday }] }]}
      onSubmit={async (v) => { const { created, skipped } = await api.post<{ created: number; skipped: number }>("/fees/invoices/transport", v); if (created) toast.success(`${created} invoices created${skipped ? `, ${skipped} skipped` : ""}`); else toast.info("There was nothing to bill for this month"); await Promise.all([["grid"], ["student-fees"]].map((queryKey) => client.invalidateQueries({ queryKey }))); }}
    />
  );
}

export function TransportPage() {
  const client = useQueryClient();
  const { user, can } = useSession();
  const manage = can("transport.manage");
  const [open, setOpen] = useState<"assign" | "bill" | { edit: GridRow } | { remove: GridRow }>();
  const close = () => setOpen(undefined);
  const refresh = () => Promise.all([["grid"], ["transport-route"], ["transport-student"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "student-transport", title: "Transport assignments", endpoint: "/transport/assignments", defaultSort: "fullName:asc", empty: { title: "No students assigned to transport yet" },
    rowActions: manage ? [{ label: "Edit", icon: Pencil, onSelect: (row) => setOpen({ edit: row }) }, { label: "Remove", icon: Trash2, destructive: true, onSelect: (row) => setOpen({ remove: row }) }] : [],
    columns: [
      { key: "fullName", header: "Student", type: "text", width: 210, pinned: "start", mark: "person" },
      { key: "admissionNumber", header: "Admission no.", type: "text", width: 130 },
      { key: "routeName", header: "Route", type: "text", width: 170 },
      { key: "stopName", header: "Stop", type: "text", width: 170 },
      { key: "sessionName", header: "Session", type: "text", width: 110 },
      { key: "startsOn", header: "From", type: "date", width: 120 },
      { key: "status", header: "Status", type: "enum", width: 110, options: asOptions(["active", "ended"]), render: (r) => <StatusBadge status={String(r.status)} /> },
    ],
  }), [manage]);

  if (user.userType !== "staff") return <><PageHeader title="Transport" description="Route, stop, bus and driver details" /><ChildTabs>{(s) => <StudentTransportCard studentId={s.id} title={s.fullName} />}</ChildTabs></>;
  const editing = typeof open === "object" && "edit" in open ? open.edit : undefined;
  return (
    <>
      <PageHeader title="Transport" description="Students who use the school bus" actions={<>{can("fee.create") && <Button size="sm" variant="outline" onClick={() => setOpen("bill")}><ReceiptIndianRupee /> Bill transport fees</Button>}{manage && <Button size="sm" onClick={() => setOpen("assign")}><Plus /> Assign student</Button>}</>} />
      <CommonDataGrid config={config} />
      {(open === "assign" || editing) && (
        <FormModal title={editing ? "Edit transport" : "Assign student to transport"} description={editing ? String(editing.fullName) : "Seats on the bus are checked for you."} schema={assignSchema} record={editing} defaults={{ startsOn: localToday() }} submitLabel={editing ? "Save changes" : "Assign"} onClose={close}
          groups={[{ fields: [
            { name: "studentId", label: "Student", lookup: riderLookup, chosenFrom: "fullName", required: true, createOnly: true }, { ...sessionField, createOnly: true },
            { name: "routeId", label: "Route", required: true, source: activeRoutes }, { name: "stopId", label: "Stop", required: true, source: stopsOf, placeholder: "Choose a route first" },
            { name: "startsOn", label: "Start date", kind: "date", required: true }, { name: "endsOn", label: "End date", kind: "date", min: (v) => v.startsOn as string, hint: "Leave empty if it continues" },
          ] }]}
          onSubmit={async (v) => { await api.post("/transport/assignments", editing ? { ...v, studentId: editing.studentId, sessionId: editing.sessionId, status: "active" } : v); toast.success(editing ? "Changes saved" : "Student assigned"); await refresh(); }}
        />
      )}
      {open === "bill" && <BillTransportModal onClose={close} />}
      {typeof open === "object" && "remove" in open && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Remove ${String(open.remove.fullName)} from transport?`} description="They can be assigned again at any time." confirmLabel="Remove" onConfirm={async () => { await api.delete(`/transport/assignments/${open.remove.id}`); toast.success("Assignment removed"); await refresh(); }} />}
    </>
  );
}

export function TransportSetupPage() {
  const router = useRouter();
  const riders = useMemo(() => [{ label: "Stops and students", icon: Users, onSelect: (r: GridRow) => router.push(`/app/transport/routes/${r.id}`) }], [router]);
  return (
    <>
      <PageHeader title="Routes & stops" description="Routes, stops, vehicles and drivers" />
      <Tabs defaultValue="routes">
        <TabsList className="max-w-full justify-start overflow-x-auto"><TabsTrigger value="routes">Routes</TabsTrigger><TabsTrigger value="stops">Stops</TabsTrigger><TabsTrigger value="vehicles">Vehicles</TabsTrigger><TabsTrigger value="drivers">Drivers</TabsTrigger></TabsList>
        <TabsContent value="routes"><ResourcePage resource={routesResource} extraActions={riders} embedded /></TabsContent>
        <TabsContent value="stops"><ResourcePage resource={stopsResource} embedded /></TabsContent>
        <TabsContent value="vehicles"><ResourcePage resource={vehiclesResource} embedded /></TabsContent>
        <TabsContent value="drivers"><ResourcePage resource={driversResource} embedded /></TabsContent>
      </Tabs>
    </>
  );
}

interface RouteDetail {
  id: string; name: string; monthlyFee: string; morningStart: string | null; afternoonStart: string | null; isActive: boolean; occupied: number;
  vehicle: { registrationNumber: string; model: string | null; capacity: number } | null; driver: { name: string; phone: string } | null;
  stops: { id: string; name: string; pickupTime: string | null; dropTime: string | null; monthlyFee: string | null }[];
  riders: { id: string; student: { id: string; fullName: string; admissionNumber: string; phone: string | null }; stop: { id: string; name: string } }[];
}
/** One route with its stops in order and the students who get on at each. */
export function RouteDetailPage({ id }: { id: string }) {
  const { school } = useSession();
  const { data: r, error, refetch } = useQuery({ queryKey: ["transport-route", id], queryFn: () => api.get<RouteDetail>(`/transport/routes/${id}/detail`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!r) return <PageSkeleton />;
  const money = (v: string) => formatMoney(v, school?.currency, school?.locale);
  return (
    <>
      <PageHeader title={r.name} description={r.vehicle ? `${r.occupied} of ${r.vehicle.capacity} seats taken` : `${r.occupied} students, no vehicle chosen`} actions={<StatusBadge status={r.isActive ? "active" : "inactive"} />} />
      <div className="stagger grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
        <Panel title="Details" icon={Bus}>
          {r.vehicle && <div className="flex items-center gap-4 border-b px-4 py-4"><Ring size={72} stroke={8} value={share(r.occupied, r.vehicle.capacity)} tone={r.occupied >= r.vehicle.capacity ? "bad" : "area"}><span className="text-base font-semibold">{Math.round(share(r.occupied, r.vehicle.capacity))}%</span></Ring><p className="text-sm"><span className="block font-semibold">{Math.max(0, r.vehicle.capacity - r.occupied)} seats free</span><span className="text-xs text-muted-foreground">The bus holds {r.vehicle.capacity}</span></p></div>}
          <Facts items={[["Vehicle", r.vehicle && [r.vehicle.registrationNumber, r.vehicle.model].filter(Boolean).join(", ")], ["Driver", r.driver?.name], ["Driver's phone", r.driver && <a className="text-area hover:underline" href={`tel:${r.driver.phone}`}>{r.driver.phone}</a>], ["Monthly fee", money(r.monthlyFee)], ["Morning start", r.morningStart?.slice(0, 5)], ["Afternoon start", r.afternoonStart?.slice(0, 5)]]} />
        </Panel>
        <Panel title="Stops and students" icon={MapPin}>
          {r.stops.length === 0 ? <EmptyState title="No stops yet" description="Add them under Routes & stops." className="py-8" /> : (
            <ol className="px-4 py-4">{r.stops.map((stop, n) => {
              const here = r.riders.filter((x) => x.stop.id === stop.id);
              return (
                <li key={stop.id} className="relative flex gap-4 pb-5 last:pb-0">
                  {n < r.stops.length - 1 && <span aria-hidden className="absolute top-7 bottom-0 left-[13px] w-0.5 bg-area/30" />}
                  <span aria-hidden className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-area text-xs font-semibold text-area-contrast tabular-nums">{n + 1}</span>
                  <div className="min-w-0 flex-1 space-y-2 rounded-lg bg-muted/60 px-3.5 py-2.5">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><span className="font-semibold">{stop.name}</span><span className="text-xs text-muted-foreground tabular-nums">{[stop.pickupTime && `Pickup ${stop.pickupTime.slice(0, 5)}`, stop.dropTime && `Drop ${stop.dropTime.slice(0, 5)}`, stop.monthlyFee && money(stop.monthlyFee)].filter(Boolean).join(", ")}</span></p>
                    {here.length === 0 ? <p className="text-xs text-muted-foreground">No students</p> : <ul className="grid gap-x-6 text-sm sm:grid-cols-2">{here.map((x) => <li key={x.id} className="flex justify-between gap-3 py-0.5"><span className="truncate">{x.student.fullName} <span className="text-xs text-muted-foreground">{x.student.admissionNumber}</span></span>{x.student.phone && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{x.student.phone}</span>}</li>)}</ul>}
                  </div>
                </li>
              );
            })}</ol>
          )}
        </Panel>
      </div>
    </>
  );
}
