import { z } from "zod";
import { ALL_WORKSHOPS_LABEL } from "@/lib/activity-hours";
import { idSchema } from "@/lib/schemas/id";

// Shared by ActivityHours (browser) and /api/admin/schedule/hours (server); mirrors the
// activity_hours checks. `place` is "workshops" (every workshop), "facility" (the whole
// facility) or a room id.

export const PLACE_WORKSHOPS = "workshops";
export const PLACE_FACILITY = "facility";

const time = (message: string) =>
  z
    .string({ error: message })
    .min(1, message)
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Podaj godzinę w formacie GG:MM");

const weekday = z.coerce
  .number({ error: "Wybierz dzień tygodnia" })
  .int()
  .min(1, "Wybierz dzień tygodnia")
  .max(5, "Wybierz dzień od poniedziałku do piątku");

export const hoursSchema = z
  .object({
    days: z.array(weekday).min(1, "Wybierz co najmniej jeden dzień"),
    startTime: time("Podaj godzinę rozpoczęcia"),
    endTime: time("Podaj godzinę zakończenia"),
    place: z.string({ error: "Wybierz, kogo dotyczą godziny" }).min(1, "Wybierz, kogo dotyczą godziny"),
    title: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? null : value),
      z.string().trim().max(80, "Nazwa może mieć najwyżej 80 znaków").nullable().default(null),
    ),
  })
  .superRefine((value, ctx) => {
    if (value.endTime <= value.startTime) {
      ctx.addIssue({ code: "custom", path: ["endTime"], message: "Koniec musi być po rozpoczęciu" });
    }
    if (value.place === PLACE_FACILITY && !value.title) {
      ctx.addIssue({ code: "custom", path: ["title"], message: "Podaj nazwę, np. Obiad" });
    }
    if (value.place !== PLACE_FACILITY && value.place !== PLACE_WORKSHOPS && !idSchema.safeParse(value.place).success) {
      ctx.addIssue({ code: "custom", path: ["place"], message: "Wybierz, kogo dotyczą godziny" });
    }
  })
  .transform(({ days, startTime, endTime, place, title }) => ({
    days: [...new Set(days)].sort((a, b) => a - b),
    startsAt: startTime,
    endsAt: endTime,
    scope:
      place === PLACE_FACILITY
        ? ("facility" as const)
        : place === PLACE_WORKSHOPS
          ? ("workshops" as const)
          : ("room" as const),
    roomId: place === PLACE_FACILITY || place === PLACE_WORKSHOPS ? null : place,
    // The all-workshops label is the default name: storing it would only hide a later rename of the default.
    title: title === ALL_WORKSHOPS_LABEL && place === PLACE_WORKSHOPS ? null : title,
  }));

export type HoursInput = z.infer<typeof hoursSchema>;

export const copyDaySchema = z.object({
  source: weekday,
  targets: z.array(weekday).min(1, "Wybierz dni, na które skopiować godziny"),
});
