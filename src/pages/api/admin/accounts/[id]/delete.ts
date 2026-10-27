import type { APIRoute } from "astro";
import { adminAction } from "@/lib/admin-action";
import { accountName, deleteCaregiver } from "@/lib/services/accounts";

// Admin-only: the middleware rejects everyone else on /api/admin. Only caregiver accounts can be removed.
export const POST: APIRoute = (context) =>
  adminAction(context, {
    run: deleteCaregiver,
    done: (account) => ({ path: "/admin/accounts", notice: `Usunięto konto: ${accountName(account)}.` }),
    failurePath: (id) => `/admin/accounts/${id}`,
  });
