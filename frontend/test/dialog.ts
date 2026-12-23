import { vi } from "vitest";

// jsdom has no modal dialogs. This keeps the parts the pages rely on: the open
// state, and Escape firing a cancelable "cancel" event before closing.
function escape(event: KeyboardEvent) {
  const dialog = document.querySelector("dialog[open]");
  if (event.key === "Escape" && dialog)
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
}

export function stubDialog() {
  document.addEventListener("keydown", escape);
  Object.assign(HTMLDialogElement.prototype, {
    showModal: vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    }),
    close: vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    }),
  });
}
