import type { APIContext } from "astro";
import { setFlash } from "@/lib/flash";

// The activity hours forms on /admin/schedule post here; every outcome goes back to the plan,
// on the day the admin was looking at, next to the hours section.

export const HOURS_ANCHOR = "godziny";

export function hoursPage(day: number | string | null | undefined) {
  const n = Number(day);
  return `/admin/schedule${Number.isInteger(n) && n >= 1 && n <= 5 ? `?day=${n}` : ""}#${HOURS_ANCHOR}`;
}

/** The posted hours form as the schema reads it, plus a flat copy to put back into the form on failure. */
export async function readHoursForm(context: APIContext) {
  const form = await context.request.formData();
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };
  const days = form.getAll("days").filter((v): v is string => typeof v === "string");
  const raw = {
    days,
    startTime: text("startTime"),
    endTime: text("endTime"),
    place: text("place"),
    title: text("title"),
  };
  const typed = { ...raw, days: days.join(","), editing: text("editing"), view: text("view") };
  return { raw, typed, view: text("view") || days[0] };
}

export function failHours(context: APIContext, error: string, typed: Record<string, string>, view: string | undefined) {
  setFlash(context, { error, values: typed });
  return context.redirect(hoursPage(view));
}
