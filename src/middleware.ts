import { isAuthApiError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { defineMiddleware } from "astro:middleware";
import { logError } from "@/lib/log";
import { fullName } from "@/lib/services/profile";
import { createClient } from "@/lib/supabase";
import { isUserRole } from "@/types";

const WORKSHOP_PATH = "/workshop";
const PROTECTED_ROUTES = ["/dashboard", WORKSHOP_PATH, "/participants", "/calendar", "/admin", "/account"];
const ADMIN_ROUTES = ["/admin", "/api/admin"];
// JSON endpoints for any signed-in user: they answer 401/403 as JSON instead of redirecting.
const STAFF_API_ROUTES = ["/api/attendance", "/api/moves", "/api/locations", "/api/tours"];
const SIGNIN_PATH = "/auth/signin";

// What getUser() answers for a session the admin ended (password reset) or that expired: a normal sign-out.
const ENDED_SESSION_CODES = new Set(["session_not_found", "refresh_token_not_found"]);

const NO_ACCESS = "Twoje konto nie ma dostępu. Skontaktuj się z administratorem.";
const ACCESS_CHECK_FAILED = "Nie udało się sprawdzić uprawnień. Spróbuj ponownie.";

function matches(pathname: string, routes: string[]) {
  return routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

function isEndedSession(error: unknown) {
  return isAuthApiError(error) && error.status < 500 && ENDED_SESSION_CODES.has(error.code ?? "");
}

function signinWithError(message: string) {
  return `${SIGNIN_PATH}?error=${encodeURIComponent(message)}`;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const supabase = createClient(context.request.headers, context.cookies);
  const { pathname } = context.url;

  context.locals.user = null;
  context.locals.role = null;
  context.locals.name = null;

  if (supabase) {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError && !isAuthSessionMissingError(userError) && !isEndedSession(userError)) {
      logError("get_user_failed", { code: userError.code, status: userError.status, message: userError.message });
    }
    context.locals.user = user ?? null;

    if (user) {
      const { data, error } = await supabase
        .from("profiles")
        .select("role, first_name, last_name")
        .eq("id", user.id)
        .maybeSingle<{ role: string; first_name: string | null; last_name: string | null }>();

      if (error) {
        logError("role_lookup_failed", { userId: user.id, code: error.code, message: error.message });
      } else if (!data) {
        // Fail closed: an account without a profile has no role and no access.
        logError("profile_missing", { userId: user.id });
        await supabase.auth.signOut();
        context.locals.user = null;
        if (matches(pathname, STAFF_API_ROUTES)) {
          return Response.json({ error: NO_ACCESS }, { status: 401 });
        }
        if (pathname !== SIGNIN_PATH) {
          return context.redirect(signinWithError(NO_ACCESS));
        }
      } else if (isUserRole(data.role)) {
        context.locals.role = data.role;
        context.locals.name = fullName(data.first_name, data.last_name);
      }
      // On a query error the role stays null: access is denied below, but the
      // session is kept so a transient database error does not sign everyone out.
    }
  }

  if (matches(pathname, PROTECTED_ROUTES)) {
    if (!context.locals.user) {
      return context.redirect(SIGNIN_PATH);
    }
    if (!context.locals.role) {
      return context.redirect(signinWithError(ACCESS_CHECK_FAILED));
    }
  }

  if (matches(pathname, STAFF_API_ROUTES)) {
    if (!context.locals.user) {
      return Response.json({ error: "Zaloguj się ponownie." }, { status: 401 });
    }
    // The role is missing only when its lookup failed (a missing profile was answered above):
    // a temporary failure, so 503 lets the offline queue retry instead of dropping the tap.
    if (!context.locals.role) {
      return Response.json({ error: ACCESS_CHECK_FAILED }, { status: 503 });
    }
  }

  if (matches(pathname, ADMIN_ROUTES) && context.locals.role !== "admin") {
    if (pathname.startsWith("/api/")) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    return context.redirect("/dashboard");
  }

  return next();
});
