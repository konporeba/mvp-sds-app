import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { accountName, resetCaregiverPassword } from "@/lib/services/accounts";

// Admin-only: the middleware rejects everyone else on /api/admin.
// Sets a new password, ends the caregiver's sessions and emails the password (see resetCaregiverPassword).
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: (supabase, id) =>
      resetCaregiverPassword({
        supabase,
        id,
        signInUrl: new URL("/auth/signin", context.url.origin).toString(),
      }),
    done: (account) => ({
      path: `/admin/accounts/${account.id}`,
      notice: `Zresetowano hasło: ${accountName(account)}. Nowe hasło wysłano na adres e-mail użytkownika.`,
    }),
    failurePath: (id) => `/admin/accounts/${id}`,
  });
