import { describe, expect, it } from "vitest";
import { buildAnnouncement } from "@/lib/calendar";
import { button, detailsCard, escapeHtml, renderEmail } from "@/lib/email-template";
import { buildDigest } from "@/lib/reminders";
import type { CalendarEvent } from "@/types";

const event: CalendarEvent = {
  id: "e1",
  title: "Wycieczka <b>&</b>",
  startsOn: "2026-10-30",
  startsAt: "09:00",
  endsAt: null,
  note: "Kanapki",
  announcedAt: null,
  announcedBy: null,
  announceKind: null,
  notifiedAt: null,
  emailFailed: 0,
};

describe("email template", () => {
  it("escapes user text in the markup", () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
    expect(detailsCard([{ label: "A", value: "<script>" }], "calendar")).not.toContain("<script>");
  });

  it("renders a titled, tone-coloured document with a button", () => {
    const html = renderEmail({
      tone: "security",
      title: "Nowe hasło",
      preheader: "Podgląd",
      content: button("Zaloguj się", "https://sds.example/auth/signin", "security"),
    });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Nowe hasło");
    expect(html).toContain('href="https://sds.example/auth/signin"');
    expect(html).toContain('bgcolor="#a3221b"');
    expect(html).toContain("linear-gradient(120deg,#6e1611 0%,#a3221b 45%,#d4553a 100%)");
  });
});

describe("HTML versions", () => {
  it("calendar announcement escapes the title and links to the calendar only with an app URL", () => {
    const withLink = buildAnnouncement(event, "new", "https://sds.example").html;
    expect(withLink).toContain("Wycieczka &lt;b&gt;&amp;&lt;/b&gt;");
    expect(withLink).toContain('href="https://sds.example/calendar"');
    expect(buildAnnouncement(event, "new").html).not.toContain("href=");
  });

  it("digest lists every participant", () => {
    const { html } = buildDigest(
      [{ firstName: "Anna", lastName: "Kot", kind: "decision", dueDate: "2026-11-01" }],
      "2026-10-27",
    );
    expect(html).toContain("Anna Kot");
  });
});
