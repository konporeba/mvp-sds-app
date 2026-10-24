// Smoke test: proves the built app, the Cloudflare adapter, the sign-up lock-down and the role guard work together.
// Zero dependencies on purpose. Run against a live server (dev or preview) backed by local or cloud Supabase:
//   BASE_URL=http://localhost:4321 npm run smoke
// Needs SUPABASE_URL, SUPABASE_KEY (anon) and SUPABASE_SERVICE_ROLE_KEY, read from .env or the environment.
// The service-role key creates the throwaway test users; they and any rooms and participants the run created are
// deleted again at the end. The account steps read the emailed password from the stack's Mailpit (MAILPIT_URL,
// default http://127.0.0.1:54324), so the app under test must send email there (EMAIL_TRANSPORT=mailpit).
//
// SMOKE_MODE=read-only runs only the anonymous steps (redirects, sign-up lock-down, input validation). It needs
// just SUPABASE_URL and SUPABASE_KEY and creates no users, so CI can run it against production after each deploy.

import { randomUUID } from "node:crypto";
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

  return async function request(path, { method = "GET", form } = {}) {
    const response = await fetch(BASE_URL + path, {
      method,
      redirect: "manual",
      headers: {
        Cookie: [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
        Origin: BASE_URL,
        ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    storeCookies(response);
    return {
      status: response.status,
      location: response.headers.get("location") ?? "",
      flash: readFlash(response),
      body: await response.text(),
    };
  };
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

// The account email for `to`, once it reaches Mailpit: its id and the password in it. Null if it never arrives.
async function readAccountEmail(to) {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const query = encodeURIComponent(`to:"${to}"`);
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
async function participantSteps(admin, caregiverUser) {
  const roomName = `Smoke Dom ${runId}`;
  await step(
    "admin creates a home workshop",
    () => admin("/api/admin/rooms", { method: "POST", form: { name: roomName, kind: "workshop" } }),
    noticed("/admin/rooms"),
  );
  const room = await supabaseRequest(`/rest/v1/rooms?name=eq.${encodeURIComponent(roomName)}&select=id`);
  const roomId = room.data?.[0]?.id;
  if (roomId) createdRoomIds.push(roomId);

  const lastName = `Uczestnik ${runId}`;
  const form = {
    firstName: "Smoke",
    lastName,
    homeRoomId: roomId ?? "",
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
  if (roomId) {
    await step(
      "a home workshop in use cannot be archived",
      () => admin(`/api/admin/rooms/${roomId}/archive`, { method: "POST" }),
      refused(`/admin/rooms/${roomId}`),
    );
  }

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
  await step("workshop page shows the caregiver's workshop", () => caregiver("/workshop"), {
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
}

// Steps that need throwaway users, created with the service-role key.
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
      "admin page renders for admin",
      "admin room steps",
      "admin participant steps",
      "admin account steps",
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
    await step("admin page renders for admin", () => admin("/admin"), { status: 200 });
    await step("workshop redirects admin to dashboard", () => admin("/workshop"), {
      status: 302,
      location: "/dashboard",
    });
    await roomSteps(admin);
    await participantSteps(admin, caregiverUser);
    await accountSteps(admin);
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
  // Participants and users (their profiles) first: rooms they reference cannot be deleted (on delete restrict).
  for (const id of createdParticipantIds) {
    const result = await supabaseRequest(`/rest/v1/participants?id=eq.${id}`, { method: "DELETE" });
    if (result.status >= 400) console.log(`WARN  could not delete smoke participant ${id} -> ${result.status}`);
  }
  for (const id of createdUserIds) {
    const result = await supabaseRequest(`/auth/v1/admin/users/${id}`, { method: "DELETE" });
    if (result.status >= 400) console.log(`WARN  could not delete smoke user ${id} -> ${result.status}`);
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
