import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { FormModal, formSchema, sizeFor, type FormField } from "@/components/forms/record-form";
import { Modal, ModalBody, ModalClose, ModalFooter } from "@/components/ui/modal";
import { api } from "@/lib/api";

const name: FormField = { name: "name", label: "Name" };
const schema = formSchema(z.object({ name: z.string() }));
function open(props: Partial<Parameters<typeof FormModal>[0]> = {}) {
  const onClose = vi.fn();
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  const { baseElement } = render(<QueryClientProvider client={new QueryClient()}><FormModal title="Add room" description="A place to teach" groups={[{ fields: [name] }]} schema={schema} submitLabel="Add" onSubmit={onSubmit} onClose={onClose} {...props} /></QueryClientProvider>);
  return { onClose, onSubmit: props.onSubmit ?? onSubmit, backdrop: () => baseElement.querySelector('[data-slot="modal-overlay"]')! };
}
const press = (label: string) => userEvent.click(screen.getByRole("button", { name: label }));

describe("form modal", () => {
  it("has a named dialog with header, body and footer, and starts in the first field", async () => {
    open();
    const dialog = screen.getByRole("dialog", { name: "Add room" });
    expect(dialog).toHaveAccessibleDescription("A place to teach");
    for (const part of ["modal-header", "modal-body", "modal-footer"]) expect(dialog.querySelector(`[data-slot="${part}"]`)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus());
  });
  it.each(["Cancel", "Close"])("closes an untouched form with %s", async (label) => {
    const { onClose } = open();
    await press(label);
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("asks before losing typed data, and keeps it when the user stays", async () => {
    const { onClose } = open();
    await userEvent.type(screen.getByLabelText("Name"), "Lab");
    for (const leave of [() => press("Cancel"), () => press("Close"), () => userEvent.keyboard("{Escape}")]) {
      await leave();
      const question = await screen.findByRole("alertdialog", { name: "Discard changes?" });
      await userEvent.click(within(question).getByRole("button", { name: "Keep editing" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      expect(screen.getByLabelText("Name")).toHaveValue("Lab");
    }
    expect(onClose).not.toHaveBeenCalled();
    await press("Cancel");
    await userEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
  it("asks when only the extra content changed", async () => {
    const { onClose } = open({ dirty: true });
    await press("Cancel");
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
  it("ignores clicks outside a form", async () => {
    const { onClose, backdrop } = open();
    await userEvent.click(backdrop());
    expect(onClose).not.toHaveBeenCalled();
  });
  it("saves without asking, and cannot be closed while saving", async () => {
    let finish = () => {};
    const { onClose } = open({ onSubmit: () => new Promise<void>((r) => { finish = r; }) });
    await userEvent.type(screen.getByLabelText("Name"), "Lab");
    await press("Add");
    await press("Close");
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    finish();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
  it("does not count a suggested choice as a change", async () => {
    vi.spyOn(api, "page").mockResolvedValue({ rows: [{ id: "s1", name: "2026-27", isCurrent: true }] } as never);
    const { onClose } = open({ groups: [{ fields: [{ name: "name", label: "Session", source: { endpoint: "/sessions", preselect: (r) => Boolean(r.isCurrent) } }] }] });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Session" })).toHaveTextContent("2026-27"));
    await press("Cancel");
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("grows with the number of fields", () => {
    const of = (n: number) => sizeFor([{ fields: Array.from({ length: n }, () => name) }]);
    expect([of(1), of(3), of(4)]).toEqual(["sm", "sm", "md"]);
  });
});
describe("detail modal", () => {
  it("closes on a click outside", async () => {
    const onClose = vi.fn();
    const { baseElement } = render(<Modal title="Invoice" description="INV-1" onClose={onClose}><ModalBody>Total</ModalBody></Modal>);
    await userEvent.click(baseElement.querySelector('[data-slot="modal-overlay"]')!);
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("closes only the top one of two with Escape", async () => {
    const [outer, inner] = [vi.fn(), vi.fn()];
    render(<Modal title="Payment" description="R-1" onClose={outer}><ModalBody>Total</ModalBody><ModalFooter><ModalClose /></ModalFooter><Modal title="Refund" description="R-1" onClose={inner}><ModalBody><input aria-label="Amount" /></ModalBody></Modal></Modal>);
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    expect(inner).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
  });
});
