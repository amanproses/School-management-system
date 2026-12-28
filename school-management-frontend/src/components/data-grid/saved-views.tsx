"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bookmark, RotateCcw, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { LoadingButton } from "@/components/feedback/loaders";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { api, messageOf } from "@/lib/api";
import { viewStateOf } from "./state";
import type { GridState, SavedView } from "./types";

export function SavedViews({ module, views, state, onApply, onReset }: { module: string; views: SavedView[]; state: GridState; onApply: (v: SavedView) => void; onReset: () => void }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [asDefault, setAsDefault] = useState(false);
  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => client.invalidateQueries({ queryKey: ["grid-views", module] }),
    onError: (e) => toast.error(messageOf(e)),
  });
  const save = () => {
    const trimmed = name.trim();
    const existing = views.find((v) => v.name.toLowerCase() === trimmed.toLowerCase());
    const body = { isDefault: asDefault || Boolean(existing?.isDefault), state: viewStateOf(state) };
    change.mutate(() => (existing ? api.patch(`/grid-views/${existing.id}`, body) : api.post("/grid-views", { ...body, module, name: trimmed })), {
      onSuccess: () => { setName(""); setAsDefault(false); toast.success(existing ? `Updated "${existing.name}"` : `Saved "${trimmed}"`); },
    });
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}><Bookmark /> Views</PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <PopoverTitle className="text-sm font-medium">Your views</PopoverTitle>
        {views.length === 0 ? <p className="text-xs text-muted-foreground">Save the current columns, filters and sorting to reuse them later. Only you can see your views.</p> : (
          <ul className="-mx-1">
            {views.map((v) => (
              <li key={v.id} className="flex items-center">
                <Button variant="ghost" size="sm" className="min-w-0 flex-1 justify-start" onClick={() => { onApply(v); setOpen(false); }}><span className="truncate">{v.name}</span></Button>
                <Button variant="ghost" size="icon-sm" aria-pressed={v.isDefault} aria-label={v.isDefault ? `Stop opening with ${v.name}` : `Open with ${v.name}`} onClick={() => change.mutate(() => api.patch(`/grid-views/${v.id}`, { isDefault: !v.isDefault }))}><Star className={v.isDefault ? "fill-warning text-warning" : ""} /></Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${v.name}`} onClick={() => change.mutate(() => api.delete(`/grid-views/${v.id}`))}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
        <form className="space-y-2 border-t pt-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="View name" aria-label="View name" className="h-7" />
          <label className="flex items-center gap-2 text-xs"><Checkbox checked={asDefault} onCheckedChange={(v) => setAsDefault(v)} /> Open with this view</label>
          <div className="flex justify-between">
            <Button type="button" variant="ghost" size="sm" onClick={() => { onReset(); setOpen(false); }}><RotateCcw /> Restore default</Button>
            <LoadingButton type="submit" size="sm" loading={change.isPending} disabled={!name.trim()}>Save</LoadingButton>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
