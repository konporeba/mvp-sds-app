import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { emailConfigured, sendEmail } from "@/lib/email";
import { button, callout, detailsCard, escapeHtml, paragraph, renderEmail } from "@/lib/email-template";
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
const NOT_CONFIGURED =
  "Tworzenie kont i resetowanie haseł nie jest skonfigurowane (klucz serwisowy lub wysyłka e-maili).";
const EMAIL_TAKEN = "Konto z tym adresem e-mail już istnieje.";
const NOT_ALLOWED = "Tylko administrator może tworzyć konta.";
const DELETE_NOT_ALLOWED = "Tylko administrator może usuwać konta.";
const RESET_NOT_ALLOWED = "Tylko administrator może resetować hasła.";
const RESET_INCOMPLETE = "Nie udało się dokończyć resetu hasła. Zresetuj hasło ponownie.";
const RESET_EMAIL_FAILED =
  "Hasło zostało zmienione, ale e-mail nie został wysłany. Użytkownik nie może się zalogować — zresetuj hasło ponownie.";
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

/**
 * The service-role client bypasses RLS, so first confirm through the caller's own session that
 * they are the admin: the route guard must not be the only line of defence. Also checks that
 * the service key and email are configured.
 */
async function requireAdmin(
  supabase: SupabaseClient,
  notAllowed: string,
  { needsEmail = true }: { needsEmail?: boolean } = {},
): Promise<ServiceResult<SupabaseClient>> {
  const roleCheck: { data: unknown; error: PostgrestError | null } = await supabase.rpc("is_admin");
  if (roleCheck.error) {
    logError("account_admin_check_failed", { code: roleCheck.error.code, message: roleCheck.error.message });
    return { ok: false, message: SAVE_FAILED };
  }
  if (roleCheck.data !== true) {
    return { ok: false, message: notAllowed };
  }

  const admin = createAdminClient();
  if (!admin || (needsEmail && !emailConfigured())) {
    logError("account_not_configured", { serviceRole: Boolean(admin), email: emailConfigured() });
    return { ok: false, message: NOT_CONFIGURED };
  }
  return success(admin);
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
  const checked = await requireAdmin(supabase, NOT_ALLOWED);
  if (!checked.ok) return checked;
  const admin = checked.data;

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
    html: credentialsHtml("welcome", { firstName: input.firstName, email: input.email, password, signInUrl }),
  });
  if (!sent.ok) {
    logError("account_email_failed", { userId });
    return withRollback(admin, userId, EMAIL_FAILED);
  }

  return success(toAccount(saved));
}

interface ResetPassword {
  /** The signed-in admin's client. */
  supabase: SupabaseClient;
  id: string;
  /** Absolute sign-in URL for the email. */
  signInUrl: string;
}

/**
 * Sets a new generated password, ends the caregiver's sessions, then emails the password.
 * The email goes last because it cannot be recalled. Unlike account creation there is nothing
 * to roll back: the old password and sessions are already dead, so when a later step fails the
 * admin is told to reset again (the user stays locked out until a reset succeeds).
 */
export async function resetCaregiverPassword({
  supabase,
  id,
  signInUrl,
}: ResetPassword): Promise<ServiceResult<CaregiverAccount>> {
  const checked = await requireAdmin(supabase, RESET_NOT_ALLOWED);
  if (!checked.ok) return checked;
  const admin = checked.data;

  const found = await getCaregiver(supabase, id);
  if (!found.ok) return { ok: false, message: SAVE_FAILED };
  const account = found.data;
  if (!account?.email) return { ok: false, message: NOT_FOUND };

  const password = generatePassword();
  const { error: updateError } = await admin.auth.admin.updateUserById(id, { password });
  if (updateError) {
    logError("password_reset_failed", { userId: id, code: updateError.code, status: updateError.status });
    return { ok: false, message: SAVE_FAILED };
  }

  const { error: sessionsError } = await supabase.rpc("end_user_sessions", { target: id });
  if (sessionsError) {
    logError("password_reset_sessions_failed", { userId: id, code: sessionsError.code });
    return { ok: false, message: RESET_INCOMPLETE };
  }

  const sent = await sendEmail({
    to: account.email,
    subject: "Nowe hasło do SDS",
    text: resetEmail({ firstName: account.firstName, email: account.email, password, signInUrl }),
    html: credentialsHtml("security", { firstName: account.firstName, email: account.email, password, signInUrl }),
  });
  if (!sent.ok) {
    logError("password_reset_email_failed", { userId: id });
    return { ok: false, message: RESET_EMAIL_FAILED };
  }

  return success(account);
}

/**
 * Removes a caregiver's account for good: the login, the profile and their "seen" marker. What
 * they recorded stays (attendance marks, moves and calendar events only lose the author link).
 * Only caregivers can be removed: the lookup is by role, so the admin account is untouchable.
 */
export async function deleteCaregiver(supabase: SupabaseClient, id: string): Promise<ServiceResult<CaregiverAccount>> {
  const checked = await requireAdmin(supabase, DELETE_NOT_ALLOWED, { needsEmail: false });
  if (!checked.ok) return checked;

  const found = await getCaregiver(supabase, id);
  if (!found.ok) return { ok: false, message: SAVE_FAILED };
  const account = found.data;
  if (!account) return { ok: false, message: NOT_FOUND };

  const { error } = await checked.data.auth.admin.deleteUser(id);
  if (error) {
    logError("account_delete_failed", { userId: id, code: error.code, status: error.status });
    return { ok: false, message: SAVE_FAILED };
  }
  return success(account);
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

function resetEmail({
  firstName,
  email,
  password,
  signInUrl,
}: {
  firstName: string | null;
  email: string;
  password: string;
  signInUrl: string;
}) {
  return `Dzień dobry${firstName ? `, ${firstName}` : ""}!

Administrator zresetował Twoje hasło w aplikacji SDS. Zostałeś(-aś) wylogowany(-a) na wszystkich urządzeniach.

Adres logowania: ${signInUrl}
E-mail: ${email}
Hasło: ${password}

Jeśli zgubisz hasło, poproś administratora o nowe.
`;
}

/** HTML twin of accountEmail (welcome) and resetEmail (security): the same facts, with a sign-in button. */
function credentialsHtml(
  tone: "welcome" | "security",
  {
    firstName,
    email,
    password,
    signInUrl,
  }: { firstName: string | null; email: string; password: string; signInUrl: string },
) {
  const welcome = tone === "welcome";
  const hello = `Dzień dobry${firstName ? `, <strong>${escapeHtml(firstName)}</strong>` : ""}!`;
  const intro = welcome
    ? "Administrator utworzył dla Ciebie konto w aplikacji <strong>ŚDS</strong>. Poniżej znajdziesz dane do pierwszego logowania."
    : "Administrator zresetował Twoje hasło w aplikacji <strong>ŚDS</strong>. Zostałeś(-aś) wylogowany(-a) na wszystkich urządzeniach.";
  const content = [
    paragraph(hello),
    paragraph(intro),
    detailsCard(
      [
        { label: "E-mail", value: email },
        { label: "Hasło", value: password, mono: true },
      ],
      tone,
    ),
    button("Zaloguj się", signInUrl, tone),
    callout("🔒 Nie przekazuj nikomu hasła. Jeśli je zgubisz, poproś administratora o nowe.", tone),
  ].join("\n");
  return renderEmail({
    tone,
    title: welcome ? "Witaj w ŚDS!" : "Nowe hasło do ŚDS",
    preheader: welcome ? "Twoje konto jest gotowe — zaloguj się." : "Twoje hasło zostało zmienione.",
    content,
  });
}
