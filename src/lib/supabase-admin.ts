import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL } from "astro:env/server";

// The service-role client bypasses RLS. Only src/lib/services/accounts.ts may import this
// module (eslint no-restricted-imports), and only for auth.admin.createUser, updateUserById and deleteUser;
// every data query goes through the signed-in user's client so RLS still applies.
export function createAdminClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
