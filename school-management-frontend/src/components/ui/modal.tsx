"use client";
import { Dialog } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import { createContext, use, useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ModalSize = "sm" | "md" | "lg";
const widths: Record<ModalSize, string> = { sm: "sm:max-w-md", md: "sm:max-w-2xl", lg: "sm:max-w-4xl" };

interface FormState { dirty: boolean; busy: boolean }
interface ModalControl { /** Closes the modal, after asking when typed data would be lost */ close: () => void; watch: (id: string, state: FormState) => () => void }
const ModalContext = createContext<ModalControl | undefined>(undefined);

/** Tells the modal around a form about its state, so typed data is not lost by accident. Returns the guarded close, or nothing outside a modal. */
export function useModalForm({ dirty, busy }: FormState) {
  const modal = use(ModalContext);
  const watch = modal?.watch;
  const id = useId();
  useEffect(() => watch?.(id, { dirty, busy }), [watch, id, dirty, busy]);
  return modal?.close;
}

/** Header, scrolling body and footer in the middle of the screen. Render a second modal inside it to stack them. */
export function Modal({ title, description, badge, size = "md", onClose, children }: { title: ReactNode; description: ReactNode; badge?: ReactNode; size?: ModalSize; onClose: () => void; children: ReactNode }) {
  const forms = useRef(new Map<string, FormState>());
  const [asking, setAsking] = useState(false);
  const watch = useCallback((id: string, state: FormState) => {
    const all = forms.current;
    all.set(id, state);
    return () => { all.delete(id); };
  }, []);
  const close = useCallback(() => {
    const states = [...forms.current.values()];
    if (states.some((s) => s.busy)) return;
    if (states.some((s) => s.dirty)) setAsking(true);
    else onClose();
  }, [onClose]);
  const control = useMemo(() => ({ close, watch }), [close, watch]);
  return (
    <Dialog.Root open onOpenChange={(open, { reason }) => {
      // A stray click beside a form must not close it.
      if (!open && !(reason === "outside-press" && forms.current.size)) close();
    }}>
      <Dialog.Portal>
        <Dialog.Backdrop forceRender data-slot="modal-overlay" className="fixed inset-0 z-50 bg-slate-950/45 transition-opacity duration-150 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs dark:bg-black/60" />
        <Dialog.Popup data-slot="modal" data-size={size} className={cn("fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-popover text-sm text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none transition duration-150 data-starting-style:scale-95 data-starting-style:opacity-0 sm:max-h-[calc(100dvh-4rem)]", widths[size])}>
          <ModalContext value={control}>
            <header data-slot="modal-header" className="shrink-0 space-y-0.5 border-b py-3.5 pr-14 pl-5">
              <div className="flex flex-wrap items-center gap-2"><Dialog.Title className="min-w-0 font-heading text-base font-semibold break-words">{title}</Dialog.Title>{badge}</div>
              <Dialog.Description className="text-sm break-words text-muted-foreground">{description}</Dialog.Description>
            </header>
            {children}
            {/* Last in the markup, so the first field gets the focus when the modal opens. */}
            <Dialog.Close render={<Button variant="ghost" size="icon-sm" className="absolute top-3 right-3" />}><XIcon /><span className="sr-only">Close</span></Dialog.Close>
          </ModalContext>
          <ConfirmDialog open={asking} onOpenChange={setAsking} destructive title="Discard changes?" description="What you entered has not been saved." cancelLabel="Keep editing" confirmLabel="Discard changes" onConfirm={async () => onClose()} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
/** The only part that scrolls. */
export const ModalBody = ({ className, ...props }: ComponentProps<"div">) => <div data-slot="modal-body" className={cn("min-h-0 flex-auto overflow-y-auto overscroll-contain p-5", className)} {...props} />;
export const ModalFooter = ({ className, ...props }: ComponentProps<"div">) => <div data-slot="modal-footer" className={cn("flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/40 px-5 py-3", className)} {...props} />;
/** Wraps the body and footer of a form, so both stay in place while the fields scroll. */
export const ModalForm = ({ className, ...props }: ComponentProps<"form">) => <form noValidate className={cn("flex min-h-0 flex-auto flex-col", className)} {...props} />;
export function ModalClose({ children = "Close", ...props }: Omit<ComponentProps<typeof Button>, "onClick">) {
  const modal = use(ModalContext);
  return <Button type="button" variant="outline" {...props} onClick={modal?.close}>{children}</Button>;
}
