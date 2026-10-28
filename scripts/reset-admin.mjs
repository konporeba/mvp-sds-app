// Sets a new generated password for the single admin account and prints it once.
// Usage: npm run reset-admin -- <admin's email>
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, read from .env or the environment.
// The service-role key bypasses RLS: keep it out of .dev.vars and the astro env schema.
// The admin can reset caregivers' passwords in the app, but nobody can reset the admin's: this is that.
// It does not end the admin's sessions (public.end_user_sessions needs a signed-in admin); the old
// password stops working at once.

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

function fail(message) {
  console.error(`reset-admin: ${message}`);
  process.exit(1);
}

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  fail("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (in .env or the environment).");
}

const parsedEmail = z.email().safeParse(process.argv[2]?.trim());
if (!parsedEmail.success) {
  fail("usage: npm run reset-admin -- <admin's email>");
}
const email = parsedEmail.data.toLowerCase();

console.log(`Target: ${SUPABASE_URL}`);

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: admins, error: adminsError } = await supabase.from("profiles").select("id").eq("role", "admin");
if (adminsError) {
  fail(`could not look up the admin: ${adminsError.message}`);
}
if (admins.length !== 1) {
  fail(`expected exactly one admin, found ${admins.length}. Nothing was changed.`);
}

const adminId = admins[0].id;
const { data: found, error: userError } = await supabase.auth.admin.getUserById(adminId);
if (userError) {
  fail(`could not read the admin's account: ${userError.message}`);
}
// Refuse on a mismatch, so a typo can never reset someone else's password.
if (found.user.email?.toLowerCase() !== email) {
  fail(`${email} is not the admin's email. Nothing was changed.`);
}

const password = randomBytes(18).toString("base64url");
const { error: updateError } = await supabase.auth.admin.updateUserById(adminId, { password });
if (updateError) {
  fail(`could not set the new password: ${updateError.message}`);
}

console.log(`
Admin password reset.
  email:    ${email}
  password: ${password}

Hand the password to the admin in person. It is not stored anywhere and will not be shown again.`);
