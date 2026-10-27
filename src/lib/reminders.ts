import { formatDate } from "@/lib/dates";
import { escapeHtml, paragraph, renderEmail } from "@/lib/email-template";
import { plural } from "@/lib/plural";
import type { Participant, ReminderKind } from "@/types";

// Texts and timing for the deadline reminders (S-07). The dashboard card and the email digest
// both read from here, so the two always say the same thing.

/** The checker runs every 6 hours; a day and a half without a run means it has stopped. */
export const RUN_STALE_HOURS = 36;

export interface ReminderLine {
  firstName: string;
  lastName: string;
  kind: ReminderKind;
  dueDate: string;
}

const collator = new Intl.Collator("pl");

/** Whole days from `today` to `dueDate` (both YYYY-MM-DD); negative once it has passed. */
export function daysUntil(dueDate: string, today: string) {
  const [dy, dm, dd] = dueDate.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
}

function days(count: number) {
  return `${count} ${plural(count, "dzień", "dni", "dni")}`;
}

/** "Decyzja wygasa 20.11.2026 (za 20 dni)", "Ocena planu minęła 28.09.2026 (3 dni temu)". */
export function reminderLabel(kind: ReminderKind, dueDate: string, today: string) {
  const left = daysUntil(dueDate, today);
  const date = formatDate(dueDate);
  const what = kind === "decision" ? "Decyzja" : "Ocena planu";
  if (left > 0) {
    const verb = kind === "decision" ? "wygasa" : "do";
    return `${what} ${verb} ${date} (za ${days(left)})`;
  }
  if (left === 0) {
    return kind === "decision" ? `${what} wygasa dziś (${date})` : `${what}: termin mija dziś (${date})`;
  }
  const verb = kind === "decision" ? "wygasła" : "minęła";
  return `${what} ${verb} ${date} (${days(-left)} temu)`;
}

/** The calendar month before `date`, kept inside that month as Postgres does: 31.03 → 28.02. */
export function monthBefore(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  const previous = new Date(Date.UTC(year, month - 2, Math.min(day, last)));
  return previous.toISOString().slice(0, 10);
}

export interface DueDeadline extends ReminderLine {
  participantId: string;
}

/**
 * The decision ends and plan evaluations that need the admin on `today`: from one calendar month
 * before the date (when the job's first reminder goes out) and every date already past. Read from
 * the dates themselves, so a date entered today shows at once instead of after the job's next run.
 * Earliest first.
 */
export function dueDeadlines(participants: Participant[], today: string): DueDeadline[] {
  const lines = participants.flatMap((p) => {
    if (p.archivedAt || !p.deadlines) return [];
    const dates: [ReminderKind, string | null][] = [
      ["decision", p.deadlines.decisionEnd],
      ["plan_evaluation", p.deadlines.planEvaluationDue],
    ];
    return dates.flatMap(([kind, dueDate]) =>
      dueDate && today >= monthBefore(dueDate)
        ? [{ participantId: p.id, firstName: p.firstName, lastName: p.lastName, kind, dueDate }]
        : [],
    );
  });
  return sortReminders(lines);
}

/** Earliest date first, so what has already passed leads. */
export function sortReminders<T extends ReminderLine>(lines: T[]) {
  return [...lines].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      collator.compare(a.lastName, b.lastName) ||
      collator.compare(a.firstName, b.firstName),
  );
}

/** The one email for a run: every newly due reminder, nothing else. */
export function buildDigest(lines: ReminderLine[], today: string) {
  const count = lines.length;
  const subject = `ŚDS: ${count} ${plural(count, "przypomnienie", "przypomnienia", "przypomnień")} o terminach`;
  const body = sortReminders(lines).map(
    (line) => `- ${line.firstName} ${line.lastName}: ${reminderLabel(line.kind, line.dueDate, today)}`,
  );
  const text = [
    "Dzień dobry,",
    "",
    "te terminy wymagają Twojej uwagi:",
    "",
    ...body,
    "",
    "Po wpisaniu nowej daty w karcie uczestnika przypomnienia zaczną się od nowa.",
  ].join("\n");
  const html = renderEmail({
    tone: "reminder",
    title: `⏰ ${count} ${plural(count, "przypomnienie", "przypomnienia", "przypomnień")} o terminach`,
    preheader: `${count} ${plural(count, "termin wymaga", "terminy wymagają", "terminów wymaga")} Twojej uwagi.`,
    content: [
      paragraph("Dzień dobry,"),
      paragraph("te terminy wymagają Twojej uwagi:"),
      reminderRows(sortReminders(lines), today),
      paragraph("Po wpisaniu nowej daty w karcie uczestnika przypomnienia zaczną się od nowa."),
    ].join("\n"),
  });
  return { subject, text, html };
}

/** One card per deadline: red once the date has passed, amber while it is still ahead. */
function reminderRows(lines: ReminderLine[], today: string) {
  return lines
    .map((line) => {
      const left = daysUntil(line.dueDate, today);
      const [bg, edge, ink] = left < 0 ? ["#f8e6e4", "#a3221b", "#7d1913"] : ["#fbefd9", "#b8741a", "#7a4f00"];
      const icon = line.kind === "decision" ? "📄" : "📝";
      return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 10px;background:${bg};border-left:4px solid ${edge};border-radius:12px;"><tr>
<td style="padding:12px 16px;font-size:16px;line-height:1.45;color:#1c2a23;"><strong>${icon}&nbsp; ${escapeHtml(line.firstName)} ${escapeHtml(line.lastName)}</strong><br>
<span style="font-size:14px;color:${ink};">${escapeHtml(reminderLabel(line.kind, line.dueDate, today))}</span></td>
</tr></table>`;
    })
    .join("\n");
}

/** True when the last run is older than RUN_STALE_HOURS (or there has been none). */
export function runIsStale(lastRunAt: string | null, now = new Date()) {
  if (!lastRunAt) return true;
  return now.getTime() - Date.parse(lastRunAt) > RUN_STALE_HOURS * 3_600_000;
}
