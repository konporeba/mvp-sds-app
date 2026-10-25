import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Email } from "@/lib/email";
import { announceEvent } from "@/lib/services/calendar-notify";
import type { ServiceResult } from "@/lib/services/result";
import type { CalendarEvent } from "@/types";

vi.mock("astro:env/server", () => ({
  EMAIL_FROM: undefined,
  EMAIL_TRANSPORT: "mailpit",
  MAILPIT_URL: undefined,
  RESEND_API_KEY: undefined,
}));

const event: CalendarEvent = {
  id: "e1",
  title: "Wycieczka",
  startsOn: "2026-10-30",
  startsAt: "09:00",
  endsAt: null,
  note: null,
  announcedAt: "2026-10-25T10:00:00Z",
  announcedBy: "admin",
  announceKind: "new",
  notifiedAt: null,
  emailFailed: 0,
};

/** A client whose profiles query returns `profiles` and whose event update is recorded. */
function fakeSupabase(profiles: { id: string; email: string }[] | null, profilesError = false) {
  const updates: Record<string, unknown>[] = [];
  const supabase = {
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            not: () => ({
              overrideTypes: () =>
                Promise.resolve(
                  profilesError
                    ? { data: null, error: { code: "XX000", message: "boom" } }
                    : { data: profiles, error: null },
                ),
            }),
          }),
        };
      }
      return {
        update: (values: Record<string, unknown>) => {
          updates.push(values);
          return { eq: () => Promise.resolve({ error: null }) };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { supabase, updates };
}

const ok = (): Promise<ServiceResult> => Promise.resolve({ ok: true, data: undefined });
const bad = (): Promise<ServiceResult> => Promise.resolve({ ok: false, message: "nie wysłano" });

describe("announceEvent", () => {
  it("emails everyone but the author, once each, and records success", async () => {
    const { supabase, updates } = fakeSupabase([
      { id: "admin", email: "natalia@example.com" },
      { id: "c1", email: "anna@example.com" },
      { id: "c2", email: "ewa@example.com" },
    ]);
    const sendEmail = vi.fn<(email: Email) => Promise<ServiceResult>>().mockImplementation(ok);
    const result = await announceEvent(supabase, event, sendEmail);
    expect(result).toEqual({ ok: true, data: { sent: 2, failed: 0 } });
    expect(sendEmail.mock.calls.map(([mail]) => mail.to).sort()).toEqual(["anna@example.com", "ewa@example.com"]);
    expect(sendEmail.mock.calls[0][0].subject).toBe("ŚDS: nowe wydarzenie — Wycieczka");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ email_failed: 0 });
    expect(updates[0].notified_at).toEqual(expect.any(String));
  });

  it("records how many were missed and leaves the event unnotified", async () => {
    const { supabase, updates } = fakeSupabase([
      { id: "c1", email: "anna@example.com" },
      { id: "c2", email: "ewa@example.com" },
      { id: "c3", email: "jan@example.com" },
    ]);
    const sendEmail = vi
      .fn<(email: Email) => Promise<ServiceResult>>()
      .mockImplementationOnce(ok)
      .mockImplementationOnce(bad)
      .mockImplementationOnce(bad);
    const result = await announceEvent(supabase, { ...event, announcedBy: "admin" }, sendEmail);
    expect(result).toEqual({ ok: true, data: { sent: 1, failed: 2 } });
    expect(updates[0]).toEqual({ notified_at: null, email_failed: 2 });
  });

  it("counts no recipients as done", async () => {
    const { supabase, updates } = fakeSupabase([{ id: "admin", email: "natalia@example.com" }]);
    const sendEmail = vi.fn();
    const result = await announceEvent(supabase, event, sendEmail);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, data: { sent: 0, failed: 0 } });
    expect(updates[0]).toMatchObject({ email_failed: 0 });
  });

  it("uses the changed wording for a changed event", async () => {
    const { supabase } = fakeSupabase([{ id: "c1", email: "anna@example.com" }]);
    const sendEmail = vi.fn<(email: Email) => Promise<ServiceResult>>().mockImplementation(ok);
    await announceEvent(supabase, { ...event, announceKind: "changed" }, sendEmail);
    expect(sendEmail.mock.calls[0][0].subject).toBe("ŚDS: zmieniono termin — Wycieczka");
  });

  it("reports a failed recipient lookup without sending", async () => {
    const { supabase, updates } = fakeSupabase(null, true);
    const sendEmail = vi.fn();
    const result = await announceEvent(supabase, event, sendEmail);
    expect(result.ok).toBe(false);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
});
