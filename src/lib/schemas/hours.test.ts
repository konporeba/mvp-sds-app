import { describe, expect, it } from "vitest";
import { copyDaySchema, hoursSchema } from "@/lib/schemas/hours";

const room = "9fad0ff5-fd8b-47fa-b8f4-39be90bfaed1";
const base = { days: ["1"], startTime: "09:00", endTime: "12:00", place: "workshops", title: "" };

function firstError(input: unknown) {
  const parsed = hoursSchema.safeParse(input);
  return parsed.success ? null : parsed.error.issues[0].message;
}

describe("hoursSchema", () => {
  it("reads every workshop, one room or the whole facility", () => {
    expect(hoursSchema.parse(base)).toEqual({
      days: [1],
      startsAt: "09:00",
      endsAt: "12:00",
      scope: "workshops",
      roomId: null,
      title: null,
    });
    expect(hoursSchema.parse({ ...base, place: room, title: " Ceramika " })).toMatchObject({
      scope: "room",
      roomId: room,
      title: "Ceramika",
    });
    expect(hoursSchema.parse({ ...base, place: "facility", title: "Obiad" })).toMatchObject({
      scope: "facility",
      roomId: null,
      title: "Obiad",
    });
  });

  it("takes several days once each, in order", () => {
    expect(hoursSchema.parse({ ...base, days: ["3", "1", "3"] }).days).toEqual([1, 3]);
  });

  it("refuses what the database would", () => {
    expect(firstError({ ...base, days: [] })).toBe("Wybierz co najmniej jeden dzień");
    expect(firstError({ ...base, days: ["6"] })).toBe("Wybierz dzień od poniedziałku do piątku");
    expect(firstError({ ...base, endTime: "09:00" })).toBe("Koniec musi być po rozpoczęciu");
    expect(firstError({ ...base, startTime: "9" })).toBe("Podaj godzinę w formacie GG:MM");
    expect(firstError({ ...base, place: "facility" })).toBe("Podaj nazwę, np. Obiad");
    expect(firstError({ ...base, place: "nope" })).toBe("Wybierz, kogo dotyczą godziny");
  });
});

describe("copyDaySchema", () => {
  it("needs a source and at least one target", () => {
    expect(copyDaySchema.parse({ source: "1", targets: ["2", "3"] })).toEqual({ source: 1, targets: [2, 3] });
    expect(copyDaySchema.safeParse({ source: "1", targets: [] }).success).toBe(false);
  });
});
