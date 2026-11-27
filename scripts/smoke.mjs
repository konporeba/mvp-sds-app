// Smoke test: proves the built app, the Cloudflare adapter, the sign-up lock-down and the role guard work together.
// No dependencies beyond @supabase/supabase-js, which only the Realtime step uses (to open a real socket). Run against a live server (dev or preview) backed by local or cloud Supabase:
//   BASE_URL=http://localhost:4321 npm run smoke
// Needs SUPABASE_URL, SUPABASE_KEY (anon) and SUPABASE_SERVICE_ROLE_KEY, read from .env or the environment.
// The service-role key creates the throwaway test users; they and any rooms, groups and participants the run
// created are deleted again at the end. The schedule steps append their own workshops to the rotation plan and
// remove them afterwards, restoring the current week, so an existing plan is left as it was. The account steps read the emailed password from the stack's Mailpit (MAILPIT_URL,
// default http://127.0.0.1:54324), so the app under test must send email there (EMAIL_TRANSPORT=mailpit).
// The move steps open a Realtime socket, so the stack must run Realtime (it does in CI and by default locally).
//
// SMOKE_MODE=read-only runs only the anonymous steps (redirects, sign-up lock-down, input validation). It needs
// just SUPABASE_URL and SUPABASE_KEY and creates no users, so CI can run it against production after each deploy.

import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { setTimeout as sleep } from "node:timers/promises";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4321";
const READ_ONLY = process.env.SMOKE_MODE === "read-only";
const { SUPABASE_URL, SUPABASE_KEY } = process.env;
const SUPABASE_SERVICE_ROLE_KEY = READ_ONLY ? undefined : process.env.SUPABASE_SERVICE_ROLE_KEY;
const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
if (!SUPABASE_URL || !SUPABASE_KEY || (!READ_ONLY && !SUPABASE_SERVICE_ROLE_KEY)) {
  console.error(
    READ_ONLY
      ? "smoke: SUPABASE_URL and SUPABASE_KEY must be set (in .env or the environment)"
      : "smoke: SUPABASE_URL, SUPABASE_KEY and SUPABASE_SERVICE_ROLE_KEY must be set (in .env or the environment)",
  );
  process.exit(1);
}

const runId = Date.now();
// Random per run: a run killed before cleanup must not leave accounts with a known password.
const password = `Smoke-${randomUUID()}-1a!`;
const createdUserIds = [];
const createdRoomIds = [];
const createdParticipantIds = [];
const createdMailIds = [];
const createdGroupIds = [];
// The plan is shared state: smoke only appends its own columns and restores the current week.
const createdRotationRoomIds = [];
let originalRotationState = null;

// One cookie jar per signed-in persona.
function session() {
  const jar = new Map();

  function storeCookies(response) {
    for (const raw of response.headers.getSetCookie()) {
      const [pair, ...attrs] = raw.split(";");
      const [name, ...rest] = pair.split("=");
      const expired = attrs.some((a) => /max-age=0/i.test(a.trim()));
      if (expired) jar.delete(name.trim());
      else jar.set(name.trim(), rest.join("="));
    }
  }

  return async function request(path, { method = "GET", form, json } = {}) {
    const response = await fetch(BASE_URL + path, {
      method,
      redirect: "manual",
      headers: {
        Cookie: [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
        Origin: BASE_URL,
        ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(json ? { "Content-Type": "application/json" } : {}),
      },
      body: json ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : undefined,
    });
    storeCookies(response);
    const body = await response.text();
    return {
      status: response.status,
      location: response.headers.get("location") ?? "",
      flash: readFlash(response),
      body,
      data: parseJson(body),
    };
  };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// The admin pages' one-shot outcome cookie (src/lib/flash.ts), if this response set one.
function readFlash(response) {
  const raw = response.headers.getSetCookie().find((cookie) => cookie.startsWith("sds_flash="));
  const value = raw?.split(";")[0].slice("sds_flash=".length);
  if (!value) return null;
  try {
    return JSON.parse(decodeURIComponent(value));
  } catch {
    return null;
  }
}

// Admin redirects keep personal data out of the URL: a bare path, with the outcome in the flash cookie.
function noticed(path) {
  return {
    status: 302,
    location: path,
    check: (r) => r.location === path && Boolean(r.flash?.notice),
    label: `302 ${path} with a notice`,
  };
}

function refused(path) {
  return {
    status: 302,
    location: path,
    check: (r) => r.location === path && Boolean(r.flash?.error),
    label: `302 ${path} with an error`,
  };
}

// `token` signs the request as a user (their access token) instead of with the key itself.
async function supabaseRequest(path, { method = "GET", body, key = SUPABASE_SERVICE_ROLE_KEY, token } = {}) {
  const response = await fetch(SUPABASE_URL + path, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token ?? key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, location: "", data: text ? JSON.parse(text) : null };
}

async function createUser(label) {
  const email = `smoke-${label}-${runId}@example.com`;
  const result = await supabaseRequest("/auth/v1/admin/users", {
    method: "POST",
    body: { email, password, email_confirm: true },
  });
  if (result.data?.id) createdUserIds.push(result.data.id);
  return { ...result, email, id: result.data?.id };
}

// The account email for `to` (with `subject`, when given), once it reaches Mailpit: its id and the password in it. Null if it never arrives.
async function readAccountEmail(to, subject) {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const query = encodeURIComponent(subject ? `to:"${to}" subject:"${subject}"` : `to:"${to}"`);
      const search = await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json();
      const id = search.messages?.[0]?.ID;
      if (id) {
        const message = await (await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)).json();
        // Mailpit returns the text with CRLF line endings.
        const match = /Hasło: (\S+)/.exec(message.Text?.replaceAll("\r", "") ?? "");
        return { id, password: match?.[1] ?? null };
      }
    } catch {
      // Mailpit not reachable (yet): retry, then report the email as missing.
    }
    await sleep(250);
  }
  return null;
}

let failed = 0;

async function step(name, run, expected) {
  const actual = await run();
  const statusOk =
    typeof expected.status === "function" ? expected.status(actual.status) : actual.status === expected.status;
  const ok =
    statusOk &&
    (expected.location === undefined || actual.location.startsWith(expected.location)) &&
    (expected.check === undefined || expected.check(actual));
  const flash = actual.flash ? `  [${actual.flash.notice ?? actual.flash.error ?? ""}]` : "";
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  -> ${actual.status} ${actual.location}${flash}`);
  if (!ok) {
    failed++;
    console.log(`      expected ${expected.label ?? expected.status} ${expected.location ?? ""}`);
  }
  return actual;
}

function skip(name, reason) {
  console.log(`SKIP  ${name}  (${reason})`);
}

const rejected = { status: (s) => s >= 400, label: ">= 400" };

// Days on the Warsaw calendar, as the app counts them ("YYYY-MM-DD").
function warsawToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(new Date());
}

function shiftDay(day, delta) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

const isoWeekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;

// The admin's late correction (/api/admin/attendance): the weekday before today is corrected and
// cleared again, "Pozostali obecni" (only unmarked) leaves the corrected mark alone, a Saturday is
// refused by the database, and a caregiver is refused by the guard. The smoke participant is
// dated back a week first: no day before a participant was added can be marked.
async function correctionSteps(admin, caregiver, participantId) {
  const today = warsawToday();
  let day = shiftDay(today, -1);
  while (isoWeekday(day) > 5) day = shiftDay(day, -1);
  const saturday = shiftDay(today, -((isoWeekday(today) + 1) % 7 || 7));
  const correction = (status, onDay = day) => ({
    method: "POST",
    json: { day: onDay, marks: [{ participantId, status, absenceReason: status === "absent" ? "sick" : null }] },
  });
  const markOn = (r) =>
    r.data?.groups?.flatMap((g) => g.participants).find((p) => p.id === participantId)?.mark ?? null;

  await step(
    "smoke participant was added a week ago",
    () =>
      supabaseRequest(`/rest/v1/participants?id=eq.${participantId}`, {
        method: "PATCH",
        body: { created_at: new Date(Date.now() - 7 * 86_400_000).toISOString() },
      }),
    { status: 200, check: (r) => r.data?.length === 1, label: "200 with one row" },
  );
  await step("admin corrects the previous weekday", () => admin("/api/admin/attendance", correction("absent")), {
    status: 200,
    check: (r) => r.data?.results?.[0]?.ok === true && markOn({ data: r.data.day })?.absenceReason === "sick",
    label: "200 with the absence stored",
  });
  await step("the corrected day shows the mark", () => admin(`/api/admin/attendance?day=${day}`), {
    status: 200,
    check: (r) => r.data?.editable === true && markOn(r)?.status === "absent",
    label: "200 editable with an absent mark",
  });
  await step(
    "Pozostali obecni leaves a marked participant as they are",
    () =>
      admin("/api/admin/attendance", {
        method: "POST",
        json: { day, marks: [{ participantId, status: "present" }], onlyUnmarked: true },
      }),
    {
      status: 422,
      check: (r) => r.data?.results?.[0]?.ok === false && markOn({ data: r.data.day })?.status === "absent",
      label: "422 with the absence kept",
    },
  );
  await step("admin clears the correction", () => admin("/api/admin/attendance", correction(null)), {
    status: 200,
    check: (r) => r.data?.results?.[0]?.ok === true && markOn({ data: r.data.day }) === null,
    label: "200 with no mark",
  });
  await step("a Saturday cannot be corrected", () => admin("/api/admin/attendance", correction("present", saturday)), {
    status: 422,
    check: (r) => typeof r.data?.error === "string",
    label: "422 JSON error",
  });
  await step(
    "a malformed correction is rejected",
    () => admin("/api/admin/attendance", { method: "POST", json: { day: "nope", marks: [] } }),
    { status: 400 },
  );
  await step("the correction screen renders for admin", () => admin(`/admin/attendance/day?date=${day}`), {
    status: 200,
    check: (r) => r.body.includes("Korekta obecności"),
    label: "200 with the correction screen",
  });
  await step("the month grid links the day", () => admin(`/admin/attendance?month=${day.slice(0, 7)}`), {
    status: 200,
    check: (r) => r.body.includes(`/admin/attendance/day?date=${day}`),
    label: "200 linking the day",
  });
  await step("correction API forbids a caregiver (GET)", () => caregiver(`/api/admin/attendance?day=${day}`), {
    status: 403,
  });
  await step(
    "correction API forbids a caregiver (POST)",
    () => caregiver("/api/admin/attendance", correction("present")),
    {
      status: 403,
    },
  );
  await step("correction screen redirects a caregiver", () => caregiver(`/admin/attendance/day?date=${day}`), {
    status: 302,
    location: "/dashboard",
  });
}

// Admin room management over HTTP: create, duplicate rejected, rename, archive, restore, delete.
async function roomSteps(admin) {
  const name = `Smoke Pracownia ${runId}`;
  await step("rooms page renders for admin", () => admin("/admin/rooms"), { status: 200 });
  await step(
    "admin creates a room",
    () => admin("/api/admin/rooms", { method: "POST", form: { name, kind: "workshop" } }),
    noticed("/admin/rooms"),
  );
  const lookup = await step(
    "find the created room",
    () => supabaseRequest(`/rest/v1/rooms?name=eq.${encodeURIComponent(name)}&select=id`),
    { status: 200 },
  );
  const id = lookup.data?.[0]?.id;
  if (!id) {
    failed++;
    console.log("FAIL  created room not found; skipping the remaining room steps");
    return;
  }
  createdRoomIds.push(id);

  await step(
    "duplicate room name in another case is rejected",
    () => admin("/api/admin/rooms", { method: "POST", form: { name: name.toLowerCase(), kind: "workshop" } }),
    refused("/admin/rooms"),
  );
  await step("room page renders for admin", () => admin(`/admin/rooms/${id}`), { status: 200 });
  await step(
    "admin renames a room",
    () =>
      admin(`/api/admin/rooms/${id}`, {
        method: "POST",
        form: { name: `Smoke Specjalista ${runId}`, kind: "specialist" },
      }),
    noticed("/admin/rooms"),
  );
  for (const action of ["archive", "restore", "delete"]) {
    await step(
      `admin can ${action} a room`,
      () => admin(`/api/admin/rooms/${id}/${action}`, { method: "POST" }),
      noticed("/admin/rooms"),
    );
  }
  await step("malformed room id is not found", () => admin("/api/admin/rooms/not-a-uuid/archive", { method: "POST" }), {
    status: 404,
  });
}

// Admin participant management over HTTP, and what a caregiver can read through the database API.
// Groups are at most 20 characters, so smoke names them by the run id's last digits.
async function createGroup(admin, label) {
  const name = `Smoke ${label} ${String(runId).slice(-6)}`;
  await step(
    `admin creates group ${label}`,
    () => admin("/api/admin/groups", { method: "POST", form: { name } }),
    noticed("/admin/groups"),
  );
  const group = await supabaseRequest(`/rest/v1/participant_groups?name=eq.${encodeURIComponent(name)}&select=id`);
  const id = group.data?.[0]?.id;
  if (id) createdGroupIds.push(id);
  return id;
}

async function participantSteps(admin, caregiverUser) {
  const groupId = await createGroup(admin, "U");

  const lastName = `Uczestnik ${runId}`;
  const form = {
    firstName: "Smoke",
    lastName,
    groupId: groupId ?? "",
    decisionKind: "three_months",
    decisionStart: "2026-10-01",
    decisionEnd: "2027-01-01",
    planEvaluationDue: "2027-03-01",
  };
  await step("participants page renders for admin", () => admin("/admin/participants"), { status: 200 });
  await step("new participant page renders for admin", () => admin("/admin/participants/new"), { status: 200 });
  await step(
    "admin creates a participant with deadlines",
    () => admin("/api/admin/participants", { method: "POST", form }),
    noticed("/admin/participants"),
  );
  const lookup = await step(
    "find the created participant",
    () => supabaseRequest(`/rest/v1/participants?last_name=eq.${encodeURIComponent(lastName)}&select=id`),
    { status: 200 },
  );
  const id = lookup.data?.[0]?.id;
  if (!id) {
    failed++;
    console.log("FAIL  created participant not found; skipping the remaining participant steps");
    return;
  }
  createdParticipantIds.push(id);

  await step(
    "decision ending before it starts is rejected",
    () =>
      admin("/api/admin/participants", {
        method: "POST",
        form: { ...form, lastName: `Błędny ${runId}`, decisionEnd: "2026-09-01" },
      }),
    refused("/admin/participants/new"),
  );
  await step("participant page renders for admin", () => admin(`/admin/participants/${id}`), { status: 200 });
  await step(
    "admin renews a participant's decision",
    () =>
      admin(`/api/admin/participants/${id}`, {
        method: "POST",
        form: { ...form, decisionKind: "one_year", decisionEnd: "2027-10-01" },
      }),
    noticed("/admin/participants"),
  );
  await step(
    "deadlines are saved with the participant",
    () => supabaseRequest(`/rest/v1/participant_deadlines?participant_id=eq.${id}&select=decision_kind,decision_end`),
    {
      status: 200,
      check: (r) => r.data?.[0]?.decision_kind === "one_year" && r.data[0].decision_end === "2027-10-01",
      label: "200 with the renewed decision",
    },
  );
  await step(
    "the participant's group is saved",
    () => supabaseRequest(`/rest/v1/participants?id=eq.${id}&select=group_id`),
    { status: 200, check: (r) => r.data?.[0]?.group_id === groupId, label: "200 with the chosen group" },
  );

  // The caregiver, through the database API with their own session: the participant yes, the dates no.
  const tokenResponse = await supabaseRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    key: SUPABASE_KEY,
    body: { email: caregiverUser.email, password },
  });
  const token = tokenResponse.data?.access_token;
  await step(
    "caregiver reads the active participant",
    () => supabaseRequest(`/rest/v1/participants?id=eq.${id}&select=id`, { key: SUPABASE_KEY, token }),
    { status: 200, check: (r) => r.data?.length === 1, label: "200 with 1 row" },
  );
  await step(
    "caregiver reads no deadlines",
    () =>
      supabaseRequest(`/rest/v1/participant_deadlines?participant_id=eq.${id}&select=participant_id`, {
        key: SUPABASE_KEY,
        token,
      }),
    { status: 200, check: (r) => Array.isArray(r.data) && r.data.length === 0, label: "200 with no rows" },
  );

  // Deadline reminders: a decision ending in 20 days is reminded at once; a new date restarts them.
  // The job itself runs in the Worker's cron; here its SQL functions run with the service key.
  const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const setDecisionEnd = (days) =>
    admin(`/api/admin/participants/${id}`, {
      method: "POST",
      form: { ...form, decisionKind: "one_year", decisionStart: inDays(days - 300), decisionEnd: inDays(days) },
    });
  const remindersOf = (token) =>
    supabaseRequest(`/rest/v1/open_deadline_reminders?participant_id=eq.${id}&select=stage,due_date`, {
      ...(token ? { key: SUPABASE_KEY, token } : {}),
    });
  await step("admin enters a decision ending in 20 days", () => setDecisionEnd(20), noticed("/admin/participants"));
  await step(
    "the reminder job creates the month reminder",
    () => supabaseRequest("/rest/v1/rpc/run_deadline_reminders", { method: "POST", body: {} }),
    { status: 200, check: (r) => Number(r.data) >= 1, label: "200 with at least one reminder created" },
  );
  await step("the reminder is open for the participant", () => remindersOf(), {
    status: 200,
    check: (r) => r.data?.length === 1 && r.data[0].stage === "month" && r.data[0].due_date === inDays(20),
    label: "200 with one month reminder",
  });
  await step("running the job again creates nothing for them", () => remindersOf(), {
    status: 200,
    check: (r) => r.data?.length === 1,
    label: "200 with still one reminder",
  });
  await step("the admin's dashboard names the participant", () => admin("/dashboard"), {
    status: 200,
    check: (r) => r.body.includes(lastName),
    label: `200 naming ${lastName}`,
  });
  await step("a caregiver reads no reminders", () => remindersOf(token), {
    status: 200,
    check: (r) => Array.isArray(r.data) && r.data.length === 0,
    label: "200 with no rows",
  });
  await step(
    "the pending email carries the participant",
    () => supabaseRequest("/rest/v1/rpc/pending_reminder_emails", { method: "POST", body: {} }),
    {
      status: 200,
      check: (r) => r.data?.some((row) => row.participant_id === id),
      label: "200 listing the participant",
    },
  );
  await step("admin renews the decision", () => setDecisionEnd(400), noticed("/admin/participants"));
  await step("the old reminder is closed", () => remindersOf(), {
    status: 200,
    check: (r) => Array.isArray(r.data) && r.data.length === 0,
    label: "200 with no open reminder",
  });
  await step("the dashboard no longer names the participant", () => admin("/dashboard"), {
    status: 200,
    check: (r) => !r.body.includes(lastName),
    label: `200 without ${lastName}`,
  });
  // Reminders keep their participant (on delete restrict): clear them before the delete step below.
  await supabaseRequest(`/rest/v1/deadline_reminders?participant_id=eq.${id}`, { method: "DELETE" });

  for (const action of ["archive", "restore", "delete"]) {
    await step(
      `admin can ${action} a participant`,
      () => admin(`/api/admin/participants/${id}/${action}`, { method: "POST" }),
      noticed("/admin/participants"),
    );
  }
  await step(
    "malformed participant id is not found",
    () => admin("/api/admin/participants/not-a-uuid/delete", { method: "POST" }),
    { status: 404 },
  );
}

// Admin account management over HTTP: create a caregiver, read the emailed password, sign in as them, edit.
async function accountSteps(admin) {
  await step("accounts page renders for admin", () => admin("/admin/accounts"), { status: 200 });
  await step("new account page renders for admin", () => admin("/admin/accounts/new"), { status: 200 });

  const roomName = `Smoke Konto ${runId}`;
  await step(
    "admin creates a workshop for the account",
    () => admin("/api/admin/rooms", { method: "POST", form: { name: roomName, kind: "workshop" } }),
    noticed("/admin/rooms"),
  );
  const room = await supabaseRequest(`/rest/v1/rooms?name=eq.${encodeURIComponent(roomName)}&select=id`);
  const roomId = room.data?.[0]?.id;
  if (!roomId) {
    failed++;
    console.log("FAIL  account workshop not found; skipping the remaining account steps");
    return;
  }
  createdRoomIds.push(roomId);

  const email = `smoke-account-${runId}@example.com`;
  const form = { firstName: "Smoke", lastName: `Opiekun ${runId}`, email, workshopRoomId: roomId };
  await step(
    "account without a workshop is rejected",
    () => admin("/api/admin/accounts", { method: "POST", form: { ...form, workshopRoomId: "" } }),
    refused("/admin/accounts/new"),
  );
  await step(
    "admin creates a caregiver account",
    () => admin("/api/admin/accounts", { method: "POST", form }),
    noticed("/admin/accounts"),
  );
  const lookup = await step(
    "find the created account",
    () => supabaseRequest(`/rest/v1/profiles?email=eq.${encodeURIComponent(email)}&select=id,workshop_room_id`),
    { status: 200, check: (r) => r.data?.[0]?.workshop_room_id === roomId, label: "200 with the chosen workshop" },
  );
  const id = lookup.data?.[0]?.id;
  if (!id) {
    failed++;
    console.log("FAIL  created account not found; skipping the remaining account steps");
    return;
  }
  createdUserIds.push(id);

  const mail = await step(
    "account email with a password arrives",
    async () => {
      const found = await readAccountEmail(email);
      if (found) createdMailIds.push(found.id);
      return { status: found?.password ? 200 : 404, location: "", password: found?.password };
    },
    { status: 200 },
  );
  if (!mail.password) return;

  const caregiver = session();
  await step(
    "new caregiver signs in with the emailed password",
    () => caregiver("/api/auth/signin", { method: "POST", form: { email, password: mail.password } }),
    { status: 302, location: "/workshop" },
  );
  await step("home sends the new caregiver to their workshop", () => caregiver("/"), {
    status: 302,
    location: "/workshop",
  });
  await step("attendance hub lists the caregiver's workshop", () => caregiver("/workshop"), {
    status: 200,
    check: (r) => r.body.includes(roomName) && r.body.includes(`/workshop/${roomId}`),
    label: `200 linking ${roomName}`,
  });
  await step("workshop attendance page shows the caregiver's workshop", () => caregiver(`/workshop/${roomId}`), {
    status: 200,
    check: (r) => r.body.includes(roomName),
    label: `200 naming ${roomName}`,
  });
  await step(
    "accounts API forbids caregiver",
    () => caregiver("/api/admin/accounts", { method: "POST", form: { ...form, email: `x-${email}` } }),
    { status: 403 },
  );

  await step("account page renders for admin", () => admin(`/admin/accounts/${id}`), { status: 200 });
  await step(
    "admin renames the caregiver",
    () => admin(`/api/admin/accounts/${id}`, { method: "POST", form: { ...form, firstName: "Zmieniony" } }),
    noticed("/admin/accounts"),
  );
  await step("the new name is saved", () => supabaseRequest(`/rest/v1/profiles?id=eq.${id}&select=first_name`), {
    status: 200,
    check: (r) => r.data?.[0]?.first_name === "Zmieniony",
    label: "200 with the new first name",
  });

  // Password reset: the old password and the old session stop working, the emailed one signs in.
  await step(
    "caregiver cannot reset a password",
    () => caregiver(`/api/admin/accounts/${id}/reset-password`, { method: "POST" }),
    { status: 403 },
  );
  await step(
    "malformed account id is not found on reset",
    () => admin("/api/admin/accounts/not-a-uuid/reset-password", { method: "POST" }),
    { status: 404 },
  );
  await step(
    "admin resets the caregiver's password",
    () => admin(`/api/admin/accounts/${id}/reset-password`, { method: "POST" }),
    noticed(`/admin/accounts/${id}`),
  );
  const reset = await step(
    "reset email with a new password arrives",
    async () => {
      const found = await readAccountEmail(email, "Nowe hasło do SDS");
      if (found) createdMailIds.push(found.id);
      return { status: found?.password ? 200 : 404, location: "", password: found?.password };
    },
    { status: 200, check: (r) => r.password !== mail.password, label: "200 with a different password" },
  );
  if (!reset.password) return;
  await step("the caregiver's old session is ended", () => caregiver("/workshop"), {
    status: 302,
    location: "/auth/signin",
  });
  await step(
    "the old password no longer signs in",
    () => session()("/api/auth/signin", { method: "POST", form: { email, password: mail.password } }),
    { status: 302, location: "/auth/signin" },
  );
  await step(
    "the new password signs in",
    () => session()("/api/auth/signin", { method: "POST", form: { email, password: reset.password } }),
    { status: 302, location: "/workshop" },
  );
}

// How long a move takes to reach a subscribed caregiver over Realtime. `ms` is null when no event arrives in time;
// `subscribed` is false when the socket never opened.
async function realtimeMoveLatency(email, trigger) {
  const client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error) return { subscribed: false, ms: null };
    let resolveEvent;
    // Events from earlier moves can still be in flight; only the one caused by `trigger` counts.
    let armed = false;
    const event = new Promise((resolve) => (resolveEvent = resolve));
    // Realtime reports "Subscribed to PostgreSQL" once the change stream itself is active, which on a
    // cold service takes seconds; "SUBSCRIBED" only says the channel joined.
    let streamReady;
    const ready = new Promise((resolve) => (streamReady = resolve));
    const channel = client
      .channel(`smoke-${runId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "participant_moves" }, () => {
        if (armed) resolveEvent(Date.now());
      })
      .on("system", {}, (payload) => {
        if (payload.extension === "postgres_changes" && payload.status === "ok") streamReady(true);
      });
    const opened = new Promise((resolve) => {
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") resolve(true);
      });
    });
    const subscribed = await Promise.race([opened, sleep(10_000, false, { ref: false })]);
    if (!subscribed) return { subscribed: false, ms: null };
    // If the message never comes, stop waiting after 15 s and let the latency check below report the failure.
    await Promise.race([ready, sleep(15_000, false, { ref: false })]);
    await sleep(200);
    armed = true;
    const startedAt = Date.now();
    await trigger();
    const receivedAt = await Promise.race([event, sleep(8_000, null, { ref: false })]);
    return { subscribed: true, ms: receivedAt === null ? null : receivedAt - startedAt };
  } finally {
    await client.removeAllChannels();
    await client.realtime.disconnect();
  }
}

// Moves over HTTP: away rows, visitors, the overview, returns, refusals, and the Realtime bound.
async function moveSteps(admin, caregiver, caregiverUser, { roomA, roomB, participantId, lastName }) {
  const specialists = [];
  for (const label of ["Wolny", "Archiwalny"]) {
    const name = `Smoke Specjalista ${label} ${runId}`;
    await step(
      `admin creates specialist room ${label}`,
      () => admin("/api/admin/rooms", { method: "POST", form: { name, kind: "specialist" } }),
      noticed("/admin/rooms"),
    );
    const room = await supabaseRequest(`/rest/v1/rooms?name=eq.${encodeURIComponent(name)}&select=id,name`);
    if (room.data?.[0]) {
      createdRoomIds.push(room.data[0].id);
      specialists.push(room.data[0]);
    }
  }
  if (specialists.length < 2) {
    failed++;
    console.log("FAIL  smoke specialist rooms not found; skipping the remaining move steps");
    return;
  }
  const [specialist, archived] = specialists;
  const move = (session, roomId) => session("/api/moves", { method: "POST", json: { participantId, roomId } });
  const attendanceOf = (roomId) => caregiver(`/api/attendance?roomId=${roomId}`);
  const rowIn = (r) => r.data?.participants?.find((p) => p.id === participantId);
  const entryIn = (r) => r.data?.participants?.find((p) => p.id === participantId);

  await step("caregiver moves the participant to the specialist", () => move(caregiver, specialist.id), {
    status: 200,
    check: (r) => r.data?.move?.roomId === specialist.id && Boolean(r.data.move.movedAt),
    label: "200 with the move",
  });
  await step("workshop list shows the participant away", () => attendanceOf(roomA.id), {
    status: 200,
    check: (r) => rowIn(r)?.away?.roomId === specialist.id,
    label: "200 with away set",
  });
  await step("overview shows the specialist room", () => caregiver("/api/locations"), {
    status: 200,
    check: (r) => entryIn(r)?.location.roomId === specialist.id && entryIn(r).location.moved === true,
    label: "200 with the specialist room",
  });
  await step("overview page names the participant", () => caregiver("/participants"), {
    status: 200,
    check: (r) => r.body.includes(lastName),
    label: `200 naming ${lastName}`,
  });
  await step("caregiver moves the participant into another workshop", () => move(caregiver, roomB.id), {
    status: 200,
  });
  await step("the other workshop lists a visitor", () => attendanceOf(roomB.id), {
    status: 200,
    check: (r) => r.data?.visitors?.some((v) => v.id === participantId),
    label: "200 with a visitor",
  });

  const latency = await step(
    "a move reaches a subscribed caregiver over Realtime in under 5 s",
    async () => {
      const result = await realtimeMoveLatency(caregiverUser.email, () => move(admin, specialist.id));
      return {
        status: result.ms === null ? 504 : 200,
        location: result.ms === null ? "" : `${result.ms} ms`,
        ...result,
      };
    },
    { status: 200, check: (r) => r.ms !== null && r.ms < 5000, label: "200 within 5000 ms" },
  );
  if (!latency.subscribed) console.log("      the Realtime socket never opened: is Realtime running in this stack?");

  await step("caregiver brings the participant back", () => move(caregiver, null), { status: 200 });
  await step("overview shows the plan location again", () => caregiver("/api/locations"), {
    status: 200,
    check: (r) => entryIn(r)?.location.roomId === roomA.id && entryIn(r).location.moved === false,
    label: "200 back in the plan workshop",
  });
  await step("workshop list no longer shows the participant away", () => attendanceOf(roomA.id), {
    status: 200,
    check: (r) => rowIn(r)?.away === null,
    label: "200 with away cleared",
  });

  // Taps replayed from the offline queue: retried, late and out of order.
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const clientId = randomUUID();
  const replayed = () =>
    caregiver("/api/moves", {
      method: "POST",
      json: { participantId, roomId: specialist.id, clientId, tappedAt: ago(0) },
    });
  const first = await step("a queued move is accepted", replayed, { status: 200, check: (r) => Boolean(r.data?.move) });
  await step("the same queued move sent again returns the stored move", replayed, {
    status: 200,
    check: (r) => r.data?.move?.movedAt === first.data?.move?.movedAt,
    label: "200 with the original movedAt",
  });
  await step(
    "the retried move is stored once",
    () => supabaseRequest(`/rest/v1/participant_moves?client_id=eq.${clientId}&select=id`),
    { status: 200, check: (r) => r.data?.length === 1, label: "200 with one row" },
  );
  await step(
    "a move tapped earlier than the newest one does not override it",
    () => caregiver("/api/moves", { method: "POST", json: { participantId, roomId: roomB.id, tappedAt: ago(30) } }),
    { status: 200 },
  );
  await step("the participant is still at the specialist", () => caregiver("/api/locations"), {
    status: 200,
    check: (r) => entryIn(r)?.location.roomId === specialist.id,
    label: "200 still at the specialist",
  });
  await step("caregiver brings the participant back again", () => move(caregiver, null), { status: 200 });
  const markAt = (status, minutes) =>
    caregiver("/api/attendance", {
      method: "POST",
      json: { participantId, roomId: roomA.id, status, tappedAt: ago(minutes) },
    });
  await step("a queued mark is accepted", () => markAt("present", 5), { status: 200 });
  await step("a mark tapped earlier is ignored", () => markAt("absent", 20), {
    status: 200,
    check: (r) => r.data?.mark?.status !== "absent" || r.data?.mark === null,
    label: "200 without overwriting",
  });
  await step("the newer mark stands", () => attendanceOf(roomA.id), {
    status: 200,
    check: (r) => rowIn(r)?.mark?.status === "present",
    label: "200 with a present mark",
  });
  await step("a clear tapped earlier does not delete the newer mark", () => markAt(null, 20), { status: 200 });
  await step("the mark survives the older clear", () => attendanceOf(roomA.id), {
    status: 200,
    check: (r) => rowIn(r)?.mark?.status === "present",
    label: "200 with a present mark",
  });
  await step("a later clear removes the mark", () => markAt(null, 1), { status: 200 });
  await step(
    "a move tapped beyond the window is refused",
    () =>
      caregiver("/api/moves", { method: "POST", json: { participantId, roomId: null, tappedAt: ago(5 * 24 * 60) } }),
    { status: 422 },
  );
  await step("a mark tapped beyond the window is refused", () => markAt("present", 5 * 24 * 60), { status: 422 });

  await step(
    "an archived specialist room is refused",
    async () => {
      await admin(`/api/admin/rooms/${archived.id}/archive`, { method: "POST" });
      return move(caregiver, archived.id);
    },
    { status: 422 },
  );
  await step("a malformed move is rejected", () => caregiver("/api/moves", { method: "POST", json: { roomId: "x" } }), {
    status: 400,
  });
  await step(
    "moves need a session",
    () => session()("/api/moves", { method: "POST", json: { participantId, roomId: null } }),
    {
      status: 401,
    },
  );
  await step("locations need a session", () => session()("/api/locations"), { status: 401 });
}

// The rotation plan over HTTP: columns, grid, week, and what a caregiver then sees.
async function scheduleSteps(admin, caregiverUser) {
  await step("schedule page renders for admin", () => admin("/admin/schedule"), { status: 200 });
  await step("groups page renders for admin", () => admin("/admin/groups"), { status: 200 });

  const groupId = await createGroup(admin, "P");
  const rooms = [];
  for (const label of ["A", "B"]) {
    const name = `Smoke Plan ${label} ${runId}`;
    await step(
      `admin creates plan workshop ${label}`,
      () => admin("/api/admin/rooms", { method: "POST", form: { name, kind: "workshop" } }),
      noticed("/admin/rooms"),
    );
    const room = await supabaseRequest(`/rest/v1/rooms?name=eq.${encodeURIComponent(name)}&select=id,name`);
    if (room.data?.[0]) {
      createdRoomIds.push(room.data[0].id);
      rooms.push(room.data[0]);
    }
  }
  if (!groupId || rooms.length < 2) {
    failed++;
    console.log("FAIL  smoke group or workshops not found; skipping the remaining schedule steps");
    return;
  }
  const [roomA, roomB] = rooms;

  // Keep the existing plan: append the smoke columns after the current ones and keep every cell.
  const columns = await supabaseRequest("/rest/v1/rotation_workshops?select=room_id&order=position");
  const cells = await supabaseRequest("/rest/v1/rotation_slots?select=week,room_id,group_id");
  const state = await supabaseRequest("/rest/v1/rotation_state?select=current_week,set_at");
  originalRotationState = state.data?.[0] ?? null;
  const existing = (cells.data ?? []).map((c) => [`cell:${c.week}:${c.room_id}`, c.group_id]);

  const columnForm = new URLSearchParams();
  for (const c of columns.data ?? []) columnForm.append("roomId", c.room_id);
  columnForm.append("roomId", roomA.id);
  columnForm.append("roomId", roomB.id);
  createdRotationRoomIds.push(roomA.id, roomB.id);
  await step(
    "admin adds workshops to the plan",
    () => admin("/api/admin/schedule/workshops", { method: "POST", form: columnForm }),
    noticed("/admin/schedule"),
  );
  await step(
    "a group twice in one week is rejected",
    () =>
      admin("/api/admin/schedule/grid", {
        method: "POST",
        form: [...existing, [`cell:1:${roomA.id}`, groupId], [`cell:1:${roomB.id}`, groupId]],
      }),
    refused("/admin/schedule"),
  );
  await step(
    "admin saves the plan",
    () => admin("/api/admin/schedule/grid", { method: "POST", form: [...existing, [`cell:1:${roomA.id}`, groupId]] }),
    noticed("/admin/schedule"),
  );
  await step(
    "admin sets the current week",
    () => admin("/api/admin/schedule/week", { method: "POST", form: { week: "1" } }),
    noticed("/admin/schedule"),
  );
  await step(
    "a workshop in the plan cannot be archived",
    () => admin(`/api/admin/rooms/${roomA.id}/archive`, { method: "POST" }),
    refused(`/admin/rooms/${roomA.id}`),
  );

  const lastName = `Planowy ${runId}`;
  await step(
    "admin creates a participant in the group",
    () =>
      admin("/api/admin/participants", {
        method: "POST",
        form: { firstName: "Smoke", lastName, groupId, decisionKind: "", decisionStart: "", decisionEnd: "" },
      }),
    noticed("/admin/participants"),
  );
  const participant = await supabaseRequest(
    `/rest/v1/participants?last_name=eq.${encodeURIComponent(lastName)}&select=id`,
  );
  const participantId = participant.data?.[0]?.id;
  if (participantId) createdParticipantIds.push(participantId);

  const caregiver = session();
  await step(
    "caregiver signs in again",
    () => caregiver("/api/auth/signin", { method: "POST", form: { email: caregiverUser.email, password } }),
    { status: 302, location: "/workshop" },
  );
  await step("caregiver sees the participant's workshop this week", () => caregiver("/participants"), {
    status: 200,
    check: (r) => r.body.includes(lastName) && r.body.includes(roomA.name),
    label: `200 naming ${roomA.name}`,
  });
  await step(
    "caregiver opens the participant's schedule",
    () => caregiver(`/participants/${participantId ?? "missing"}`),
    { status: 200, check: (r) => r.body.includes(roomA.name), label: `200 naming ${roomA.name}` },
  );
  const roomQuery = `/api/attendance?roomId=${roomA.id}`;
  const listsParticipant = (r) => r.data?.participants?.some((p) => p.id === participantId);
  const markOf = (r) => r.data?.participants?.find((p) => p.id === participantId)?.mark ?? null;
  await step("attendance lists the workshop's participant", () => caregiver(roomQuery), {
    status: 200,
    check: listsParticipant,
    label: "200 listing the participant",
  });
  await step(
    "caregiver marks the participant present",
    () =>
      caregiver("/api/attendance", {
        method: "POST",
        json: { participantId, roomId: roomA.id, status: "present" },
      }),
    { status: 200, check: (r) => Boolean(r.data?.mark?.markedAt), label: "200 with markedAt" },
  );
  await step("attendance shows the mark", () => caregiver(roomQuery), {
    status: 200,
    check: (r) => markOf(r)?.status === "present",
    label: "200 with a present mark",
  });
  // Activity hours: the admin adds the workshop's hours on two days, a caregiver cannot, the
  // workshop's screen carries them, and the admin removes them again.
  const hoursTitle = `Smoke godziny ${runId}`;
  const hoursForm = new URLSearchParams({ startTime: "09:00", endTime: "11:00", place: roomA.id, title: hoursTitle });
  hoursForm.append("days", "1");
  hoursForm.append("days", "3");
  hoursForm.append("view", "1");
  await step(
    "admin adds activity hours for the workshop",
    () => admin("/api/admin/schedule/hours", { method: "POST", form: hoursForm }),
    noticed("/admin/schedule?day=1#godziny"),
  );
  await step(
    "activity hours API forbids caregiver",
    () => caregiver("/api/admin/schedule/hours", { method: "POST", form: hoursForm }),
    { status: 403 },
  );
  await step("the workshop screen carries its hours", () => caregiver(`/workshop/${roomA.id}`), {
    status: 200,
    check: (r) => r.body.includes(hoursTitle),
    label: `200 naming ${hoursTitle}`,
  });
  const hoursRows = await supabaseRequest(
    `/rest/v1/activity_hours?title=eq.${encodeURIComponent(hoursTitle)}&select=id,weekday`,
  );
  await step("the hours are stored for both days", async () => hoursRows, {
    status: 200,
    check: (r) => r.data?.length === 2,
    label: "200 with 2 rows",
  });
  for (const row of hoursRows.data ?? []) {
    await step(
      `admin removes the hours for day ${row.weekday}`,
      () =>
        admin(`/api/admin/schedule/hours/${row.id}/delete`, { method: "POST", form: { view: String(row.weekday) } }),
      noticed(`/admin/schedule?day=${row.weekday}#godziny`),
    );
  }

  // Monthly totals: the admin report counts the mark just made, and a caregiver cannot open it.
  const presentDaysOf = (days) => new RegExp(`${lastName}[^<]*</th>\\s*<td[^>]*>${days}</td>`);
  await step("monthly totals count the present mark", () => admin("/admin/attendance"), {
    status: 200,
    check: (r) => presentDaysOf(1).test(r.body),
    label: "200 with 1 present day",
  });
  await step(
    "monthly totals accept a malformed month by showing the current one",
    () => admin("/admin/attendance?month=nope"),
    {
      status: 200,
      check: (r) => presentDaysOf(1).test(r.body),
      label: "200 with 1 present day",
    },
  );
  await step("monthly totals page redirects a caregiver", () => caregiver("/admin/attendance"), {
    status: 302,
    location: "/dashboard",
  });
  await step(
    "caregiver clears the mark",
    () => caregiver("/api/attendance", { method: "POST", json: { participantId, roomId: roomA.id, status: null } }),
    { status: 200, check: (r) => r.data?.mark === null, label: "200 with no mark" },
  );
  await step("attendance shows the mark cleared", () => caregiver(roomQuery), {
    status: 200,
    check: (r) => listsParticipant(r) && markOf(r) === null,
    label: "200 with no mark",
  });
  await step("monthly totals no longer count the cleared mark", () => admin("/admin/attendance"), {
    status: 200,
    check: (r) => presentDaysOf(0).test(r.body),
    label: "200 with 0 present days",
  });
  await correctionSteps(admin, caregiver, participantId);
  await step(
    "a mark in another plan workshop is refused",
    () =>
      caregiver("/api/attendance", {
        method: "POST",
        json: { participantId, roomId: roomB.id, status: "present" },
      }),
    { status: 409 },
  );
  await step(
    "a malformed attendance body is rejected",
    () => caregiver("/api/attendance", { method: "POST", json: { participantId: "x", status: "late" } }),
    { status: 400 },
  );
  await step("attendance page names the participant", () => caregiver(`/workshop/${roomA.id}`), {
    status: 200,
    check: (r) => r.body.includes(lastName),
    label: `200 naming ${lastName}`,
  });
  await step("attendance API needs a session", () => session()(roomQuery), {
    status: 401,
    check: (r) => typeof r.data?.error === "string",
    label: "401 JSON error",
  });
  await step("admin sees the workshop picker", () => admin("/workshop"), { status: 200 });

  await moveSteps(admin, caregiver, caregiverUser, { roomA, roomB, participantId, lastName });

  await step(
    "schedule API forbids caregiver",
    () => caregiver("/api/admin/schedule/grid", { method: "POST", form: { week: "1" } }),
    { status: 403 },
  );
}

// Steps that need throwaway users, created with the service-role key.
// Calendar events: the admin creates one, an email reaches the caregiver and not the author, a changed
// time announces again, a title-only edit and a past date announce nothing, and the caregiver sees
// the event as new until opening the calendar.
async function calendarSteps(admin, adminUser, caregiverUser) {
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const titleA = `Smoke ${runId} A`;
  const titleB = `Smoke ${runId} B`;
  const titlePast = `Smoke ${runId} P`;

  // Mailpit subjects for `to` that mention `title`; the server sends before it redirects, so no waiting is needed
  // for absence, and a short poll covers presence.
  async function mailsFor(to, title) {
    const query = encodeURIComponent(`to:"${to}" subject:"${title}"`);
    const search = await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json();
    for (const message of search.messages ?? []) {
      if (!createdMailIds.includes(message.ID)) createdMailIds.push(message.ID);
    }
    return (search.messages ?? []).map((message) => message.Subject);
  }
  async function waitForMail(to, title, prefix) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const subjects = await mailsFor(to, title).catch(() => []);
      if (subjects.some((subject) => subject.includes(prefix))) return subjects;
      await sleep(250);
    }
    return [];
  }
  const eventForm = (title, date, startTime, endTime) => ({ title, date, startTime, endTime, note: "Smoke" });
  const lookup = (title) =>
    supabaseRequest(
      `/rest/v1/calendar_events?title=eq.${encodeURIComponent(title)}&select=id,announce_kind,announced_at,notified_at`,
    );

  const caregiver = session();
  await step(
    "caregiver signs in for the calendar steps",
    () => caregiver("/api/auth/signin", { method: "POST", form: { email: caregiverUser.email, password } }),
    { status: 302, location: "/workshop" },
  );
  await step("calendar admin page renders for admin", () => admin("/admin/calendar"), { status: 200 });
  await step(
    "calendar admin API forbids caregiver",
    () =>
      caregiver("/api/admin/calendar", {
        method: "POST",
        form: eventForm(`Smoke ${runId} X`, day(1), "09:00", "10:00"),
      }),
    { status: 403 },
  );
  await step(
    "admin creates an event for tomorrow",
    () => admin("/api/admin/calendar", { method: "POST", form: eventForm(titleA, day(1), "09:00", "10:00") }),
    noticed(`/admin/calendar?day=${day(1)}`),
  );
  const created = await step("the event is announced as new", () => lookup(titleA), {
    status: 200,
    check: (r) =>
      r.data?.[0]?.announce_kind === "new" && Boolean(r.data[0].announced_at) && Boolean(r.data[0].notified_at),
    label: "200 announced and notified",
  });
  const eventId = created.data?.[0]?.id;
  await step(
    "the caregiver gets the announcement email",
    async () => {
      const subjects = await waitForMail(caregiverUser.email, titleA, "nowe wydarzenie");
      return { status: subjects.length > 0 ? 200 : 404, location: "", data: subjects };
    },
    { status: 200 },
  );
  await step(
    "the author gets no email about their own event",
    async () => ({ status: 200, location: "", data: await mailsFor(adminUser.email, titleA) }),
    { status: 200, check: (r) => r.data.length === 0, label: "200 with no email" },
  );
  await step("the dashboard tells the caregiver about the new event", () => caregiver("/dashboard"), {
    status: 200,
    check: (r) => r.body.includes(titleA) && r.body.includes("nowe wydarzenie"),
    label: "200 naming the new event",
  });
  await step("the calendar shows the event as new", () => caregiver("/calendar"), {
    status: 200,
    check: (r) => r.body.includes(titleA) && />\s*Nowe\s*</.test(r.body),
    label: "200 with a Nowe badge",
  });
  await step("opening the calendar cleared the badge", () => caregiver("/calendar"), {
    status: 200,
    check: (r) => r.body.includes(titleA) && !/>\s*Nowe\s*</.test(r.body),
    label: "200 without the badge",
  });
  await step("the author does not see their event as new", () => admin("/dashboard"), {
    status: 200,
    check: (r) => !r.body.includes("nowe wydarzenie"),
    label: "200 without a new-events line",
  });

  if (eventId) {
    await step(
      "admin changes the event's time",
      () =>
        admin(`/api/admin/calendar/${eventId}`, { method: "POST", form: eventForm(titleA, day(1), "10:00", "11:00") }),
      noticed(`/admin/calendar?day=${day(1)}`),
    );
    await step(
      "the caregiver gets a changed-time email",
      async () => {
        const subjects = await waitForMail(caregiverUser.email, titleA, "zmieniono termin");
        return { status: subjects.length > 0 ? 200 : 404, location: "", data: subjects };
      },
      { status: 200 },
    );
    await step(
      "admin edits only the title",
      () =>
        admin(`/api/admin/calendar/${eventId}`, { method: "POST", form: eventForm(titleB, day(1), "10:00", "11:00") }),
      noticed(`/admin/calendar?day=${day(1)}`),
    );
    await step(
      "a title-only edit sends no email",
      async () => ({ status: 200, location: "", data: await mailsFor(caregiverUser.email, titleB) }),
      { status: 200, check: (r) => r.data.length === 0, label: "200 with no email" },
    );
  }

  if (eventId) {
    const mailCount = async (title) => (await mailsFor(caregiverUser.email, title)).length;
    const before = await mailCount(titleB);
    await step(
      "admin resends the announcement",
      () => admin(`/api/admin/calendar/${eventId}/resend`, { method: "POST" }),
      noticed("/admin/calendar"),
    );
    await step(
      "the resend reaches the caregiver again",
      async () => {
        const subjects = await waitForMail(caregiverUser.email, titleB, "zmieniono termin");
        return { status: subjects.length > before ? 200 : 404, location: "", data: subjects };
      },
      { status: 200 },
    );
  }
  await step(
    "admin enters an event with a past date",
    () => admin("/api/admin/calendar", { method: "POST", form: eventForm(titlePast, day(-3), "09:00", "10:00") }),
    noticed(`/admin/calendar?day=${day(-3)}`),
  );
  await step("a past event is not announced", () => lookup(titlePast), {
    status: 200,
    check: (r) => r.data?.length === 1 && r.data[0].announced_at === null,
    label: "200 with no announcement",
  });
  const pastId = (await lookup(titlePast)).data?.[0]?.id;
  if (pastId) {
    await step(
      "resending a past event is refused",
      () => admin(`/api/admin/calendar/${pastId}/resend`, { method: "POST" }),
      refused("/admin/calendar"),
    );
  }
  await step(
    "a past event sends no email",
    async () => ({ status: 200, location: "", data: await mailsFor(caregiverUser.email, titlePast) }),
    { status: 200, check: (r) => r.data.length === 0, label: "200 with no email" },
  );
  await step(
    "an event with an end before its start is rejected",
    () =>
      admin("/api/admin/calendar", { method: "POST", form: eventForm(`Smoke ${runId} Z`, day(2), "12:00", "11:00") }),
    refused("/admin/calendar"),
  );
  await step("the caregiver signs out", () => caregiver("/api/auth/signout", { method: "POST" }), {
    status: 302,
    location: "/auth/signin",
  });
}

async function signedInSteps() {
  // Caregiver: allowed on the dashboard, kept out of admin routes.
  const caregiverUser = await step("create caregiver via Admin API", () => createUser("caregiver"), { status: 200 });
  const caregiver = session();
  await step(
    "signin rejects wrong password",
    () => caregiver("/api/auth/signin", { method: "POST", form: { email: caregiverUser.email, password: "wrong" } }),
    { status: 302, location: "/auth/signin?error=" },
  );
  await step(
    "caregiver signs in and lands on their workshop",
    () => caregiver("/api/auth/signin", { method: "POST", form: { email: caregiverUser.email, password } }),
    { status: 302, location: "/workshop" },
  );
  await step("workshop page renders for caregiver", () => caregiver("/workshop"), { status: 200 });
  await step("home redirects caregiver to workshop", () => caregiver("/"), { status: 302, location: "/workshop" });
  await step("dashboard renders for caregiver", () => caregiver("/dashboard"), { status: 200 });
  await step("admin redirects caregiver to dashboard", () => caregiver("/admin"), {
    status: 302,
    location: "/dashboard",
  });
  await step("admin API forbids caregiver", () => caregiver("/api/admin/ping"), { status: 403 });
  await step(
    "rooms API forbids caregiver",
    () =>
      caregiver("/api/admin/rooms", { method: "POST", form: { name: `Smoke Caregiver ${runId}`, kind: "workshop" } }),
    { status: 403 },
  );
  await step(
    "participants API forbids caregiver",
    () =>
      caregiver("/api/admin/participants", {
        method: "POST",
        form: { firstName: "Smoke", lastName: `Caregiver ${runId}` },
      }),
    { status: 403 },
  );
  await step("admin participants redirect caregiver to dashboard", () => caregiver("/admin/participants"), {
    status: 302,
    location: "/dashboard",
  });
  await step("signout clears session", () => caregiver("/api/auth/signout", { method: "POST" }), {
    status: 302,
    location: "/auth/signin",
  });
  await step("dashboard redirects after signout", () => caregiver("/dashboard"), {
    status: 302,
    location: "/auth/signin",
  });

  // Admin: only one may exist, so this path runs only when there is none yet (always in CI).
  const existingAdmins = await supabaseRequest("/rest/v1/profiles?role=eq.admin&select=id");
  if (Array.isArray(existingAdmins.data) && existingAdmins.data.length > 0) {
    for (const name of [
      "admin signs in",
      "old admin page sends the admin to the Pulpit",
      "admin room steps",
      "admin participant steps",
      "admin account steps",
      "admin schedule steps",
      "admin signs out",
    ]) {
      skip(name, "an admin already exists");
    }
  } else {
    const adminUser = await step("create admin via Admin API", () => createUser("admin"), { status: 200 });
    await step(
      "promote admin",
      () => supabaseRequest(`/rest/v1/profiles?id=eq.${adminUser.id}`, { method: "PATCH", body: { role: "admin" } }),
      { status: 200 },
    );
    const admin = session();
    await step(
      "admin signs in",
      () => admin("/api/auth/signin", { method: "POST", form: { email: adminUser.email, password } }),
      { status: 302, location: "/dashboard" },
    );
    await step("old admin page sends the admin to the Pulpit", () => admin("/admin"), {
      status: 302,
      location: "/dashboard",
    });
    await step("workshop page renders for admin", () => admin("/workshop"), { status: 200 });
    await roomSteps(admin);
    await participantSteps(admin, caregiverUser);
    await accountSteps(admin);
    await scheduleSteps(admin, caregiverUser);
    await calendarSteps(admin, adminUser, caregiverUser);
    await step("admin signs out", () => admin("/api/auth/signout", { method: "POST" }), {
      status: 302,
      location: "/auth/signin",
    });
  }

  // Fail closed: an account without a profile is signed out on its next request.
  const orphanUser = await step("create profile-less user", () => createUser("orphan"), { status: 200 });
  const orphan = session();
  await step(
    "profile-less user signs in",
    () => orphan("/api/auth/signin", { method: "POST", form: { email: orphanUser.email, password } }),
    // Still a caregiver at this point: the profile is deleted in the next step.
    { status: 302, location: "/workshop" },
  );
  await step(
    "delete the user's profile",
    () => supabaseRequest(`/rest/v1/profiles?id=eq.${orphanUser.id}`, { method: "DELETE" }),
    { status: 200 },
  );
  await step("profile-less user is signed out with an error", () => orphan("/dashboard"), {
    status: 302,
    location: "/auth/signin?error=",
  });
  await step("profile-less user has no session left", () => orphan("/dashboard"), {
    status: 302,
    location: "/auth/signin",
  });
}

console.log(`Target: ${BASE_URL} with Supabase ${SUPABASE_URL}${READ_ONLY ? " (read-only)" : ""}\n`);

try {
  // Anonymous visitor and the sign-up lock-down.
  const anon = session();
  await step("home redirects anonymous user", () => anon("/"), { status: 302, location: "/auth/signin" });
  await step("dashboard redirects anonymous user", () => anon("/dashboard"), { status: 302, location: "/auth/signin" });
  await step("workshop redirects anonymous user", () => anon("/workshop"), { status: 302, location: "/auth/signin" });
  await step("admin redirects anonymous user", () => anon("/admin"), { status: 302, location: "/auth/signin" });
  await step("admin rooms redirect anonymous user", () => anon("/admin/rooms"), {
    status: 302,
    location: "/auth/signin",
  });
  await step("participants redirect anonymous user", () => anon("/participants"), {
    status: 302,
    location: "/auth/signin",
  });
  await step("admin participants redirect anonymous user", () => anon("/admin/participants"), {
    status: 302,
    location: "/auth/signin",
  });
  await step("sign-up page is gone", () => anon("/auth/signup"), { status: 404 });
  await step(
    "sign-up endpoint is gone",
    () => anon("/api/auth/signup", { method: "POST", form: { email: `smoke-signup-${runId}@example.com`, password } }),
    { status: 404 },
  );
  await step(
    "Supabase rejects direct sign-up",
    () =>
      supabaseRequest("/auth/v1/signup", {
        method: "POST",
        key: SUPABASE_KEY,
        body: { email: `smoke-direct-${runId}@example.com`, password },
      }),
    rejected,
  );
  await step(
    "signin rejects invalid input",
    () => anon("/api/auth/signin", { method: "POST", form: { email: "not-an-email", password } }),
    { status: 302, location: "/auth/signin?error=" },
  );

  if (READ_ONLY) {
    console.log("\nRead-only mode: signed-in steps skipped, no users created.");
  } else {
    await signedInSteps();
  }
} finally {
  // Marks, moves and reminders first: they reference participants and rooms with on delete restrict.
  for (const table of ["attendance_marks", "participant_moves", "deadline_reminders"]) {
    for (const id of createdParticipantIds) {
      const result = await supabaseRequest(`/rest/v1/${table}?participant_id=eq.${id}`, { method: "DELETE" });
      if (result.status >= 400)
        console.log(`WARN  could not delete ${table} of smoke participant ${id} -> ${result.status}`);
    }
  }
  // Calendar events the smoke created (their titles carry the run id).
  {
    const result = await supabaseRequest(
      `/rest/v1/calendar_events?title=ilike.${encodeURIComponent(`Smoke ${runId} *`)}`,
      {
        method: "DELETE",
      },
    );
    if (result.status >= 400) console.log(`WARN  could not delete smoke calendar events -> ${result.status}`);
  }
  // Participants and users (their profiles) next: rooms and groups they reference cannot be deleted (on delete restrict).
  for (const id of createdParticipantIds) {
    const result = await supabaseRequest(`/rest/v1/participants?id=eq.${id}`, { method: "DELETE" });
    if (result.status >= 400) console.log(`WARN  could not delete smoke participant ${id} -> ${result.status}`);
  }
  for (const id of createdUserIds) {
    const result = await supabaseRequest(`/auth/v1/admin/users/${id}`, { method: "DELETE" });
    if (result.status >= 400) console.log(`WARN  could not delete smoke user ${id} -> ${result.status}`);
  }
  // Then the smoke columns (their cells go with them), the current week as it was, and the groups.
  for (const id of createdRotationRoomIds) {
    const result = await supabaseRequest(`/rest/v1/rotation_workshops?room_id=eq.${id}`, { method: "DELETE" });
    if (result.status >= 400)
      console.log(`WARN  could not remove smoke workshop ${id} from the plan -> ${result.status}`);
  }
  if (originalRotationState) {
    const result = await supabaseRequest("/rest/v1/rotation_state?id=eq.true", {
      method: "PATCH",
      body: originalRotationState,
    });
    if (result.status >= 400) console.log(`WARN  could not restore the rotation week -> ${result.status}`);
  }
  for (const id of createdGroupIds) {
    const result = await supabaseRequest(`/rest/v1/participant_groups?id=eq.${id}`, { method: "DELETE" });
    if (result.status >= 400) console.log(`WARN  could not delete smoke group ${id} -> ${result.status}`);
  }
  // Activity hours left behind by a failed run would keep their smoke room from being deleted.
  for (const id of createdRoomIds) {
    const result = await supabaseRequest(`/rest/v1/activity_hours?room_id=eq.${id}`, { method: "DELETE" });
    if (result.status >= 400) console.log(`WARN  could not delete smoke activity hours ${id} -> ${result.status}`);
  }
  for (const id of createdRoomIds) {
    const result = await supabaseRequest(`/rest/v1/rooms?id=eq.${id}`, { method: "DELETE" });
    if (result.status >= 400) console.log(`WARN  could not delete smoke room ${id} -> ${result.status}`);
  }
  // The account email carries a working password until the user is gone; drop it from Mailpit too.
  if (createdMailIds.length > 0) {
    await fetch(`${MAILPIT_URL}/api/v1/messages`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ IDs: createdMailIds }),
    }).catch(() => console.log("WARN  could not delete the smoke account email from Mailpit"));
  }
}

console.log(failed ? `\n${failed} step(s) failed` : "\nAll smoke steps passed");
process.exit(failed ? 1 : 0);
