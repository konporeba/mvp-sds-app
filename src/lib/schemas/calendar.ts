import { z } from "zod";

// Shared by EventForm (browser) and /api/admin/calendar (server); mirrors the calendar_events checks.
// Empty form fields become null.

const emptyToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);

const time = z.preprocess(
  emptyToNull,
  z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Podaj godzinę w formacie GG:MM")
    .nullable(),
);

export const eventSchema = z
  .object({
    title: z
      .string({ error: "Podaj tytuł wydarzenia" })
      .trim()
      .min(1, "Podaj tytuł wydarzenia")
      .max(120, "Tytuł może mieć najwyżej 120 znaków"),
    date: z
      .string({ error: "Podaj datę wydarzenia" })
      .min(1, "Podaj datę wydarzenia")
      // A date typed by hand that is not one reaches here as the typed text.
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Podaj poprawną datę")
      .refine((value) => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value), {
        error: "Podaj poprawną datę",
      }),
    startTime: time.default(null),
    endTime: time.default(null),
    note: z
      .preprocess(emptyToNull, z.string().trim().max(500, "Notatka może mieć najwyżej 500 znaków").nullable())
      .default(null),
  })
  .superRefine((value, ctx) => {
    if (value.endTime && !value.startTime) {
      ctx.addIssue({ code: "custom", path: ["endTime"], message: "Podaj też godzinę rozpoczęcia" });
    } else if (value.endTime && value.startTime && value.endTime <= value.startTime) {
      ctx.addIssue({ code: "custom", path: ["endTime"], message: "Koniec musi być po rozpoczęciu" });
    }
  });

export type EventInput = z.infer<typeof eventSchema>;
