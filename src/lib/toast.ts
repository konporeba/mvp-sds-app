// Short-lived pop-ups in the bottom-right corner (Toaster.astro) for the outcome of an action:
// saved, deleted, failed. They float over the page, so nothing on it moves. Lasting states
// (offline, waiting taps, a page that did not load) stay in the page instead.

export type ToastTone = "success" | "error" | "info";

export interface Toast {
  tone: ToastTone;
  text: string;
}

export const TOAST_EVENT = "sds:toast";

declare global {
  interface Window {
    /** Toasts raised before the toaster's script ran; it shows them when it starts. */
    __sdsToasts?: Toast[];
  }
}

export function showToast(toast: Toast) {
  (window.__sdsToasts ??= []).push(toast);
  window.dispatchEvent(new Event(TOAST_EVENT));
}

/** "Zapisano zmiany: Jan Kowalski. Wysłano e-mail do 2 osób." → a title and the rest as detail. */
export function splitToast(text: string): { title: string; detail: string | null } {
  const match = /^(.+?[.!?])\s+(\S.*)$/s.exec(text.trim());
  return match ? { title: match[1], detail: match[2] } : { title: text.trim(), detail: null };
}

/** Errors stay longer: they usually ask the reader to do something. */
export function toastDuration(tone: ToastTone) {
  return tone === "error" ? 8_000 : 4_500;
}
