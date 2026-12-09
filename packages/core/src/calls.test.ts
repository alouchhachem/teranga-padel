import { describe, expect, it } from "vitest";
import { ALL_LOCALES, i18nFr, testI18n } from "./test-i18n";
import {
  announcementSchema,
  announcementSummary,
  callButtonKey,
  callEmail,
  callHeadline,
  callPreviewText,
  callSettingsSchema,
  deliveryLabel,
  notificationTarget,
  parseCallOverview,
  parseCallResult,
  parseMatchCalls,
  parsePublicAnnouncements,
  tickerAnnouncements,
  type CallDelivery,
} from "./calls";

const d = (patch: Partial<CallDelivery>): CallDelivery => ({ label: "Issa / Zein", channel: "push", status: "ok", reason: null, error: null, ...patch });

describe("appel des équipes", () => {
  it("détail par équipe : notification reçue, e-mail envoyé, sans compte", () => {
    expect(deliveryLabel(i18nFr, d({}))).toEqual({ how: "🔔 Notification", state: "Reçu", note: null, tone: "ok" });
    expect(deliveryLabel(i18nFr, d({ channel: "email", reason: "no_device" }))).toMatchObject({ how: "✉️ E-mail (pas l'app)", state: "Envoyé", tone: "sent" });
    expect(deliveryLabel(i18nFr, d({ channel: "email", reason: "push_off", status: "pending" }))).toMatchObject({ how: "✉️ E-mail (notifications coupées)", state: "Envoi…" });
    expect(deliveryLabel(i18nFr, d({ channel: "none", status: "skipped", reason: "no_account" }))).toMatchObject({ how: "Sans compte", note: "À appeler au micro", tone: "muted" });
  });

  it("e-mails pas encore configurés : « Non envoyé » avec la raison", () => {
    expect(deliveryLabel(i18nFr, d({ channel: "email", status: "failed", reason: "push_failed", error: "email_disabled" }))).toEqual({
      how: "✉️ E-mail (notification non reçue)",
      state: "Non envoyé",
      note: "L'envoi d'e-mails n'est pas encore configuré.",
      tone: "warning",
    });
    expect(deliveryLabel(i18nFr, d({ status: "failed", error: "push_error" })).note).toBe("La notification n'a pas pu partir.");
  });

  it("en-tête : appel, rappel n° 2, rappel automatique, auteur", () => {
    const at = "2026-11-19T12:42:00Z"; // 13:42 à Paris
    expect(callHeadline(i18nFr, { kind: "call", number: 1, createdAt: at, createdByName: null })).toBe("Appel envoyé à 12:42");
    expect(callHeadline(i18nFr, { kind: "call", number: 2, createdAt: at, createdByName: "Marc" })).toBe("Rappel envoyé à 12:42 (appel n° 2) · par Marc");
    expect(callHeadline(testI18n("en"), { kind: "reminder", number: 1, createdAt: at, createdByName: null })).toBe("Automatic reminder sent at 12:42");
  });

  it("bouton : « Appeler » puis « Rappeler » (un rappel automatique ne compte pas)", () => {
    expect(callButtonKey([])).toBe("call");
    expect(callButtonKey([{ kind: "reminder" }])).toBe("call");
    expect(callButtonKey([{ kind: "call" }])).toBe("recall");
  });

  it("prévision avant l'appel, au pluriel", () => {
    expect(
      callPreviewText(i18nFr, [
        { label: "A", channel: "push", reason: null },
        { label: "B", channel: "email", reason: "no_device" },
      ]),
    ).toBe("1 équipe recevra une notification, 1 équipe sans l'app recevra un e-mail.");
    expect(callPreviewText(i18nFr, [{ label: "A", channel: "none", reason: "no_account" }, { label: "B", channel: "none", reason: "no_account" }])).toBe(
      "2 équipes à appeler au micro (ni compte ni e-mail).",
    );
    expect(callPreviewText(i18nFr, [])).toBe("");
  });

  it("résumé d'une annonce", () => {
    const deliveries = [d({}), d({}), d({ channel: "email" }), d({ channel: "none", status: "skipped", reason: "no_account" })];
    expect(announcementSummary(i18nFr, deliveries)).toBe("Envoyée à 3 destinataires (2 notifications, 1 e-mail, 1 sans compte ni e-mail)");
    for (const l of ALL_LOCALES) expect(announcementSummary(testI18n(l), deliveries)).toMatch(/3/);
  });

  it("lecture des réponses de la base", () => {
    expect(parseCallResult({ status: "too_soon", retry_in: 42 })).toEqual({ status: "too_soon", retryIn: 42 });
    expect(parseCallResult({ status: "limit" })).toEqual({ status: "limit" });
    const calls = parseMatchCalls({
      calls: [{ id: "c1", kind: "call", number: 1, created_at: "2026-11-19T12:42:00Z", created_by_name: "Marc", deliveries: [{ label: "A", channel: "push", status: "ok" }] }],
      preview: [{ label: "A", channel: "push", reason: null }],
      retry_in: 0,
      reminder_minutes: 10,
    });
    expect(calls.calls[0]).toMatchObject({ id: "c1", createdByName: "Marc", deliveries: [{ label: "A", channel: "push", status: "ok", reason: null, error: null }] });
    expect(calls.reminderMinutes).toBe(10);
    expect(parseCallOverview({ reach: { teams: 4, push: 1, email: 2, no_account: 1 } }).reach).toEqual({ teams: 4, push: 1, email: 2, noAccount: 1, unreachable: 0 });
    expect(parsePublicAnnouncements([{ id: "a", message: "Coucou", draw_id: null, draw_name: null, created_at: "x" }, { id: "b" }])).toHaveLength(1);
  });

  it("réglages et annonce validés", () => {
    expect(callSettingsSchema.safeParse({ reminderMinutes: 10, emailFallback: true }).success).toBe(true);
    expect(callSettingsSchema.safeParse({ reminderMinutes: 7, emailFallback: true }).success).toBe(false);
    expect(callSettingsSchema.safeParse({ reminderMinutes: null, emailFallback: false }).success).toBe(true);
    expect(announcementSchema.safeParse({ message: "  ", drawId: null }).success).toBe(false);
    expect(announcementSchema.safeParse({ message: "x".repeat(281), drawId: null }).success).toBe(false);
    expect(announcementSchema.safeParse({ message: "Remise des prix", drawId: null }).success).toBe(true);
  });
});

describe("annonces : bandeau de l'écran TV", () => {
  const now = new Date("2026-11-19T18:00:00Z");
  const list = [
    { id: "1", message: "Poules : terrains 4 et 5", drawId: "d", drawName: "P500", createdAt: "2026-11-19T17:00:00Z" },
    { id: "2", message: "Remise des prix à 21:00", drawId: null, drawName: null, createdAt: "2026-11-19T12:00:00Z" },
    { id: "3", message: "Hier", drawId: null, drawName: null, createdAt: "2026-11-18T12:00:00Z" },
  ];
  it("annonce des réglages d'abord, puis les annonces du jour (tableau en tête)", () => {
    expect(tickerAnnouncements("Buvette ouverte", list, now)).toEqual(["Buvette ouverte", "P500 · Poules : terrains 4 et 5", "Remise des prix à 21:00"]);
    expect(tickerAnnouncements("", list, now)).toEqual(["P500 · Poules : terrains 4 et 5", "Remise des prix à 21:00"]);
    expect(tickerAnnouncements("Remise des prix à 21:00", list.slice(1, 2), now)).toEqual(["Remise des prix à 21:00"]);
  });
});

describe("notification touchée", () => {
  it("ouvre le match, ou le tournoi ; données invalides ignorées", () => {
    expect(notificationTarget({ type: "call", slug: "open-du-lac", matchId: "6f9619ff-8b86-4d11-b42d-00c04fc964ff" })).toEqual({
      slug: "open-du-lac",
      matchId: "6f9619ff-8b86-4d11-b42d-00c04fc964ff",
    });
    expect(notificationTarget({ type: "announcement", slug: "open-du-lac" })).toEqual({ slug: "open-du-lac", matchId: null });
    expect(notificationTarget({ slug: "../../etc" })).toBeNull();
    expect(notificationTarget(null)).toBeNull();
  });
});

describe("e-mail de secours", () => {
  it("même texte que la notification, lien, raison, dans la langue du joueur", () => {
    const mail = callEmail(i18nFr, {
      title: "📣 C'est à vous ! Court 4",
      body: "Issa / Zein – Sagne / Diene · P500 Hommes. Votre match commence à 13:50, rendez-vous sur le terrain.",
      tournament: "Open du Lac",
      url: "https://tournaone.com/t/open/direct?match=1",
      kind: "call",
      reason: "no_device",
    });
    expect(mail.subject).toBe("📣 C'est à vous ! Court 4 · Open du Lac");
    expect(mail.text).toContain("Voir le match : https://tournaone.com/t/open/direct?match=1");
    expect(mail.text).toContain("l'app Teranga Padel n'est pas sur votre téléphone");
    expect(mail.html).toContain("Mon espace → Notifications");
    for (const l of ALL_LOCALES) {
      const i18n = testI18n(l);
      const m = callEmail(i18n, { title: "T", body: "B", tournament: "X", url: "https://x", kind: "announcement", reason: "push_off" });
      expect(m.subject).toBe("T · X");
      expect(m.text.length).toBeGreaterThan(40);
    }
  });
});
