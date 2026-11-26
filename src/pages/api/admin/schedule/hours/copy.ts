import type { APIRoute } from "astro";
import { adminFormAction } from "@/lib/admin-action";
import { setFlash } from "@/lib/flash";
import { hoursPage } from "@/lib/hours-form";
import { copyDaySchema } from "@/lib/schemas/hours";
import { copyDay } from "@/lib/services/hours";

// Admin-only: the chosen days get the source day's hours instead of their own.
export const POST: APIRoute = async (context) => {
  const form = await context.request.formData();
  const source = form.get("source");
  const parsed = copyDaySchema.safeParse({
    source,
    targets: form.getAll("targets").filter((v) => typeof v === "string"),
  });
  const back = hoursPage(typeof source === "string" ? source : null);
  if (!parsed.success) {
    setFlash(context, { error: parsed.error.issues[0].message });
    return context.redirect(back);
  }
  const { source: from, targets } = parsed.data;
  return adminFormAction(context, back, (supabase) => copyDay(supabase, from, targets), "Skopiowano godziny zajęć.");
};
