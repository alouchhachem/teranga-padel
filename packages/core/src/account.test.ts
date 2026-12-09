import { describe, expect, it } from "vitest";
import { ALL_LOCALES, i18nFr, testI18n } from "./test-i18n";
import { accountDeletedEmail, deletionConfirmed, deletionTransfers, inactiveAccountEmail } from "./account";

describe("suppression du compte", () => {
  it("mot de confirmation : casse et espaces ignorés, rien d'autre", () => {
    expect(deletionConfirmed("supprimer", "SUPPRIMER", "fr")).toBe(true);
    expect(deletionConfirmed("  Supprimer ", "SUPPRIMER", "fr")).toBe(true);
    expect(deletionConfirmed("supprime", "SUPPRIMER", "fr")).toBe(false);
    expect(deletionConfirmed("", "", "fr")).toBe(false);
    expect(deletionConfirmed("löschen", "LÖSCHEN", "de")).toBe(true);
    expect(deletionConfirmed("usuń", "USUŃ", "pl")).toBe(true);
  });

  it("mot de confirmation traduit dans chaque langue", () => {
    for (const locale of ALL_LOCALES) {
      const i18n = testI18n(locale);
      const word = i18n.t("account.delete.confirmWord");
      expect(word.length).toBeGreaterThan(2);
      expect(deletionConfirmed(word.toLowerCase(), word, locale)).toBe(true);
    }
  });

  it("transferts : seulement vers un co-organisateur du tournoi", () => {
    const tournaments = [
      { id: "t1", candidates: [{ userId: "camille" }] },
      { id: "t2", candidates: [] },
      { id: "t3", candidates: [{ userId: "jo" }] },
    ];
    expect(deletionTransfers(tournaments, { t1: "camille", t2: "camille", t3: null, t4: "x" })).toEqual({ t1: "camille" });
    expect(deletionTransfers(tournaments, { t3: "camille" })).toEqual({});
  });

  it("e-mail de confirmation dans chaque langue", () => {
    const mail = accountDeletedEmail(i18nFr, { name: "Jules", email: "jules@exemple.fr", url: "https://tournaone.com/" });
    expect(mail.subject).toBe("Votre compte Teranga Padel a été supprimé");
    expect(mail.text).toContain("Bonjour Jules,");
    expect(mail.text).toContain("jules@exemple.fr");
    expect(mail.html).toContain("https://tournaone.com/");
    for (const locale of ALL_LOCALES) {
      expect(accountDeletedEmail(testI18n(locale), { name: "Jo", email: "jo@x.fr", url: "https://x" }).text).toContain("jo@x.fr");
    }
  });
});

describe("compte inactif", () => {
  const data = {
    name: "Jules",
    email: "jules@exemple.fr",
    deleteOn: "2029-12-25",
    lastActivity: "2026-11-21",
    tournaments: 2,
    url: "https://tournaone.com/connexion",
  };

  it("e-mail d'avertissement : date de suppression, dernière connexion, tournois", () => {
    const mail = inactiveAccountEmail(i18nFr, data);
    expect(mail.subject).toBe("Votre compte Teranga Padel sera supprimé le 25 décembre 2029");
    expect(mail.text).toContain("Bonjour Jules,");
    expect(mail.text).toContain("(jules@exemple.fr) depuis le 21 novembre 2026");
    expect(mail.text).toContain("Les 2 tournois dont vous êtes l'organisateur");
    expect(mail.text).toContain("Me connecter : https://tournaone.com/connexion");
    expect(mail.html).toContain('href="https://tournaone.com/connexion"');
    const alone = inactiveAccountEmail(i18nFr, { ...data, name: "", tournaments: 0 });
    expect(alone.text.startsWith("Bonjour,")).toBe(true);
    expect(alone.text).not.toContain("tournoi");
  });

  it("e-mail d'avertissement dans chaque langue", () => {
    for (const locale of ALL_LOCALES) {
      const mail = inactiveAccountEmail(testI18n(locale), { ...data, tournaments: 1 });
      expect(mail.subject).toContain("2029");
      expect(mail.text).toContain("jules@exemple.fr");
      expect(mail.text).toContain("2026");
      expect(mail.text).not.toContain("{");
    }
  });
});
