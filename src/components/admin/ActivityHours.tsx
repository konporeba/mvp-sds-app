import React, { useState } from "react";
import { Check, CircleAlert, Copy, Pencil, Plus, Trash2, Type, X } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { SelectField } from "@/components/forms/SelectField";
import { ServerError } from "@/components/forms/ServerError";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { useSubmitting } from "@/components/hooks/useSubmitting";
import { TimePicker } from "@/components/ui/time-picker";
import { ALL_WORKSHOPS_LABEL, WEEKDAYS, formatRange, slotLabel, slotsForDay } from "@/lib/activity-hours";
import { plural } from "@/lib/plural";
import { PLACE_FACILITY, PLACE_WORKSHOPS, hoursSchema } from "@/lib/schemas/hours";
import { primaryButton } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { ROOM_KIND_LABELS, type ActivitySlot, type RoomKind } from "@/types";

interface Props {
  /** Every slot of the week. */
  slots: ActivitySlot[];
  /** Active rooms a slot can be for. */
  rooms: { id: string; name: string; kind: RoomKind }[];
  /** The weekday tab to open on (1–5). */
  initialDay: number;
  /** What was typed in a save that failed: the form opens again with it. */
  initial?: Partial<Record<string, string>>;
  serverError?: string | null;
}

type Field = "days" | "startTime" | "endTime" | "place" | "title";
type Values = Omit<Record<Field, string>, "days"> & { days: number[] };
type Errors = Partial<Record<Field, string>>;

const KIND_ORDER: RoomKind[] = ["general", "workshop", "specialist", "outside"];

const secondaryButton =
  "bg-input-bg border-input hover:bg-nav-active focus-visible:ring-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40";
const iconButton =
  "text-muted-foreground hover:bg-nav-active hover:text-foreground focus-visible:ring-ring flex size-11 shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:ring-2 focus-visible:outline-none";
const dayChip =
  "has-[:focus-visible]:ring-ring flex min-h-11 min-w-12 cursor-pointer items-center justify-center rounded-sm border px-3 text-sm font-semibold transition-colors select-none has-[:focus-visible]:ring-2";

function placeOf(slot: ActivitySlot) {
  if (slot.scope === "facility") return PLACE_FACILITY;
  if (slot.scope === "workshops") return PLACE_WORKSHOPS;
  return slot.room?.id ?? "";
}

/** The second line of a row: who the slot is for, when the name alone does not say it. */
function placeText(slot: ActivitySlot) {
  if (slot.scope === "facility") return "Cała placówka";
  if (slot.scope === "workshops") return "Wszystkie pracownie · każda grupa w swojej";
  if (!slot.room) return "";
  const where = slot.title ? slot.room.name : ROOM_KIND_LABELS[slot.room.kind];
  return slot.room.archived ? `${where} · zarchiwizowana, nie widać jej w planie dnia` : where;
}

function emptyValues(day: number): Values {
  return { days: [day], startTime: "", endTime: "", place: PLACE_WORKSHOPS, title: "" };
}

/** The admin's "Godziny zajęć": a tab per weekday, its slots, and one form to add or change them. */
export default function ActivityHours({ slots, rooms, initialDay, initial, serverError }: Props) {
  const failedEdit = initial?.editing ?? "";
  const [day, setDay] = useState(initialDay);
  const [formOpen, setFormOpen] = useState(Boolean(serverError && initial));
  const [copyOpen, setCopyOpen] = useState(false);
  const [editing, setEditing] = useState<ActivitySlot | null>(() => slots.find((s) => s.id === failedEdit) ?? null);
  const [values, setValues] = useState<Values>(() =>
    initial
      ? {
          days: (initial.days ?? "").split(",").filter(Boolean).map(Number),
          startTime: initial.startTime ?? "",
          endTime: initial.endTime ?? "",
          place: initial.place ?? PLACE_WORKSHOPS,
          title: initial.title ?? "",
        }
      : emptyValues(initialDay),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [shownError, setShownError] = useState(serverError ?? null);
  const [submitting, setSubmitting] = useSubmitting();

  const daySlots = slotsForDay(slots, day).concat(
    // Slots of archived rooms stay listed for the admin (last), so they can be removed.
    slots.filter((s) => s.weekday === day && s.room?.archived),
  );
  const countFor = (d: number) => slots.filter((s) => s.weekday === d).length;
  const dayName = WEEKDAYS.find((w) => w.day === day)?.long ?? "";

  const placeOptions = [
    { value: PLACE_WORKSHOPS, label: "Wszystkie pracownie (każda grupa w swojej)" },
    { value: PLACE_FACILITY, label: "Cała placówka (np. obiad, przerwa)" },
    ...KIND_ORDER.flatMap((kind) =>
      rooms
        .filter((r) => r.kind === kind)
        .map((r) => ({ value: r.id, label: kind === "workshop" ? r.name : `${r.name} · ${ROOM_KIND_LABELS[kind]}` })),
    ),
  ];
  const titlePlaceholder =
    values.place === PLACE_FACILITY
      ? "np. Obiad"
      : values.place === PLACE_WORKSHOPS
        ? ALL_WORKSHOPS_LABEL
        : (rooms.find((r) => r.id === values.place)?.name ?? "");

  const set = (field: Exclude<Field, "days">) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  function openAdd() {
    setEditing(null);
    setValues(emptyValues(day));
    setErrors({});
    setShownError(null);
    setCopyOpen(false);
    setFormOpen(true);
  }

  function openEdit(slot: ActivitySlot) {
    setEditing(slot);
    setValues({
      days: [slot.weekday],
      startTime: slot.startsAt,
      endTime: slot.endsAt,
      place: placeOf(slot),
      title: slot.title ?? "",
    });
    setErrors({});
    setShownError(null);
    setCopyOpen(false);
    setFormOpen(true);
    requestAnimationFrame(() => document.getElementById("hours-form")?.scrollIntoView({ block: "nearest" }));
  }

  function toggleDay(d: number) {
    setValues((prev) => {
      if (editing) return { ...prev, days: [d] };
      const days = prev.days.includes(d) ? prev.days.filter((x) => x !== d) : [...prev.days, d].sort();
      return { ...prev, days };
    });
    if (errors.days) setErrors((prev) => ({ ...prev, days: undefined }));
  }

  function validate() {
    const next: Errors = {};
    const parsed = hoursSchema.safeParse({ ...values, days: values.days.map(String) });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Field;
        next[field] ??= issue.message;
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    if (submitting || !validate()) {
      e.preventDefault();
      return;
    }
    setSubmitting(true);
  }

  const timeError = errors.startTime ?? errors.endTime;

  return (
    <div className="flex flex-col gap-3">
      <div
        role="tablist"
        aria-label="Dzień tygodnia"
        className="bg-muted flex gap-1 overflow-x-auto rounded-[14px] p-1"
      >
        {WEEKDAYS.map((w) => {
          const selected = w.day === day;
          const count = countFor(w.day);
          return (
            <button
              key={w.day}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={`${w.long}: ${count} ${plural(count, "godziny zajęć", "godziny zajęć", "godzin zajęć")}`}
              onClick={() => {
                setDay(w.day);
                setCopyOpen(false);
                if (!editing && formOpen) setValues((prev) => ({ ...prev, days: [w.day] }));
              }}
              className={cn(
                "focus-visible:ring-ring flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none",
                selected ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="sm:hidden">{w.short}</span>
              <span className="hidden sm:inline">{w.long}</span>
              {count > 0 && (
                <span className="bg-accent text-accent-foreground rounded-full px-1.5 text-[11px] tabular-nums">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {daySlots.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-5 text-center text-sm">
          {dayName}: brak godzin zajęć.
        </p>
      ) : (
        <ul className="divide-border flex flex-col divide-y rounded-xl border" aria-label={`${dayName}: godziny zajęć`}>
          {daySlots.map((slot) => (
            <li
              key={slot.id}
              className={cn(
                "flex items-center gap-3 py-1.5 pr-1.5 pl-3.5",
                editing?.id === slot.id && formOpen && "bg-accent/60",
                slot.room?.archived && "opacity-60",
              )}
            >
              <span className="w-[6.5rem] shrink-0 text-sm font-semibold tabular-nums">{formatRange(slot)}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[14.5px] font-semibold">{slotLabel(slot)}</span>
                <span className="text-muted-foreground truncate text-xs">{placeText(slot)}</span>
              </span>
              <button
                type="button"
                aria-label={`Edytuj: ${slotLabel(slot)} ${formatRange(slot)}`}
                onClick={() => {
                  openEdit(slot);
                }}
                className={iconButton}
              >
                <Pencil className="size-4" aria-hidden="true" />
              </button>
              <form
                method="POST"
                action={`/api/admin/schedule/hours/${slot.id}/delete`}
                onSubmit={(e) => {
                  if (!window.confirm(`Usunąć „${slotLabel(slot)}” ${formatRange(slot)} (${dayName.toLowerCase()})?`)) {
                    e.preventDefault();
                  }
                }}
              >
                <input type="hidden" name="view" value={day} />
                <button
                  type="submit"
                  aria-label={`Usuń: ${slotLabel(slot)} ${formatRange(slot)}`}
                  className={cn(iconButton, "hover:text-danger")}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      {!formOpen && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={openAdd} className={cn(primaryButton, "text-sm")}>
            <Plus className="size-[18px]" aria-hidden="true" />
            Dodaj godziny
          </button>
          {daySlots.length > 0 && (
            <button
              type="button"
              aria-expanded={copyOpen}
              onClick={() => {
                setCopyOpen((open) => !open);
              }}
              className={secondaryButton}
            >
              <Copy className="size-4" aria-hidden="true" />
              Kopiuj {dayName.toLowerCase()} na inne dni
            </button>
          )}
        </div>
      )}

      {copyOpen && !formOpen && <CopyDay day={day} dayName={dayName} countFor={countFor} />}

      {formOpen && (
        <form
          id="hours-form"
          method="POST"
          action={editing ? `/api/admin/schedule/hours/${editing.id}` : "/api/admin/schedule/hours"}
          onSubmit={handleSubmit}
          noValidate
          className="bg-input-bg/50 flex scroll-mt-6 flex-col gap-4 rounded-2xl border p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-bold">{editing ? "Zmień godziny" : "Nowe godziny"}</h3>
            <button
              type="button"
              aria-label="Zamknij formularz"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              className={iconButton}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <input type="hidden" name="view" value={day} />
          <input type="hidden" name="editing" value={editing?.id ?? ""} />

          <div role="group" aria-labelledby="hours-days-label" className="flex flex-col gap-1.5">
            <span id="hours-days-label" className="text-label text-[13px] font-semibold">
              {editing ? "Dzień" : "Dni"}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((w) => {
                const checked = values.days.includes(w.day);
                return (
                  <label
                    key={w.day}
                    title={w.long}
                    className={cn(
                      dayChip,
                      checked ? "border-primary bg-accent text-accent-foreground" : "border-input bg-input-bg",
                    )}
                  >
                    <input
                      type={editing ? "radio" : "checkbox"}
                      name="days"
                      value={w.day}
                      checked={checked}
                      onChange={() => {
                        toggleDay(w.day);
                      }}
                      className="sr-only"
                    />
                    <span aria-hidden="true">{w.short}</span>
                    <span className="sr-only">{w.long}</span>
                  </label>
                );
              })}
            </div>
            {errors.days ? (
              <p className="text-danger flex items-center gap-1 text-xs font-medium" role="alert">
                <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                {errors.days}
              </p>
            ) : (
              !editing && (
                <p className="text-muted-foreground text-xs">
                  Zaznacz kilka dni, żeby dodać te same godziny na każdy z nich.
                </p>
              )
            )}
          </div>

          <div role="group" aria-labelledby="hours-time-label" className="flex flex-col gap-1.5">
            <span id="hours-time-label" className="text-label text-[13px] font-semibold">
              Godzina
            </span>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
              <TimePicker
                id="hours-start"
                name="startTime"
                aria-label="Od godziny"
                value={values.startTime}
                onChange={set("startTime")}
                invalid={Boolean(errors.startTime)}
              />
              <span className="text-muted-foreground" aria-hidden="true">
                –
              </span>
              <TimePicker
                id="hours-end"
                name="endTime"
                aria-label="Do godziny"
                value={values.endTime}
                onChange={set("endTime")}
                invalid={Boolean(errors.endTime)}
              />
            </div>
            {timeError && (
              <p className="text-danger flex items-center gap-1 text-xs font-medium" role="alert">
                <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                {timeError}
              </p>
            )}
          </div>

          <SelectField
            id="hours-place"
            name="place"
            label="Dla kogo"
            value={values.place}
            onChange={set("place")}
            options={placeOptions}
            error={errors.place}
            hint={
              <p className="text-muted-foreground text-xs">
                „Wszystkie pracownie” pokaże te godziny w każdej pracowni. Sala, specjalista lub zajęcia poza ŚDS —
                tylko tam.
              </p>
            }
          />

          <FormField
            id="hours-title"
            name="title"
            label={values.place === PLACE_FACILITY ? "Nazwa" : "Nazwa (opcjonalnie)"}
            value={values.title}
            onChange={set("title")}
            placeholder={titlePlaceholder}
            autoComplete="off"
            error={errors.title}
            icon={<Type />}
            hint={
              values.place !== PLACE_FACILITY && (
                <p className="text-muted-foreground text-xs">Bez nazwy plan dnia pokaże „{titlePlaceholder}”.</p>
              )
            }
          />

          <ServerError message={shownError} />

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              className={secondaryButton}
            >
              Anuluj
            </button>
            <SubmitButton pending={submitting} pendingText="Zapisywanie…" icon={<Check className="size-[18px]" />}>
              {editing
                ? "Zapisz zmiany"
                : values.days.length > 1
                  ? `Dodaj na ${values.days.length} ${plural(values.days.length, "dzień", "dni", "dni")}`
                  : "Dodaj"}
            </SubmitButton>
          </div>
        </form>
      )}
    </div>
  );
}

/** "Kopiuj … na inne dni": the chosen days get this day's hours instead of their own. */
function CopyDay({ day, dayName, countFor }: { day: number; dayName: string; countFor: (day: number) => number }) {
  const [targets, setTargets] = useState<number[]>([]);
  const [submitting, setSubmitting] = useSubmitting();
  const replaced = targets.filter((d) => countFor(d) > 0);

  function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    const names = replaced.map((d) => WEEKDAYS.find((w) => w.day === d)?.long.toLowerCase()).join(", ");
    const confirmed =
      replaced.length === 0 || window.confirm(`Godziny w dniach: ${names} zostaną zastąpione. Kontynuować?`);
    if (submitting || targets.length === 0 || !confirmed) {
      e.preventDefault();
      return;
    }
    setSubmitting(true);
  }

  return (
    <form
      method="POST"
      action="/api/admin/schedule/hours/copy"
      onSubmit={handleSubmit}
      className="bg-input-bg/50 flex flex-col gap-3 rounded-2xl border p-4"
    >
      <input type="hidden" name="source" value={day} />
      <div role="group" aria-labelledby="copy-days-label" className="flex flex-col gap-1.5">
        <span id="copy-days-label" className="text-label text-[13px] font-semibold">
          Skopiuj godziny z dnia {dayName.toLowerCase()} na:
        </span>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.filter((w) => w.day !== day).map((w) => {
            const checked = targets.includes(w.day);
            return (
              <label
                key={w.day}
                title={w.long}
                className={cn(
                  dayChip,
                  checked ? "border-primary bg-accent text-accent-foreground" : "border-input bg-input-bg",
                )}
              >
                <input
                  type="checkbox"
                  name="targets"
                  value={w.day}
                  checked={checked}
                  onChange={() => {
                    setTargets((prev) => (prev.includes(w.day) ? prev.filter((d) => d !== w.day) : [...prev, w.day]));
                  }}
                  className="sr-only"
                />
                <span aria-hidden="true">{w.short}</span>
                <span className="sr-only">{w.long}</span>
              </label>
            );
          })}
        </div>
        <p className="text-muted-foreground text-xs">
          {replaced.length > 0
            ? "Wybrane dni mają już godziny — zostaną zastąpione."
            : "Wybrane dni dostaną dokładnie takie same godziny."}
        </p>
      </div>
      <div>
        <SubmitButton pending={submitting} pendingText="Kopiowanie…" icon={<Copy className="size-4" />}>
          Kopiuj
        </SubmitButton>
      </div>
    </form>
  );
}
