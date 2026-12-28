"use client";
import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Option } from "./fields";

/** A menu outside a form, for example to choose what a page shows. */
export function Pick({ label, value, options, onChange, hideLabel }: { label: string; value: string; options: Option[]; onChange: (v: string) => void; hideLabel?: boolean }) {
  const id = useId();
  return <div className="min-w-0 space-y-1.5">{!hideLabel && <Label htmlFor={id} className="text-xs font-medium text-secondary-foreground">{label}</Label>}<Select items={options} value={value || null} onValueChange={(v) => onChange(v ?? "")}><SelectTrigger id={id} aria-label={hideLabel ? label : undefined} className="w-full"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent></Select></div>;
}
