import { useEffect, useState } from "react";

/**
 * Tracks a native form POST in flight, so the submit button can disable itself and a
 * second tap on a slow connection cannot send the form twice. Resets when the browser
 * restores the page from its back/forward cache (e.g. after pressing Back).
 */
export function useSubmitting() {
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setSubmitting(false);
    };
    window.addEventListener("pageshow", reset);
    return () => {
      window.removeEventListener("pageshow", reset);
    };
  }, []);

  return [submitting, setSubmitting] as const;
}
