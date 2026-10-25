import { describe, expect, it } from "vitest";
import { eventSchema } from "@/lib/schemas/calendar";

const base = { title: "Wycieczka", date: "2026-10-30", startTime: "", endTime: "", note: "" };

describe("eventSchema", () => {
  it("turns empty optional fields into null", () => {
    expect(eventSchema.parse(base)).toEqual({
      title: "Wycieczka",
      date: "2026-10-30",
      startTime: null,
      endTime: null,
      note: null,
    });
  });

  it("trims the title and keeps times and note", () => {
    expect(
      eventSchema.parse({ ...base, title: "  Wycieczka ", startTime: "09:00", endTime: "14:30", note: " Kanapki " }),
    ).toMatchObject({ title: "Wycieczka", startTime: "09:00", endTime: "14:30", note: "Kanapki" });
  });

  it("refuses a blank or long title", () => {
    expect(eventSchema.safeParse({ ...base, title: "  " }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, title: "a".repeat(121) }).success).toBe(false);
  });

  it("refuses an impossible date", () => {
    expect(eventSchema.safeParse({ ...base, date: "2026-02-30" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, date: "30.10.2026" }).success).toBe(false);
  });

  it("refuses an end time without a start or not after it", () => {
    expect(eventSchema.safeParse({ ...base, endTime: "10:00" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, startTime: "10:00", endTime: "10:00" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, startTime: "10:00", endTime: "09:00" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, startTime: "10:00", endTime: "10:01" }).success).toBe(true);
  });

  it("refuses a malformed time and a long note", () => {
    expect(eventSchema.safeParse({ ...base, startTime: "9:00" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, startTime: "25:00" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, note: "a".repeat(501) }).success).toBe(false);
  });
});
