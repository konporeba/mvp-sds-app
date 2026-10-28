// HTML layout shared by every email the app sends. Table-based with inline styles, because
// Gmail and Outlook strip <style> blocks and ignore most modern CSS. The colours are the app's
// own (src/styles/global.css); each email kind gets an accent so they differ at a glance.
// Gradients go in background-image over a solid bgcolor/background, so clients that drop
// gradients (Outlook desktop) still show the strong colour.

export type EmailTone = "welcome" | "security" | "calendar" | "reminder";

interface Tone {
  /** Banner background, strong colour of the kind; the fallback for the gradients. */
  strong: string;
  /** Dark and light ends of the banner and button gradient, around `strong`. */
  deep: string;
  bright: string;
  /** Soft panel background. */
  soft: string;
  /** Text colour on the soft panel. */
  ink: string;
  icon: string;
  label: string;
}

const TONES: Record<EmailTone, Tone> = {
  welcome: {
    strong: "#3a5a40",
    deep: "#2f473a",
    bright: "#6a9468",
    soft: "#e7efe3",
    ink: "#2f5236",
    icon: "👋",
    label: "Nowe konto",
  },
  security: {
    strong: "#a3221b",
    deep: "#6e1611",
    bright: "#d4553a",
    soft: "#f8e6e4",
    ink: "#7d1913",
    icon: "🔑",
    label: "Bezpieczeństwo",
  },
  calendar: {
    strong: "#1c5799",
    deep: "#143f70",
    bright: "#3d8bd0",
    soft: "#e4edf7",
    ink: "#17467b",
    icon: "📅",
    label: "Kalendarz",
  },
  reminder: {
    strong: "#b8741a",
    deep: "#87520f",
    bright: "#d9962f",
    soft: "#fbefd9",
    ink: "#7a4f00",
    icon: "⏰",
    label: "Przypomnienie",
  },
};

function strongGradient({ deep, strong, bright }: Tone, angle = 120): string {
  return `linear-gradient(${angle}deg,${deep} 0%,${strong} 45%,${bright} 100%)`;
}

function softGradient({ soft }: Tone): string {
  return `linear-gradient(135deg,${soft} 0%,#ffffff 100%)`;
}

const FONT = "Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const HEADING_FONT = "'Plus Jakarta Sans',Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Plain paragraph. `html` is trusted markup, so callers escape what they interpolate. */
export function paragraph(html: string): string {
  return `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1c2a23;">${html}</p>`;
}

/** Bulletproof button: a padded, filled link that survives Outlook and Gmail. */
export function button(label: string, url: string, tone: EmailTone): string {
  const t = TONES[tone];
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 20px;"><tr>
<td align="center" bgcolor="${t.strong}" style="border-radius:12px;background:${t.strong};background-image:${strongGradient(t, 90)};box-shadow:0 6px 16px -6px ${t.strong};">
<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(label)} &rarr;</a>
</td></tr></table>`;
}

/** Rows of label/value in a soft, accent-bordered panel. Values are escaped here. */
export function detailsCard(rows: { label: string; value: string; mono?: boolean }[], tone: EmailTone): string {
  const t = TONES[tone];
  const { soft, strong, ink } = t;
  const body = rows
    .map(
      (row) => `<tr>
<td style="padding:10px 16px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${ink};width:34%;vertical-align:top;">${escapeHtml(row.label)}</td>
<td style="padding:10px 16px;font-size:16px;color:#1c2a23;vertical-align:top;${row.mono ? "font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-weight:700;letter-spacing:.02em;word-break:break-all;" : ""}">${escapeHtml(row.value)}</td>
</tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 20px;background:${soft};background-image:${softGradient(t)};border-left:4px solid ${strong};border-radius:12px;">${body}</table>`;
}

/** Highlighted note under the content (a warning, a hint). */
export function callout(html: string, tone: EmailTone): string {
  const t = TONES[tone];
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 16px;"><tr>
<td style="padding:12px 16px;background:${t.soft};background-image:${softGradient(t)};border-radius:12px;font-size:14px;line-height:1.55;color:${t.ink};">${html}</td>
</tr></table>`;
}

export interface Layout {
  tone: EmailTone;
  /** Big title in the banner. */
  title: string;
  /** Grey one-liner Gmail shows next to the subject. */
  preheader: string;
  /** Trusted HTML for the card body. */
  content: string;
  /** Closing line under the card, e.g. why the email was sent. */
  footnote?: string;
}

export function renderEmail({ tone, title, preheader, content, footnote }: Layout): string {
  const t = TONES[tone];
  const foot = footnote ?? "Ta wiadomość została wysłana automatycznie przez aplikację ŚDS. Nie odpowiadaj na nią.";
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f2f0ea;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f2f0ea;">${escapeHtml(preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f2f0ea" style="background:#f2f0ea;background-image:linear-gradient(180deg,#dfe8d6 0%,#ece9df 45%,#f2f0ea 100%);">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 4px 14px;font-family:${HEADING_FONT};font-size:15px;font-weight:700;color:#22352b;">
<span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:8px;background:#3a5a40;background-image:linear-gradient(135deg,#6a9468 0%,#3a5a40 55%,#2f473a 100%);color:#ffffff;font-size:15px;vertical-align:middle;">🏠</span>
<span style="vertical-align:middle;padding-left:8px;">ŚDS Mszana Górna</span>
</td></tr>
<tr><td style="background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e1e5dc;box-shadow:0 12px 32px -16px rgba(34,53,43,.35);">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td bgcolor="${t.strong}" style="background:${t.strong};background-image:${strongGradient(t)};padding:32px 32px 30px;border-radius:20px 20px 0 0;">
<div style="font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#ffffff;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.18);">${t.icon}&nbsp; ${escapeHtml(t.label)}</span></div>
<div style="margin-top:12px;font-family:${HEADING_FONT};font-size:26px;line-height:1.25;font-weight:700;color:#ffffff;">${escapeHtml(title)}</div>
</td></tr>
<tr><td height="4" bgcolor="${t.bright}" style="height:4px;line-height:4px;font-size:0;background:${t.bright};background-image:linear-gradient(90deg,${t.bright} 0%,${t.soft} 100%);">&nbsp;</td></tr>
<tr><td style="padding:28px 32px 12px;font-family:${FONT};">${content}</td></tr>
</table>
</td></tr>
<tr><td style="padding:18px 8px 0;font-family:${FONT};font-size:12px;line-height:1.5;text-align:center;color:#56635b;">${escapeHtml(foot)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
