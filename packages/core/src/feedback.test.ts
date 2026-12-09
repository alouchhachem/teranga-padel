import { describe, expect, it } from "vitest";
import {
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  feedbackAdminEmail,
  feedbackContextLine,
  feedbackReplyEmail,
  feedbackSchema,
  feedbackTitle,
  parseFeedbackContext,
  screenshotError,
  screenshotPath,
} from "./feedback";
import { ALL_LOCALES, i18nFr, testI18n, trFr } from "./test-i18n";

const context = { route: "/tournoi/x/planning", platform: "ios" as const, appVersion: "1.0.0", locale: "fr", tournamentName: "Open du Lac", device: "iPhone" };

describe("demande", () => {
  it("message obligatoire, longueur raisonnable", () => {
    const base = { kind: "idea" as const, replyByEmail: true, screenshotPath: null, context };
    expect(feedbackSchema.safeParse({ ...base, message: "Imprimer les feuilles de match" }).success).toBe(true);
    const short = feedbackSchema.safeParse({ ...base, message: "  ab  " });
    expect(short.success).toBe(false);
    expect(trFr(short.error?.issues[0]?.message)).toContain("5");
    expect(feedbackSchema.safeParse({ ...base, message: "x".repeat(2001) }).success).toBe(false);
    expect(feedbackSchema.safeParse({ ...base, message: "Bonjour à tous", kind: "autre" }).success).toBe(false);
    expect(feedbackSchema.safeParse({ ...base, message: "Bonjour à tous", context: { ...context, platform: "windows" } }).success).toBe(false);
  });

  it("capture : PNG, JPEG ou WebP, 5 Mo au plus, dans le dossier du compte", () => {
    expect(screenshotError({ size: 1000, type: "image/png" })).toBeNull();
    expect(screenshotError({ size: 1000, type: "image/gif" })).toBe("feedback.form.screenshotType");
    expect(screenshotError({ size: FEEDBACK_SCREENSHOT_MAX_BYTES + 1, type: "image/jpeg" })).toBe("feedback.form.screenshotTooBig");
    expect(screenshotPath("u1", "f1", "image/jpeg")).toBe("u1/f1.jpg");
    expect(screenshotPath("u1", "f1", "application/pdf")).toBeNull();
  });

  it("titre : première ligne raccourcie", () => {
    expect(feedbackTitle("Imprimer les feuilles\nde match")).toBe("Imprimer les feuilles");
    expect(feedbackTitle("x".repeat(100), 10)).toBe("xxxxxxxxx…");
  });

  it("contexte lisible, sans valeur inconnue", () => {
    expect(feedbackContextLine(i18nFr, context)).toBe("app iOS 1.0.0 · iPhone · /tournoi/x/planning · Open du Lac · français");
    expect(parseFeedbackContext({ platform: "windows", route: 3, locale: "en" })).toEqual({
      route: undefined,
      platform: undefined,
      appVersion: undefined,
      locale: "en",
      tournamentId: null,
      tournamentName: null,
      device: undefined,
    });
    expect(parseFeedbackContext(null)).toEqual({});
  });
});

describe("e-mails", () => {
  const admin = {
    kind: "bug" as const,
    message: "Le score ne s'enregistre pas <b>sans réseau</b>",
    author: "Léa Martin",
    authorEmail: "lea@example.com",
    replyByEmail: true,
    context,
    inboxUrl: "https://tournaone.com/mon-espace/admin/retours",
  };

  it("notification à l'administrateur dans les 6 langues, HTML échappé", () => {
    for (const locale of ALL_LOCALES) {
      const mail = feedbackAdminEmail(testI18n(locale), admin);
      expect(mail.subject).toContain("Teranga Padel");
      expect(mail.text).toContain("lea@example.com");
      expect(mail.text).toContain(admin.inboxUrl);
      expect(mail.html).not.toContain("<b>sans");
      expect(mail.html).toContain("&lt;b&gt;sans réseau&lt;/b&gt;");
    }
    expect(feedbackAdminEmail(i18nFr, admin).subject).toBe("[Teranga Padel] 🐞 Problème : Le score ne s'enregistre pas <b>sans réseau</b>");
  });

  it("réponse à l'auteur, dans sa langue", () => {
    const data = { name: "Léa", message: "Imprimer les feuilles", reply: "C'est prévu !", status: "planned" as const, requestsUrl: "https://tournaone.com/en/mon-espace/retours" };
    const fr = feedbackReplyEmail(i18nFr, data);
    expect(fr.subject).toBe("Réponse à votre message : Imprimer les feuilles");
    expect(fr.text).toContain("Statut : Prévu");
    const en = feedbackReplyEmail(testI18n("en"), data);
    expect(en.text).toContain("Hello Léa,");
    expect(en.text).toContain("Status: Planned");
    for (const locale of ALL_LOCALES) expect(feedbackReplyEmail(testI18n(locale), data).html).toContain("C'est prévu !");
  });
});
