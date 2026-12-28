"use client";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Columns3, GripVertical, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Picker } from "./filter-builder";
import type { Density, GridState } from "./types";

type Update = (patch: Partial<GridState>) => void;
function Item({ id, label, state, update, lastVisible }: { id: string; label: string; state: GridState; update: Update; lastVisible: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const visible = state.columnVisibility[id] !== false;
  const pinned = state.columnPinning.start.includes(id);
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn("flex items-center gap-1.5 rounded-md bg-popover px-1 py-0.5", isDragging && "z-10 border shadow-sm")}>
      <button type="button" {...attributes} {...listeners} aria-label={`Move ${label}`} className="cursor-grab touch-none rounded p-1 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"><GripVertical className="size-3.5" /></button>
      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <Checkbox checked={visible} disabled={visible && lastVisible} onCheckedChange={(on) => update({ columnVisibility: { ...state.columnVisibility, [id]: on } })} /><span className="truncate">{label}</span>
      </label>
      <Button variant="ghost" size="icon-xs" aria-pressed={pinned} aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
        onClick={() => update({ columnPinning: { ...state.columnPinning, start: pinned ? state.columnPinning.start.filter((k) => k !== id) : [...state.columnPinning.start, id] } })}><Pin className={pinned ? "fill-primary text-primary" : "text-muted-foreground"} /></Button>
    </li>
  );
}
export function reorder(order: string[], event: Pick<DragEndEvent, "active" | "over">) {
  if (!event.over || event.active.id === event.over.id) return order;
  return arrayMove(order, order.indexOf(String(event.active.id)), order.indexOf(String(event.over.id)));
}
export function ColumnManager({ columns, state, update }: { columns: { key: string; header: string }[]; state: GridState; update: Update }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const labels = new Map(columns.map((c) => [c.key, c.header]));
  const order = state.columnOrder.filter((k) => labels.has(k));
  const visibleCount = order.filter((k) => state.columnVisibility[k] !== false).length;
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}><Columns3 /> Columns</PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <PopoverTitle className="text-sm font-medium">Columns</PopoverTitle>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => update({ columnOrder: reorder(state.columnOrder, e) })}>
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <ul className="max-h-72 overflow-y-auto">{order.map((k) => <Item key={k} id={k} label={labels.get(k)!} state={state} update={update} lastVisible={visibleCount === 1} />)}</ul>
          </SortableContext>
        </DndContext>
        <div className="flex items-center justify-between border-t pt-2 text-xs text-secondary-foreground">
          Row height
          <Picker label="Row height" value={state.density} onChange={(d) => update({ density: d as Density })} options={[{ value: "compact", label: "Compact" }, { value: "standard", label: "Standard" }, { value: "comfortable", label: "Comfortable" }]} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
