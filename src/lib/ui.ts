// Shared class strings for elements that several pages render the same way.

/**
 * The primary action button ("Zapisz", "Dodaj konto"): the sidebar account box's green gradient,
 * sized to its label. Callers set the width; forms are full width on phones and fit the label from `sm` up.
 */
export const primaryButton =
  "bg-action action-gradient text-action-foreground shadow-(--action-shadow) hover:bg-action-hover focus-visible:ring-ring inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md px-5 text-[15px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";

/** A link (or summary) that looks like a secondary button: back links, "Otwórz kalendarz", "Gdzie są uczestnicy". */
export const linkButton =
  "bg-input-bg border-input text-foreground hover:bg-nav-active focus-visible:ring-ring inline-flex min-h-10 w-fit shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-sm border px-3.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none";
