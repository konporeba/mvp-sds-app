import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetCaregiverPassword } from "@/lib/services/accounts";

const calls: string[] = [];
const { sendEmail, updateUserById } = vi.hoisted(() => ({
  sendEmail: vi.fn<(mail: { to: string; text: string }) => Promise<unknown>>(),
  updateUserById: vi.fn<(id: string, attrs: { password: string }) => Promise<unknown>>(),
}));

vi.mock("@/lib/email", () => ({ emailConfigured: () => true, sendEmail }));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ auth: { admin: { updateUserById } } }),
}));

const row = {
  id: "c1",
  first_name: "Ewa",
  last_name: "Lis",
  email: "ewa@example.com",
  workshop_room_id: null,
  workshop: null,
};

/** The admin's client: `isAdmin` answers is_admin, `sessionsError` fails end_user_sessions, `profile` is the caregiver row. */
function fakeSupabase({
  isAdmin = true,
  sessionsError = false,
  profile = row,
}: { isAdmin?: boolean; sessionsError?: boolean; profile?: typeof row | null } = {}) {
  return {
    rpc: (name: string) => {
      calls.push(name);
      if (name === "is_admin") return Promise.resolve({ data: isAdmin, error: null });
      return Promise.resolve({ data: null, error: sessionsError ? { code: "XX000", message: "boom" } : null });
    },
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: profile, error: null }) }) }),
      }),
    }),
  } as unknown as SupabaseClient;
}

const input = (supabase: SupabaseClient) => ({ supabase, id: "c1", signInUrl: "https://sds.example/auth/signin" });

beforeEach(() => {
  calls.length = 0;
  sendEmail.mockReset().mockResolvedValue({ ok: true, data: undefined });
  updateUserById.mockReset().mockImplementation(() => {
    calls.push("updateUserById");
    return Promise.resolve({ error: null });
  });
});

describe("resetCaregiverPassword", () => {
  it("sets the password, ends the sessions, then emails the same password", async () => {
    const result = await resetCaregiverPassword(input(fakeSupabase()));
    expect(result.ok).toBe(true);
    expect(calls).toEqual(["is_admin", "updateUserById", "end_user_sessions"]);
    const { password } = updateUserById.mock.calls[0][1];
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("ewa@example.com");
    expect(mail.text).toContain(`Hasło: ${password}`);
  });

  it("refuses a caller who is not the admin without touching the account", async () => {
    const result = await resetCaregiverPassword(input(fakeSupabase({ isAdmin: false })));
    expect(result.ok).toBe(false);
    expect(updateUserById).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("reports an unknown caregiver without changing anything", async () => {
    const result = await resetCaregiverPassword(input(fakeSupabase({ profile: null })));
    expect(result).toEqual({ ok: false, message: "Nie znaleziono konta." });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("sends no email when the password update fails", async () => {
    updateUserById.mockResolvedValue({ error: { code: "unexpected_failure", status: 500 } });
    const result = await resetCaregiverPassword(input(fakeSupabase()));
    expect(result.ok).toBe(false);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends no email when the sessions cannot be ended and asks for a new reset", async () => {
    const result = await resetCaregiverPassword(input(fakeSupabase({ sessionsError: true })));
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.message).toContain("Zresetuj hasło ponownie");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("tells the admin to reset again when the email fails", async () => {
    sendEmail.mockResolvedValue({ ok: false, message: "x" });
    const result = await resetCaregiverPassword(input(fakeSupabase()));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain("zresetuj hasło ponownie");
    expect(calls).toEqual(["is_admin", "updateUserById", "end_user_sessions"]);
  });
});
