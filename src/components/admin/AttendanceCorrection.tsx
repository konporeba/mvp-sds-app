import { Check } from "lucide-react";
import { useState } from "react";
import AbsenceMenu, { ABSENCE_STYLES, AbsenceIcon, absenceText } from "@/components/attendance/AbsenceMenu";
import MarkRemaining from "@/components/attendance/MarkRemaining";
import { remainingToMark } from "@/lib/attendance-hub";
import { plural } from "@/lib/plural";
import { showToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AbsenceReason, AttendanceStatus, CorrectionDay, CorrectionRow } from "@/types";

// The admin's correction of a past day (/admin/attendance/day). Every change is sent straight to
// /api/admin/attendance, which answers with the day as stored: there is no offline queue here,
// so a failed save leaves the row as it was and says so.

interface Props {
  initial: CorrectionDay;
}

interface Correction {
  participantId: string;
  status: AttendanceStatus | null;
  absenceReason?: AbsenceReason | null;
}

interface SaveResponse {
  error?: string;
  results?: { participantId: string; ok: boolean; message?: string }[];
  day?: CorrectionDay | null;
}

const OFFLINE = "Brak połączenia. Zmiana nie została zapisana.";
const SAVE_FAILED = "Nie udało się zapisać. Spróbuj ponownie.";
const SESSION_ENDED = "Sesja wygasła. Zaloguj się ponownie.";

const markedTime = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const toggleBase =
  "flex h-11 w-11 items-center justify-center rounded-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

function statusOf(row: CorrectionRow) {
  if (row.mark?.status === "absent") {
    const reason = row.mark.absenceReason;
    return { text: absenceText(reason), tone: reason ? ABSENCE_STYLES[reason].tone : "text-muted-foreground" };
  }
  if (row.mark?.status === "present") return { text: "Obecny", tone: "text-success" };
  return { text: "Do sprawdzenia", tone: "text-warning" };
}

function placeOf(row: CorrectionRow) {
  if (row.archived) return "Zarchiwizowany";
  return row.workshop?.name ?? "Brak pracowni w planie";
}

function markedLine(row: CorrectionRow) {
  if (!row.mark) return null;
  const when = markedTime.format(new Date(row.mark.markedAt));
  return row.markedBy ? `Oznaczył(a): ${row.markedBy}, ${when}` : `Oznaczono ${when}`;
}

function marked(count: number) {
  return `${count} ${plural(count, "osobę", "osoby", "osób")}`;
}

export default function AttendanceCorrection({ initial }: Props) {
  const [data, setData] = useState(initial);
  const [pending, setPending] = useState<string[]>([]);
  const rows = data.groups.flatMap((g) => g.participants);
  const active = rows.filter((r) => !r.archived);
  const present = rows.filter((r) => r.mark?.status === "present").length;
  const absent = rows.filter((r) => r.mark?.status === "absent").length;
  const unmarked = active.filter((r) => r.mark === null).length;
  const remaining = data.editable ? remainingToMark(active.map((r) => ({ ...r, away: null }))) : [];

  async function reload() {
    const response = await fetch(`/api/admin/attendance?day=${encodeURIComponent(data.day)}`);
    if (response.ok) setData((await response.json()) as CorrectionDay);
  }

  async function save(corrections: Correction[]) {
    const ids = corrections.map((c) => c.participantId);
    setPending((current) => [...current, ...ids]);
    try {
      const response = await fetch("/api/admin/attendance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ day: data.day, marks: corrections }),
      });
      const body = (await response.json().catch(() => null)) as SaveResponse | null;
      if (response.status === 401 || response.status === 403) {
        showToast({ tone: "error", text: SESSION_ENDED });
        return;
      }
      if (!response.ok) {
        showToast({ tone: "error", text: body?.error ?? SAVE_FAILED });
        return;
      }
      if (body?.day) setData(body.day);
      else await reload();
      const refused = body?.results?.filter((r) => !r.ok) ?? [];
      if (refused.length > 0) {
        showToast({
          tone: "error",
          text: `Nie zapisano dla: ${marked(refused.length)}. ${refused[0].message ?? SAVE_FAILED}`,
        });
      } else if (corrections.length > 1) {
        showToast({ tone: "success", text: `Oznaczono jako obecne: ${marked(corrections.length)}.` });
      }
    } catch {
      showToast({ tone: "error", text: OFFLINE });
    } finally {
      setPending((current) => current.filter((id) => !ids.includes(id)));
    }
  }

  function renderRow(row: CorrectionRow) {
    const name = `${row.firstName} ${row.lastName}`;
    const status = statusOf(row);
    const isPresent = row.mark?.status === "present";
    const isAbsent = row.mark?.status === "absent";
    const disabled = !data.editable || row.archived || !row.workshop || pending.includes(row.id);
    const line = markedLine(row);
    return (
      <li key={row.id} className="glass flex items-center gap-2 rounded-xl py-2 pr-2 pl-3 sm:gap-3">
        <span className={cn("flex min-w-0 flex-1 flex-col gap-0.5", row.archived && "opacity-60")}>
          <span className="line-clamp-2 text-[14.5px] leading-snug font-semibold break-words">{name}</span>
          <span className={cn("flex min-w-0 items-center gap-1.5 text-xs", status.tone)}>
            {isAbsent && row.mark?.absenceReason ? (
              <AbsenceIcon reason={row.mark.absenceReason} className="-mx-0.5 size-3" />
            ) : (
              <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
            )}
            <span className="truncate">
              {status.text} · {placeOf(row)}
            </span>
          </span>
          {line && <span className="text-muted-foreground truncate text-[11px]">{line}</span>}
        </span>
        <div className="bg-muted flex shrink-0 gap-0.5 rounded-[14px] p-[3px]">
          <button
            type="button"
            aria-label={`Obecny: ${name}`}
            aria-pressed={isPresent}
            disabled={disabled}
            onClick={() => void save([{ participantId: row.id, status: isPresent ? null : "present" }])}
            className={cn(toggleBase, isPresent ? "bg-grad" : "text-muted-foreground")}
          >
            <Check className="size-[18px]" strokeWidth={2.25} aria-hidden="true" />
          </button>
          <AbsenceMenu
            name={name}
            current={isAbsent ? (row.mark?.absenceReason ?? null) : undefined}
            disabled={disabled}
            onPick={(reason) =>
              void save([{ participantId: row.id, status: reason ? "absent" : null, absenceReason: reason }])
            }
            className={cn(
              toggleBase,
              isAbsent ? "bg-foreground text-background" : "text-muted-foreground",
              "data-[state=open]:ring-ring data-[state=open]:ring-2",
            )}
          />
        </div>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <section
        className="glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-4"
        aria-label="Podsumowanie dnia"
      >
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">Obecni</dt>
            <dd className="text-success font-semibold tabular-nums">{present}</dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">Nieobecni</dt>
            <dd className="font-semibold tabular-nums">{absent}</dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">Do sprawdzenia</dt>
            <dd className={cn("font-semibold tabular-nums", unmarked > 0 && "text-warning")}>{unmarked}</dd>
          </div>
        </dl>
        <MarkRemaining
          count={remaining.length}
          disabled={remaining.some((r) => pending.includes(r.id))}
          onConfirm={() => void save(remaining.map((r) => ({ participantId: r.id, status: "present" })))}
        />
      </section>

      {rows.length === 0 && (
        <p className="glass text-muted-foreground rounded-3xl p-5 text-sm">Brak uczestników do pokazania.</p>
      )}

      {data.groups.map((group) => (
        <section
          key={group.groupId ?? "none"}
          aria-label={group.groupName ?? "Bez grupy"}
          className="flex flex-col gap-2"
        >
          <h3 className="text-label px-1 text-[13px] font-semibold">{group.groupName ?? "Bez grupy"}</h3>
          <ul className="flex flex-col gap-2">{group.participants.map(renderRow)}</ul>
        </section>
      ))}
    </div>
  );
}
