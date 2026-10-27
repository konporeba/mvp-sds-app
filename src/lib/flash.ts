import type { APIContext, AstroCookies } from "astro";

// Admin forms post natively and redirect back. The outcome (and, after a failed save,
// what was typed) rides in a one-shot cookie instead of the URL, so participant names
// and dates never reach browser history or request logs. The cookie is scoped to the pages
// that read it: /admin, or ACCOUNT_PATH for "Moje konto".
const COOKIE = "sds_flash";
const PATH = "/admin";
export const ACCOUNT_PATH = "/account";

export interface Flash {
  notice?: string;
  error?: string;
  /** The submitted form fields, present only when a save failed. */
  values?: Record<string, string>;
}

export function setFlash(context: Pick<APIContext, "cookies" | "url">, flash: Flash, path = PATH) {
  context.cookies.set(COOKIE, flash, {
    path,
    httpOnly: true,
    sameSite: "lax",
    secure: context.url.protocol === "https:",
    maxAge: 60,
  });
}

/** Reads the flash once and clears it. Call from page frontmatter, before rendering starts. */
export function takeFlash(cookies: AstroCookies, path = PATH): Flash {
  const cookie = cookies.get(COOKIE);
  if (!cookie) return {};
  cookies.delete(COOKIE, { path });

  let parsed: unknown;
  try {
    parsed = cookie.json();
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null) return {};
  const { notice, error, values } = parsed as Record<string, unknown>;
  return {
    notice: typeof notice === "string" ? notice : undefined,
    error: typeof error === "string" ? error : undefined,
    values:
      typeof values === "object" && values !== null
        ? Object.fromEntries(
            Object.entries(values).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
          )
        : undefined,
  };
}
