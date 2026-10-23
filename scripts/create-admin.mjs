// Creates the single admin account and prints a generated password once.
// Usage: npm run create-admin -- <email>
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, read from .env or the environment.
// The service-role key bypasses RLS: keep it out of .dev.vars and the astro env schema.

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

function fail(message) {
  console.error(`create-admin: ${message}`);
  process.exit(1);
}

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  fail("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (in .env or the environment).");
}

const parsedEmail = z.email().safeParse(process.argv[2]?.trim());
if (!parsedEmail.success) {
  fail("usage: npm run create-admin -- <email>");
}
const email = parsedEmail.data;

console.log(`Target: ${SUPABASE_URL}`);

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: admins, error: adminsError } = await supabase.from("profiles").select("id").eq("role", "admin").limit(1);
if (adminsError) {
  fail(`could not check for an existing admin: ${adminsError.message}`);
}
if (admins.length > 0) {
  fail("an admin already exists; there can be only one. Nothing was changed.");
}

const password = randomBytes(18).toString("base64url");
const { data: created, error: createError } = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (createError) {
  fail(
    createError.code === "email_exists"
      ? `a user with ${email} already exists. Nothing was changed.`
      : `could not create the user: ${createError.message}`,
  );
}

const userId = created.user.id;
const { data: promoted, error: roleError } = await supabase
  .from("profiles")
  .update({ role: "admin" })
  .eq("id", userId)
  .select("id");
if (roleError || promoted.length !== 1) {
  // Do not leave a half-made account behind as a caregiver.
  await supabase.auth.admin.deleteUser(userId);
  fail(`could not grant the admin role, so the new user was removed: ${roleError?.message ?? "profile row missing"}`);
}

console.log(`
Admin account created.
  email:    ${email}
  password: ${password}

Hand the password to the admin in person. It is not stored anywhere and will not be shown again.`);
