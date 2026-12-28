"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bus, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormSheet, formSchema } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChildTabs } from "@/features/records/child-tabs";
import { Facts, Panel } from "@/features/records/panels";
import { asOptions, sessionField } from "@/features/records/people-fields";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { amountText, choice, optionalChoice, optionalDate, optionalText, requiredDate, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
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
    { name: "capacity", label: "Seat capacity", required: true },
    { name: "status", label: "Status", kind: "select", options: asOptions(["active", "maintenance", "inactive"]), required: true },
    { name: "insuranceExpiresOn", label: "Insurance expiry", kind: "date" },
    { name: "fitnessExpiresOn", label: "Fitness expiry", kind: "date" },
    { name: "notes", label: "Notes" },
  ],
  schema: formSchema(z.object({ registrationNumber: requiredText("a registration number", 40), model: optionalText(100), capacity: z.string().trim().regex(/^[1-9]\d*$/, "Enter a positive number"), status: choice("a status"), insuranceExpiresOn: optionalDate, fitnessExpiresOn: optionalDate, notes: optionalText(255) })),
  defaults: { status: "active", capacity: "30" },
};

const driversResource: Resource<GridRow> = {
  key: "drivers", title: "Drivers", singular: "Driver", description: "Drivers and license details", endpoint: "/transport/drivers", manage: "transport.manage", defaultSort: "name:asc", emptyHint: "Add drivers before assigning them to routes.",
  columns: [
    { key: "name", header: "Name", type: "text", width: 190, pinned: "start" },
    { key: "phone", header: "Phone", type: "text", width: 150 },
    { key: "licenseNumber", header: "License no.", type: "text", width: 150 },
    { key: "licenseExpiresOn", header: "License expiry", type: "date", width: 140 },
    { key: "status", header: "Status", type: "enum", width: 110, options: asOptions(["active", "inactive"]), render: (r) => <StatusBadge status={String(r.status)} /> },
  ],
  fields: [
    { name: "name", label: "Name", required: true },
    { name: "phone", label: "Phone", required: true },
    { name: "licenseNumber", label: "License number", required: true },
    { name: "licenseExpiresOn", label: "License expiry", kind: "date" },
    { name: "address", label: "Address" },
    { name: "status", label: "Status", kind: "select", options: asOptions(["active", "inactive"]), required: true },
  ],
  schema: formSchema(z.object({ name: requiredText("a name", 120), phone: requiredText("a phone number", 30), licenseNumber: requiredText("a license number", 60), licenseExpiresOn: optionalDate, address: optionalText(255), status: choice("a status") })),
  defaults: { status: "active" },
};

const routesResource: Resource<GridRow> = {
  key: "transport-routes", title: "Routes", singular: "Route", description: "Bus routes, vehicles and drivers", endpoint: "/transport/routes", manage: "transport.manage", defaultSort: "name:asc", emptyHint: "Create a route and then add its stops.",
  columns: [
    { key: "name", header: "Route", type: "text", width: 190, pinned: "start" },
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
    { name: "morningStart", label: "Morning start (HH:MM)" },
    { name: "afternoonStart", label: "Afternoon start (HH:MM)" },
    { name: "isActive", label: "Active", kind: "switch" },
  ],
  schema: formSchema(z.object({ name: requiredText("a name", 120), vehicleId: optionalChoice, driverId: optionalChoice, monthlyFee: amountText, morningStart: optionalText(8), afternoonStart: optionalText(8), isActive: z.boolean() })),
  defaults: { monthlyFee: "0.00", isActive: true },
};

const stopsResource: Resource<GridRow> = {
  key: "transport-stops", title: "Stops", singular: "Stop", description: "Pickup and drop stops along each route", endpoint: "/transport/stops", manage: "transport.manage", defaultSort: "sortOrder:asc", emptyHint: "Add stops to a route.",
  columns: [
    { key: "name", header: "Stop", type: "text", width: 200, pinned: "start" },
    { key: "routeName", header: "Route", type: "text", width: 170 },
    { key: "sortOrder", header: "Order", type: "number", width: 90 },
    { key: "monthlyFee", header: "Stop fee", type: "money", width: 120 },
  ],
  fields: [
    { name: "routeId", label: "Route", required: true, source: { endpoint: "/transport/routes" } },
    { name: "name", label: "Stop name", required: true },
    { name: "pickupTime", label: "Pickup time (HH:MM)" },
    { name: "dropTime", label: "Drop time (HH:MM)" },
    { name: "sortOrder", label: "Order" },
    { name: "monthlyFee", label: "Override monthly fee" },
  ],
  schema: formSchema(z.object({ routeId: choice("a route"), name: requiredText("a stop name", 120), pickupTime: optionalText(8), dropTime: optionalText(8), sortOrder: z.string().trim().regex(/^\d+$/, "Enter a number").optional(), monthlyFee: z.string().trim().refine((v) => !v || amountText.safeParse(v).success, "Enter a valid amount").optional() })),
  defaults: { sortOrder: "1" },
};

interface StudentTransportRecord { id: string; startsOn: string; status: string; session: { name: string }; stop: { name: string; pickupTime: string | null; dropTime: string | null; monthlyFee: string | null }; route: { name: string; monthlyFee: string; vehicle: { registrationNumber: string; model: string | null } | null; driver: { name: string; phone: string } | null } }

export function StudentTransportCard({ studentId, title = "Transport" }: { studentId: string; title?: string }) {
  const { data, error, refetch } = useQuery({ queryKey: ["transport-student", studentId], queryFn: () => api.get<StudentTransportRecord[]>(`/transport/students/${studentId}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={3} />;
  return (
    <Panel title={title}>
      {data.length === 0 ? <EmptyState title="Not enrolled in school transport" className="py-8" /> : (
        <div className="divide-y">
          {data.map((t) => (
            <div key={t.id} className="space-y-2 py-2">
              <div className="flex items-center justify-between px-4">
                <span className="flex items-center gap-2 text-sm font-medium"><Bus className="size-4 text-primary" /> {t.route.name} — {t.stop.name}</span>
                <StatusBadge status={t.status} />
              </div>
              <Facts items={[
                ["Session", t.session.name],
                ["Pickup", t.stop.pickupTime?.slice(0, 5)],
                ["Drop", t.stop.dropTime?.slice(0, 5)],
                ["Vehicle", t.route.vehicle ? `${t.route.vehicle.registrationNumber}${t.route.vehicle.model ? ` (${t.route.vehicle.model})` : ""}` : undefined],
                ["Driver", t.route.driver ? `${t.route.driver.name}, ${t.route.driver.phone}` : undefined],
                ["Monthly fee", formatMoney(t.stop.monthlyFee ?? t.route.monthlyFee)],
                ["From", formatDate(t.startsOn)],
              ]} />
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

const assignSchema = formSchema(z.object({
  studentId: choice("a student"),
  sessionId: choice("a session"),
  routeId: choice("a route"),
  stopId: choice("a stop"),
  startsOn: requiredDate,
}));

export function TransportPage() {
  const client = useQueryClient();
  const { user, can } = useSession();
  const [assigning, setAssigning] = useState(false);
  const [removing, setRemoving] = useState<GridRow>();
  const students = useQuery({
    queryKey: ["transport-students"],
    enabled: assigning,
    queryFn: () => api.get<{ id: string; fullName: string; admissionNumber: string }[]>("/transport/students"),
  });
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "student-transport", title: "Transport assignments", endpoint: "/transport/assignments", defaultSort: "fullName:asc",
    empty: { title: "No students assigned to transport yet" },
    rowActions: can("transport.manage") ? [{ label: "Remove", icon: Trash2, destructive: true, onSelect: setRemoving }] : [],
    columns: [
      { key: "fullName", header: "Student", type: "text", width: 200, pinned: "start" },
      { key: "routeName", header: "Route", type: "text", width: 170 },
      { key: "stopName", header: "Stop", type: "text", width: 170 },
      { key: "sessionName", header: "Session", type: "text", width: 110 },
      { key: "startsOn", header: "From", type: "date", width: 120 },
      { key: "status", header: "Status", type: "enum", width: 110, options: asOptions(["active", "ended"]), render: (r) => <StatusBadge status={String(r.status)} /> },
    ],
  }), [can]);

  if (user.userType !== "staff") {
    return <><PageHeader title="Transport" description="Route, stop, bus and driver details" /><ChildTabs>{(s) => <StudentTransportCard studentId={s.id} title={s.fullName} />}</ChildTabs></>;
  }
  return (
    <>
      <PageHeader title="Transport" description="Student bus assignments" actions={can("transport.manage") && <Button size="sm" onClick={() => setAssigning(true)}><Plus /> Assign student</Button>} />
      <CommonDataGrid config={config} />
      {assigning && (
        <FormSheet title="Assign student to transport" description="Seat capacity is checked automatically." schema={assignSchema} defaults={{ startsOn: new Date().toISOString().slice(0, 10) }} submitLabel="Assign" onClose={() => setAssigning(false)}
          groups={[{ fields: [
            { name: "studentId", label: "Student", kind: "select", required: true, options: (students.data ?? []).map((s) => ({ value: s.id, label: `${s.fullName} (${s.admissionNumber})` })) },
            sessionField,
            { name: "routeId", label: "Route", required: true, source: { endpoint: "/transport/routes" } },
            { name: "stopId", label: "Stop", required: true, source: { endpoint: "/transport/stops", label: (r) => `${String(r.routeName)} — ${String(r.name)}` } },
            { name: "startsOn", label: "Start date", kind: "date", required: true },
          ] }]}
          onSubmit={async (v) => { await api.post("/transport/assignments", v); toast.success("Student assigned"); await client.invalidateQueries({ queryKey: ["grid", "/transport/assignments"] }); }}
        />
      )}
      {removing && (
        <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(undefined)} destructive title={`Remove ${String(removing.fullName)} from transport?`} description="They can be assigned again at any time." confirmLabel="Remove"
          onConfirm={async () => { await api.delete(`/transport/assignments/${removing.id}`); toast.success("Assignment removed"); await client.invalidateQueries({ queryKey: ["grid", "/transport/assignments"] }); }}
        />
      )}
    </>
  );
}

export function TransportSetupPage() {
  return (
    <>
      <PageHeader title="Routes & stops" description="Manage routes, stops, vehicles and drivers" />
      <Tabs defaultValue="routes">
        <TabsList><TabsTrigger value="routes">Routes</TabsTrigger><TabsTrigger value="stops">Stops</TabsTrigger><TabsTrigger value="vehicles">Vehicles</TabsTrigger><TabsTrigger value="drivers">Drivers</TabsTrigger></TabsList>
        <TabsContent value="routes"><ResourcePage resource={routesResource} embedded /></TabsContent>
        <TabsContent value="stops"><ResourcePage resource={stopsResource} embedded /></TabsContent>
        <TabsContent value="vehicles"><ResourcePage resource={vehiclesResource} embedded /></TabsContent>
        <TabsContent value="drivers"><ResourcePage resource={driversResource} embedded /></TabsContent>
      </Tabs>
    </>
  );
}
