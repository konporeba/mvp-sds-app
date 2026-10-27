import { EMAIL_FROM, EMAIL_TRANSPORT, MAILPIT_URL, RESEND_API_KEY } from "astro:env/server";
import { logError } from "@/lib/log";
import { success, type ServiceResult } from "@/lib/services/result";

// Email (plain text with an optional HTML version) through Resend (production) or the local stack's Mailpit (development
// and CI). Production never sets EMAIL_TRANSPORT, so it always uses Resend; Mailpit is
// refused unless it runs on this machine.

export interface Email {
  to: string;
  subject: string;
  text: string;
  /** Rich version; clients that cannot show it fall back to `text`. */
  html?: string;
}

const NOT_CONFIGURED = "Wysyłanie e-maili nie jest skonfigurowane.";
const SEND_FAILED = "Nie udało się wysłać e-maila. Spróbuj ponownie.";

const RESEND_URL = "https://api.resend.com/emails";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
// A hung provider must fail like any other send error, so the new account is rolled back.
const SEND_TIMEOUT_MS = 10_000;

function localMailpit(): URL | null {
  if (!MAILPIT_URL) return null;
  try {
    const url = new URL("/api/v1/send", MAILPIT_URL);
    return LOOPBACK_HOSTS.has(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** "SDS <no-reply@example.org>" → name and address; a bare address has no name. */
function parseSender(from: string): { Name?: string; Email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return match ? { Name: match[1] || undefined, Email: match[2] } : { Email: from.trim() };
}

function buildRequest(email: Email): { url: string; init: RequestInit } | null {
  if (!EMAIL_FROM) return null;

  if (EMAIL_TRANSPORT === "mailpit") {
    const url = localMailpit();
    if (!url) return null;
    return {
      url: url.toString(),
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          From: parseSender(EMAIL_FROM),
          To: [{ Email: email.to }],
          Subject: email.subject,
          Text: email.text,
          HTML: email.html,
        }),
      },
    };
  }

  if (!RESEND_API_KEY) return null;
  return {
    url: RESEND_URL,
    init: {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html,
      }),
    },
  };
}

/** Whether email can be sent at all with the current configuration. */
export function emailConfigured(): boolean {
  return Boolean(EMAIL_FROM) && (EMAIL_TRANSPORT === "mailpit" ? localMailpit() !== null : Boolean(RESEND_API_KEY));
}

export async function sendEmail(email: Email): Promise<ServiceResult> {
  const request = buildRequest(email);
  if (!request) {
    logError("email_not_configured", { transport: EMAIL_TRANSPORT });
    return { ok: false, message: NOT_CONFIGURED };
  }

  try {
    const response = await fetch(request.url, { ...request.init, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    if (!response.ok) {
      // The response body may echo the recipient; log the status only.
      logError("email_send_failed", { transport: EMAIL_TRANSPORT, status: response.status });
      return { ok: false, message: SEND_FAILED };
    }
  } catch (error) {
    logError("email_send_failed", {
      transport: EMAIL_TRANSPORT,
      message: error instanceof Error ? error.message : "unknown error",
    });
    return { ok: false, message: SEND_FAILED };
  }
  return success(undefined);
}
