import { describe, expect, it } from "vitest";
import { ownPasswordSchema } from "@/lib/schemas/accounts";

const ok = { currentPassword: "stare-haslo", newPassword: "nowe-haslo-123", confirmPassword: "nowe-haslo-123" };

describe("ownPasswordSchema", () => {
  it("accepts a matching new password", () => {
    expect(ownPasswordSchema.safeParse(ok).success).toBe(true);
  });
  it("rejects a short, mismatched or unchanged password", () => {
    expect(ownPasswordSchema.safeParse({ ...ok, newPassword: "krotkie", confirmPassword: "krotkie" }).success).toBe(
      false,
    );
    expect(ownPasswordSchema.safeParse({ ...ok, confirmPassword: "inne-haslo-123" }).success).toBe(false);
    const same = {
      currentPassword: "nowe-haslo-123",
      newPassword: "nowe-haslo-123",
      confirmPassword: "nowe-haslo-123",
    };
    expect(ownPasswordSchema.safeParse(same).success).toBe(false);
  });
});
