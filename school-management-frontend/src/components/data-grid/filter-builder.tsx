"use client";
import { Filter, ListFilter, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { countConditions, emptyFilter, needsValue, operatorsFor, prune } from "./state";
import { isGroup, type Condition, type FilterGroup, type GridColumn, type GridRow } from "./types";

type Column = Pick<GridColumn<GridRow>, "key" | "header" | "type" | "options">;
const yesNo = [{ value: "true", label: "Yes" }, { value: "false", label: "No" }];
export const optionsOf = (c: Column) => (c.type === "boolean" ? yesNo : (c.options ?? []));

export function Picker({ value, options, onChange, label, className }: { value: string | null; options: { value: string; label: string }[]; onChange: (v: string) => void; label: string; className?: string }) {
  const placeholder = options.find((o) => o.value === "")?.label ?? "Choose";
  return (
    <Select items={options} value={value} onValueChange={(v) => v !== null && onChange(v)}>
      <SelectTrigger size="sm" aria-label={label} className={className}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
const fresh = (column: Column): Condition => ({ field: column.key, operator: operatorsFor(column.type)[0]!.value });

function ValueInput({ column, condition, onChange }: { column: Column; condition: Condition; onChange: (value: Condition["value"]) => void }) {
  const { value, operator } = condition;
  if (!needsValue(operator)) return <span className="flex-1" />;
  if (column.type === "boolean") return <Picker label="Value" className="flex-1" options={yesNo} value={value === undefined ? null : String(value)} onChange={(v) => onChange(v === "true")} />;
  if (column.type === "enum") {
    const chosen = Array.isArray(value) ? value : [];
    return (
      <div role="group" aria-label="Values" className="flex max-h-32 flex-1 flex-wrap gap-x-3 gap-y-1 overflow-y-auto rounded-md border px-2 py-1.5">
        {(column.options ?? []).map((o) => (
          <label key={o.value} className="flex items-center gap-1.5 text-xs">
            <Checkbox checked={chosen.includes(o.value)} onCheckedChange={(on) => onChange(on ? [...chosen, o.value] : chosen.filter((v) => v !== o.value))} />{o.label}
          </label>
        ))}
      </div>
    );
  }
  const type = column.type === "text" ? "text" : column.type === "date" || column.type === "datetime" ? "date" : "number";
  const bounds: { min?: string; max?: string; step?: string; maxLength?: number } = type === "date" ? { min: "1900-01-01", max: "2100-12-31" } : type === "number" ? { step: "any" } : { maxLength: 100 };
  if (operator === "between") {
    const pair = Array.isArray(value) ? value : ["", ""];
    return (
      <div className="flex flex-1 gap-1">
        {[0, 1].map((i) => <Input key={i} type={type} {...bounds} min={i && pair[0] ? String(pair[0]) : bounds.min} aria-label={i ? "To" : "From"} className="h-7 min-w-0" value={String(pair[i] ?? "")} onChange={(e) => onChange(i ? [pair[0] ?? "", e.target.value] : [e.target.value, pair[1] ?? ""])} />)}
      </div>
    );
  }
  return <Input type={type} {...bounds} aria-label="Value" className="h-7 min-w-0 flex-1" value={Array.isArray(value) || value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value)} />;
}

function GroupEditor({ group, columns, onChange, depth = 0 }: { group: FilterGroup; columns: Column[]; onChange: (g: FilterGroup) => void; depth?: number }) {
  const replace = (index: number, node: Condition | FilterGroup) => onChange({ ...group, conditions: group.conditions.map((c, i) => (i === index ? node : c)) });
  const remove = (index: number) => onChange({ ...group, conditions: group.conditions.filter((_, i) => i !== index) });
  const add = (node: Condition | FilterGroup) => onChange({ ...group, conditions: [...group.conditions, node] });
  return (
    <div className={depth ? "space-y-2 rounded-md border bg-muted/40 p-2" : "space-y-2"}>
      {group.conditions.length > 1 && (
        <div className="flex items-center gap-1.5 text-xs text-secondary-foreground">
          Match
          <Picker label="Match" value={group.op} options={[{ value: "and", label: "all" }, { value: "or", label: "any" }]} onChange={(op) => onChange({ ...group, op: op as "and" | "or" })} />
          of these
        </div>
      )}
      {group.conditions.map((node, index) => {
        if (isGroup(node)) return (
          <div key={index} className="flex items-start gap-1">
            <div className="min-w-0 flex-1"><GroupEditor group={node} columns={columns} depth={depth + 1} onChange={(g) => (g.conditions.length ? replace(index, g) : remove(index))} /></div>
            <Button variant="ghost" size="icon-sm" aria-label="Remove group" onClick={() => remove(index)}><Trash2 /></Button>
          </div>
        );
        const column = columns.find((c) => c.key === node.field) ?? columns[0]!;
        return (
          <div key={index} className="flex flex-wrap items-start gap-1 sm:flex-nowrap">
            <Picker label="Column" className="w-32 shrink-0" value={column.key} options={columns.map((c) => ({ value: c.key, label: c.header }))} onChange={(key) => replace(index, fresh(columns.find((c) => c.key === key)!))} />
            <Picker label="Condition" className="w-32 shrink-0" value={node.operator} options={operatorsFor(column.type)} onChange={(operator) => replace(index, { field: column.key, operator, value: (operator === "between") === (node.operator === "between") && needsValue(operator) ? node.value : undefined })} />
            <ValueInput column={column} condition={node} onChange={(value) => replace(index, { ...node, value })} />
            <Button variant="ghost" size="icon-sm" aria-label="Remove condition" onClick={() => remove(index)}><Trash2 /></Button>
          </div>
        );
      })}
      <div className="flex gap-1">
        <Button variant="ghost" size="sm" onClick={() => add(fresh(columns[0]!))}><Plus /> Add condition</Button>
        {depth < 2 && group.conditions.length > 0 && <Button variant="ghost" size="sm" onClick={() => add({ op: group.op === "and" ? "or" : "and", conditions: [fresh(columns[0]!)] })}><Plus /> Add group</Button>}
      </div>
    </div>
  );
}
export function FilterBuilder({ filter, columns, onChange }: { filter: FilterGroup; columns: Column[]; onChange: (g: FilterGroup) => void }) {
  const active = countConditions(prune(filter));
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}><ListFilter /> Filter{active > 0 && <span className="rounded bg-primary px-1 text-xs text-primary-foreground">{active}</span>}</PopoverTrigger>
      <PopoverContent align="start" className="w-[min(36rem,calc(100vw-1.5rem))]">
        <div className="flex items-center justify-between"><PopoverTitle className="text-sm font-medium">Filters</PopoverTitle>{filter.conditions.length > 0 && <Button variant="ghost" size="sm" onClick={() => onChange(emptyFilter)}>Clear all</Button>}</div>
        <GroupEditor group={filter} columns={columns} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}

/** Compact per-column condition popover opened from the funnel icon in each column filter cell. */
export function ColumnFilterPopover({
  column,
  filter,
  quickValue,
  onFilterChange,
  onQuickClear,
}: {
  column: Column;
  filter: FilterGroup;
  quickValue: string;
  onFilterChange: (g: FilterGroup) => void;
  onQuickClear: () => void;
}) {
  const existing = filter.conditions.find((n): n is Condition => !isGroup(n) && n.field === column.key);
  const current = existing ?? fresh(column);
  const active = Boolean(quickValue) || Boolean(existing && countConditions(prune({ op: "and", conditions: [existing] })));

  const setCondition = (next: Condition) => {
    const others = filter.conditions.filter((n) => isGroup(n) || n.field !== column.key);
    onFilterChange({ ...filter, conditions: [...others, next] });
  };
  const clearColumn = () => {
    if (quickValue) onQuickClear();
    const others = filter.conditions.filter((n) => isGroup(n) || n.field !== column.key);
    onFilterChange({ ...filter, conditions: others });
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Filter ${column.header}`}
            title={`Filter ${column.header}`}
            className={`inline-flex size-6 shrink-0 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-primary/10 text-primary hover:bg-primary/20" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
          />
        }
      >
        <Filter className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-2.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <PopoverTitle className="text-xs font-semibold">{column.header}</PopoverTitle>
          {active && <Button variant="ghost" size="xs" onClick={clearColumn}>Clear</Button>}
        </div>
        <div className="space-y-2">
          <Picker
            label={`${column.header} condition`}
            className="w-full"
            value={current.operator}
            options={operatorsFor(column.type)}
            onChange={(operator) =>
              setCondition({
                field: column.key,
                operator,
                value: (operator === "between") === (current.operator === "between") && needsValue(operator) ? current.value : undefined,
              })
            }
          />
          {needsValue(current.operator) && (
            <div className="flex items-center gap-1">
              <ValueInput column={column} condition={current} onChange={(value) => setCondition({ ...current, value })} />
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
