"use client";
import { GraduationCap, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { StatusBadge } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";
import { asOptions, genders } from "@/features/records/people-fields";
import { useSession } from "@/lib/session";

export function StudentsPage() {
  const router = useRouter();
  const { can, user } = useSession();
  const portal = user.userType === "parent" || user.userType === "student";
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "students", title: portal ? "Children" : "Students", endpoint: "/students", defaultSort: "classOrder:asc,sectionName:asc,fullName:asc", onRowOpen: (r) => router.push(`/app/students/${r.id}`),
    empty: { title: "No students to show", description: can("student.create") ? "Register a student or enrol an approved application." : can("student.view_all") ? undefined : "You see students once classes are assigned to you." },
    columns: [
      { key: "fullName", header: "Name", type: "text", width: 210, pinned: "start", mark: "person" }, { key: "admissionNumber", header: "Admission no.", type: "text", width: 130 }, { key: "className", header: "Class", type: "text", width: 120, mark: "thing" }, { key: "sectionName", header: "Section", type: "text", width: 95 }, { key: "rollNumber", header: "Roll no.", type: "text", width: 95 },
      { key: "status", header: "Status", type: "enum", width: 120, options: asOptions(["active", "graduated", "transferred", "withdrawn"]), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "phone", header: "Phone", type: "text", width: 150 },
      { key: "gender", header: "Gender", type: "enum", width: 100, options: genders, hidden: true }, { key: "dateOfBirth", header: "Date of birth", type: "date", width: 130, hidden: true }, { key: "sessionName", header: "Session", type: "text", width: 110, hidden: true }, { key: "email", header: "Email", type: "text", width: 210, hidden: true }, { key: "city", header: "City", type: "text", width: 130, hidden: true }, { key: "admittedOn", header: "Admitted", type: "date", width: 130, hidden: true },
    ],
  }), [router, can, portal]);
  return (
    <>
      <PageHeader title={"Students"} description={can("student.view_all") ? "Everyone enrolled at the school" : portal ? "Records linked to your account" : "Students in the classes you teach"} actions={<>
        {can("student.promote") && <Link href="/app/students/promotion" className={buttonVariants({ variant: "outline", size: "sm" })}><GraduationCap /> Promote</Link>}
        {can("student.create") && <Link href="/app/students/new" className={buttonVariants({ size: "sm" })}><UserPlus /> Register student</Link>}
      </>} />
      <CommonDataGrid config={config} />
    </>
  );
}
