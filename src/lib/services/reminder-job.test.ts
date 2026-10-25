import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Email } from "@/lib/email";
import type { ServiceResult } from "@/lib/services/result";
import { runReminderJob } from "@/lib/services/reminder-job";

vi.mock("astro:env/server", () => ({
  EMAIL_FROM: undefined,
  EMAIL_TRANSPORT: "mailpit",
  MAILPIT_URL: undefined,
  RESEND_API_KEY: undefined,
  SUPABASE_URL: undefined,
  SUPABASE_SERVICE_ROLE_KEY: undefined,
}));

interface Reply {
  data?: unknown;
  error?: { code: string; message: string } | null;
}

function fakeClient(replies: Record<string, Reply>) {
  const calls: { name: string; args?: Record<string, unknown> }[] = [];
  const client = {
    rpc: vi.fn((name: string, args?: Record<string, unknown>) => {
      calls.push({ name, args });
      const reply = replies[name] ?? {};
      return Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null });
    }),
  } as unknown as SupabaseClient;
  return { client, calls };
}

const row = (id: number, lastName = "Nowak", adminEmail: string | null = "natalia@example.com") => ({
  reminder_id: id,
  first_name: "Anna",
  last_name: lastName,
  kind: "decision",
  stage: "month",
  due_date: "2026-11-15",
  admin_email: adminEmail,
});

const now = new Date("2026-10-25T08:00:00Z");
const names = (calls: { name: string }[]) => calls.map((call) => call.name);

describe("runReminderJob", () => {
  it("only records the run when nothing is due", async () => {
    const { client, calls } = fakeClient({
      run_deadline_reminders: { data: 0 },
      pending_reminder_emails: { data: [] },
    });
    const sendEmail = vi.fn();
    const result = await runReminderJob({ client, sendEmail, now });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(result).toEqual({ created: 0, emailed: 0, failed: 0 });
    expect(names(calls)).toEqual(["run_deadline_reminders", "pending_reminder_emails", "record_reminder_run"]);
  });

  it("sends one digest for many reminders and marks them sent", async () => {
    const { client, calls } = fakeClient({
      run_deadline_reminders: { data: 3 },
      pending_reminder_emails: { data: [row(1), row(2, "Kot"), row(3, "Żak")] },
    });
    const sendEmail = vi
      .fn<(email: Email) => Promise<ServiceResult>>()
      .mockResolvedValue({ ok: true, data: undefined });
    const result = await runReminderJob({ client, sendEmail, now });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: "natalia@example.com" });
    expect(sendEmail.mock.calls[0][0].text).toContain("Anna Kot");
    expect(result).toEqual({ created: 3, emailed: 3, failed: 0 });
    expect(calls.find((c) => c.name === "record_reminder_email")?.args).toEqual({ p_ids: [1, 2, 3], p_error: null });
    expect(calls.at(-1)).toEqual({ name: "record_reminder_run", args: { p_created: 3, p_emailed: 3, p_failed: 0 } });
  });

  it("records a failed send so the next run retries it", async () => {
    const { client, calls } = fakeClient({ pending_reminder_emails: { data: [row(7)] } });
    const sendEmail = vi.fn().mockResolvedValue({ ok: false, message: "Nie udało się wysłać e-maila." });
    const result = await runReminderJob({ client, sendEmail, now });
    expect(result.failed).toBe(1);
    expect(calls.find((c) => c.name === "record_reminder_email")?.args).toEqual({
      p_ids: [7],
      p_error: "Nie udało się wysłać e-maila.",
    });
  });

  it("records an error instead of sending when the admin has no address", async () => {
    const { client, calls } = fakeClient({ pending_reminder_emails: { data: [row(4, "Nowak", null)] } });
    const sendEmail = vi.fn();
    const result = await runReminderJob({ client, sendEmail, now });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(result.failed).toBe(1);
    expect(calls.find((c) => c.name === "record_reminder_email")?.args?.p_error).toBeTruthy();
  });

  it("writes no heartbeat when a core step fails, so the dashboard can tell", async () => {
    const { client, calls } = fakeClient({
      run_deadline_reminders: { error: { code: "XX000", message: "boom" } },
      pending_reminder_emails: { error: { code: "XX000", message: "boom" } },
    });
    const result = await runReminderJob({ client, sendEmail: vi.fn(), now });
    expect(result).toEqual({ created: 0, emailed: 0, failed: 0 });
    expect(names(calls)).not.toContain("record_reminder_run");
  });

  it("does nothing without a service-role client", async () => {
    const sendEmail = vi.fn();
    expect(await runReminderJob({ client: null, sendEmail, now })).toEqual({ created: 0, emailed: 0, failed: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
