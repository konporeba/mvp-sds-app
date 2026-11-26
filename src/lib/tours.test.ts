import { describe, expect, it } from "vitest";
import { TOUR_KEYS, TOURS, tourForPath, toursFor, welcomeSteps } from "@/lib/tours";

describe("tourForPath", () => {
  it("maps each main screen to its tour, per role", () => {
    expect(tourForPath("/dashboard", "caregiver")).toBe("dashboard");
    expect(tourForPath("/dashboard", "admin")).toBe("admin-dashboard");
    expect(tourForPath("/workshop", "admin")).toBe("workshops");
    expect(tourForPath("/workshop/9fad0ff5-fd8b-47fa-b8f4-39be90bfaed1", "caregiver")).toBe("workshop");
    expect(tourForPath("/participants", "caregiver")).toBe("locations");
    expect(tourForPath("/account/", "caregiver")).toBe("account");
    expect(tourForPath("/admin/schedule", "admin")).toBe("admin-schedule");
  });

  it("has no tour for other screens, nor admin screens for a caregiver", () => {
    expect(tourForPath("/admin/participants/new", "admin")).toBeNull();
    expect(tourForPath("/admin/schedule", "caregiver")).toBeNull();
    expect(tourForPath("/auth/signin", "caregiver")).toBeNull();
  });
});

describe("tours", () => {
  it("every role's tours are known keys and include the welcome", () => {
    for (const role of ["admin", "caregiver"] as const) {
      expect(toursFor(role)).toContain("welcome");
      expect(toursFor(role).every((key) => TOUR_KEYS.includes(key))).toBe(true);
    }
    expect(toursFor("caregiver")).not.toContain("admin-schedule");
  });

  it("a caregiver's tour exists for every screen they can open", () => {
    for (const path of ["/dashboard", "/workshop", "/workshop/x", "/participants", "/calendar", "/account"]) {
      const key = tourForPath(path, "caregiver");
      expect(key && toursFor("caregiver")).toContain(key);
    }
  });

  it("keys are slugs the database accepts, and every tour has steps", () => {
    for (const key of TOUR_KEYS) expect(key).toMatch(/^[a-z][a-z0-9-]{0,39}$/);
    for (const steps of Object.values(TOURS)) expect(steps.length).toBeGreaterThan(0);
    expect(welcomeSteps("admin")[0].target).toBeUndefined();
  });
});
