import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { emailConfigured, sendEmail } from "@/lib/email";
import { logError } from "@/lib/log";
import { generatePassword } from "@/lib/password";
import type { AccountInput, AccountUpdateInput } from "@/lib/schemas/accounts";
import { failure, SAVE_FAILED, success, type ServiceResult } from "@/lib/services/result";
import { createAdminClient } from "@/lib/supabase-admin";
import type { CaregiverAccount } from "@/types";

// Caregiver accounts. The service-role client is used only to create the auth user and to
// remove it again when a later step fails; names and workshop are written with the admin's
// own client, so RLS and the profiles triggers apply as for any other admin edit.

const NOT_FOUND = "Nie znaleziono konta.";
const NOT_CONFIGURED = "Tworzenie kont nie jest skonfigurowane (klucz serwisowy lub wysyłka e-maili).";
const EMAIL_TAKEN = "Konto z tym adresem e-mail już istnieje.";
const NOT_ALLOWED = "Tylko administrator może tworzyć konta.";
const EMAIL_FAILED = "Nie udało się wysłać e-maila z hasłem, więc konto nie zostało utworzone. Spróbuj ponownie.";
const ROLLBACK_FAILED = " Konto mogło zostać utworzone tylko częściowo — sprawdź listę kont.";

const ACCOUNT_ERRORS = {
  "23503": "Wybrana pracownia nie istnieje.",
  profile_room_not_workshop: "Wybierz pracownię, a nie pokój specjalisty.",
  profile_room_archived: "Ta pracownia jest zarchiwizowana. Wybierz aktywną pracownię.",
};

interface ProfileRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  workshop_room_id: string | null;
  workshop: { name: string } | null;
}

const COLUMNS = "id, first_name, last_name, email, workshop_room_id, workshop:rooms(name)";

const collator = new Intl.Collator("pl");

function toAccount(row: ProfileRow): CaregiverAccount {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    workshopRoomId: row.workshop_room_id,
    workshopName: row.workshop?.name ?? null,
  };
}

/** "Ewa Lis", or the email for an account made outside the app (no name). */
export function accountName(account: Pick<CaregiverAccount, "firstName" | "lastName" | "email">) {
  const name = [account.firstName, account.lastName].filter(Boolean).join(" ");
  if (name) return name;
  return account.email ?? "Konto bez nazwy";
}

function sortKey(account: CaregiverAccount) {
  return [account.lastName, account.firstName, account.email].filter(Boolean).join(" ");
}

/** Caregiver accounts sorted by last name, then first name (email for accounts without a name). */
export async function listCaregivers(supabase: SupabaseClient): Promise<ServiceResult<CaregiverAccount[]>> {
  const { data, error } = await supabase
    .from("profiles")
    .select(COLUMNS)
    .eq("role", "caregiver")
    .overrideTypes<ProfileRow[], { merge: false }>();
  if (error) return failure("account_list_failed", error);
  return success(data.map(toAccount).sort((a, b) => collator.compare(sortKey(a), sortKey(b))));
}

export async function getCaregiver(
  supabase: SupabaseClient,
  id: string,
): Promise<ServiceResult<CaregiverAccount | null>> {
  const { data, error } = await supabase
    .from("profiles")
    .select(COLUMNS)
    .eq("id", id)
    .eq("role", "caregiver")
    .maybeSingle<ProfileRow>();
  if (error) return failure("account_get_failed", error);
  return success(data ? toAccount(data) : null);
}

/** The signed-in caregiver's workshop (RLS shows them only their own profile); null when unassigned. */
export async function getOwnWorkshop(
  supabase: SupabaseClient,
  userId: string,
): Promise<ServiceResult<{ id: string; name: string } | null>> {
  const { data, error } = await supabase
    .from("profiles")
    .select("workshop:rooms(id, name)")
    .eq("id", userId)
    .maybeSingle<{ workshop: { id: string; name: string } | null }>();
  if (error) return failure("workshop_lookup_failed", error);
  return success(data?.workshop ?? null);
}

export async function updateCaregiver(
  supabase: SupabaseClient,
  id: string,
  input: AccountUpdateInput,
): Promise<ServiceResult<CaregiverAccount>> {
  const { data, error } = await supabase
    .from("profiles")
    .update({ first_name: input.firstName, last_name: input.lastName, workshop_room_id: input.workshopRoomId })
    .eq("id", id)
    .eq("role", "caregiver")
    .select(COLUMNS)
    .maybeSingle<ProfileRow>();
  if (error) return failure("account_save_failed", error, ACCOUNT_ERRORS);
  return data ? success(toAccount(data)) : { ok: false, message: NOT_FOUND };
}

interface CreateCaregiver {
  /** The signed-in admin's client: writes the profile under RLS. */
  supabase: SupabaseClient;
  input: AccountInput;
  /** Absolute sign-in URL for the email. */
  signInUrl: string;
}

/**
 * Creates the auth user, sets name and workshop, then emails the generated password.
 * The email goes last because it cannot be recalled; if any step fails the user is deleted
 * again, so no account is left that nobody can sign in to.
 */
export async function createCaregiver({
  supabase,
  input,
  signInUrl,
}: CreateCaregiver): Promise<ServiceResult<CaregiverAccount>> {
  // The service-role client bypasses RLS, so first confirm through the caller's own session that
  // they are the admin: the route guard must not be the only line of defence.
  const roleCheck: { data: unknown; error: PostgrestError | null } = await supabase.rpc("is_admin");
  if (roleCheck.error) {
    logError("account_admin_check_failed", { code: roleCheck.error.code, message: roleCheck.error.message });
    return { ok: false, message: SAVE_FAILED };
  }
  if (roleCheck.data !== true) {
    return { ok: false, message: NOT_ALLOWED };
  }

  const admin = createAdminClient();
  if (!admin || !emailConfigured()) {
    logError("account_create_not_configured", { serviceRole: Boolean(admin), email: emailConfigured() });
    return { ok: false, message: NOT_CONFIGURED };
  }

  const password = generatePassword();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: input.email,
    password,
    email_confirm: true,
  });
  if (createError) {
    if (createError.code === "email_exists") {
      return { ok: false, message: EMAIL_TAKEN };
    }
    // Supabase's message can quote the address, so log the code and status only.
    logError("account_create_failed", { code: createError.code, status: createError.status });
    return { ok: false, message: SAVE_FAILED };
  }
  const userId = created.user.id;

  const { data: saved, error: saveError } = await supabase
    .from("profiles")
    .update({ first_name: input.firstName, last_name: input.lastName, workshop_room_id: input.workshopRoomId })
    .eq("id", userId)
    .select(COLUMNS)
    .maybeSingle<ProfileRow>();
  if (saveError) {
    const saveFailure = failure("account_save_failed", saveError, ACCOUNT_ERRORS);
    return withRollback(admin, userId, saveFailure.ok ? SAVE_FAILED : saveFailure.message);
  }
  if (!saved) {
    logError("profile_missing", { userId });
    return withRollback(admin, userId, SAVE_FAILED);
  }

  const sent = await sendEmail({
    to: input.email,
    subject: "Twoje konto w SDS",
    text: accountEmail({ firstName: input.firstName, email: input.email, password, signInUrl }),
  });
  if (!sent.ok) {
    logError("account_email_failed", { userId });
    return withRollback(admin, userId, EMAIL_FAILED);
  }

  return success(toAccount(saved));
}

/** Deletes the half-made user and reports `message`, noting when the delete failed too. */
async function withRollback(admin: SupabaseClient, userId: string, message: string): Promise<ServiceResult<never>> {
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    logError("account_rollback_failed", { userId, code: error.code, status: error.status });
    return { ok: false, message: message + ROLLBACK_FAILED };
  }
  return { ok: false, message };
}

function accountEmail({
  firstName,
  email,
  password,
  signInUrl,
}: {
  firstName: string;
  email: string;
  password: string;
  signInUrl: string;
}) {
  return `Dzień dobry, ${firstName}!

Administrator utworzył dla Ciebie konto w aplikacji SDS.

Adres logowania: ${signInUrl}
E-mail: ${email}
Hasło: ${password}

Jeśli zgubisz hasło, poproś administratora o nowe.
`;
}
