import { describe, expect, it } from "vitest";
import { ALL_LOCALES, i18nFr, testI18n, trFr } from "./test-i18n";
import {
  GUEST_LIMITS,
  cancelRegistrationPath,
  guestRegistrationEmail,
  isCancelToken,
  isDeviceId,
  isHoneypotFilled,
  isTeamOrigin,
  registrationDecisionEmail,
  registrationFeeLine,
  signUpPath,
  teamOriginLabel,
  validateGuestRegistration,
  type GuestRegistrationFormValues,
} from "./guest-registration";
import { validateRegistration } from "./registration";

const pair = (overrides: Partial<GuestRegistrationFormValues> = {}): GuestRegistrationFormValues => ({
  name: "",
  seed: "",
  players: [
    { name: "Awa Diop", seed: "120" },
    { name: "Moussa Sarr", seed: "" },
  ],
  contactPhone: "+221 77 123 45 67",
  email: " Awa.Diop@Exemple.com ",
  acceptTerms: true,
  website: "",
  ...overrides,
});

describe("formulaire sans compte", () => {
  it("valide l'équipe, l'e-mail (en minuscules), le téléphone et les conditions", () => {
    const ok = validateGuestRegistration("double", pair());
    expect(ok.success).toBe(true);
    if (!ok.success) return;
    expect(ok.data.email).toBe("awa.diop@exemple.com");
    expect(ok.data.contactPhone).toBe("+221 77 123 45 67");
    expect(ok.data.players).toEqual([
      { name: "Awa Diop", seed: 120 },
      { name: "Moussa Sarr", seed: null },
    ]);
    expect(ok.data.name).toBeNull();
  });

  it("e-mail obligatoire et valide, conditions obligatoires", () => {
    const empty = validateGuestRegistration("double", pair({ email: "" }));
    expect(empty.success).toBe(false);
    if (!empty.success) expect(trFr(empty.errors.email)).toBe("Saisissez votre adresse e-mail");
    const bad = validateGuestRegistration("double", pair({ email: "awa@" }));
    if (!bad.success) expect(trFr(bad.errors.email)).toBe("Adresse e-mail invalide");
    else throw new Error("e-mail invalide accepté");
    const terms = validateGuestRegistration("double", pair({ acceptTerms: false }));
    if (!terms.success) expect(trFr(terms.errors.acceptTerms)).toBe("Vous devez accepter les conditions d'utilisation");
    else throw new Error("conditions non acceptées");
    const all = validateGuestRegistration("double", pair({ email: "x", acceptTerms: false, contactPhone: "abc", players: [{ name: "", seed: "" }, { name: "B", seed: "" }] }));
    expect(all.success).toBe(false);
    if (!all.success) expect(Object.keys(all.errors)).toEqual(expect.arrayContaining(["email", "acceptTerms", "contactPhone", "players.0.name"]));
  });

  it("nom facultatif d'une paire (aussi avec un compte), 80 caractères au plus", () => {
    const named = validateGuestRegistration("double", pair({ name: "  Les Lions du Lac " }));
    expect(named.success && named.data.name).toBe("Les Lions du Lac");
    const account = validateRegistration("double", { ...pair({ name: "Les Lions" }) });
    expect(account.success && account.data.name).toBe("Les Lions");
    const long = validateRegistration("double", { ...pair({ name: "x".repeat(81) }) });
    expect(long.success).toBe(false);
    const single = validateRegistration("single", { name: "Ignoré", seed: "", players: [{ name: "Awa Diop", seed: "" }], contactPhone: "" });
    expect(single.success && single.data.name).toBeNull();
  });

  it("sport collectif : nom d'équipe obligatoire", () => {
    const team = validateGuestRegistration("team", pair({ name: "", players: [] }));
    expect(team.success).toBe(false);
    const ok = validateGuestRegistration("team", pair({ name: "FC Lac", players: [] }));
    expect(ok.success && ok.data.name).toBe("FC Lac");
  });

  it("champ piège, jetons et identifiant d'appareil", () => {
    expect(isHoneypotFilled({ website: "" })).toBe(false);
    expect(isHoneypotFilled({ website: " http://spam " })).toBe(true);
    expect(isCancelToken("a".repeat(64))).toBe(true);
    expect(isCancelToken("A".repeat(64))).toBe(false);
    expect(isCancelToken("abc")).toBe(false);
    expect(isDeviceId("k3J9_x-PqRs2")).toBe(true);
    expect(isDeviceId("court")).toBe(false);
    expect(isDeviceId("a b c d e f g h")).toBe(false);
  });

  it("limites rappelées (appliquées par la base)", () => {
    expect(GUEST_LIMITS).toEqual({ pendingPerEmail: 3, perDeviceHour: 10, perIpHour: 20, perEmailDay: 5 });
  });

  it("adresses : création de compte pré-remplie et annulation", () => {
    expect(signUpPath("awa@exemple.com", "/t/open/inscription/x")).toBe("/inscription?email=awa%40exemple.com&suivant=%2Ft%2Fopen%2Finscription%2Fx");
    expect(signUpPath("awa@exemple.com", null)).toBe("/inscription?email=awa%40exemple.com");
    expect(cancelRegistrationPath("ab12")).toBe("/annuler-inscription/ab12");
  });

  it("origine des équipes dans les 6 langues", () => {
    expect(teamOriginLabel(i18nFr, "guest")).toBe("Sans compte");
    expect(teamOriginLabel(i18nFr, "linked")).toBe("Sans compte → compte créé");
    expect(teamOriginLabel(i18nFr, "account")).toBe("Compte");
    expect(isTeamOrigin("guest")).toBe(true);
    expect(isTeamOrigin("autre")).toBe(false);
    for (const locale of ALL_LOCALES) {
      for (const origin of ["guest", "linked", "account", "manual"] as const) expect(teamOriginLabel(testI18n(locale), origin)).not.toBe("");
    }
  });
});

describe("e-mails de l'inscription sans compte", () => {
  const data = {
    team: "Les Lions du Lac",
    players: ["Awa Diop", "Moussa Sarr"],
    draw: "P250 Mixte",
    tournament: "Open de padel",
    waitlisted: false,
    fee: { amount: 10000, per: "player" as const },
    currency: "XOF" as const,
    signUpUrl: "https://tournaone.com/inscription?email=awa%40exemple.com",
    cancelUrl: "https://tournaone.com/annuler-inscription/" + "a".repeat(64),
  };

  it("prix dû dans la monnaie du tournoi", () => {
    expect(registrationFeeLine(i18nFr, data.fee, "XOF", 2)).toBe(
      "Inscription : 20 000 F CFA (10 000 F CFA par joueur), à régler selon les indications de l'organisateur.",
    );
    expect(registrationFeeLine(i18nFr, { amount: 40, per: "team" }, "EUR", 2)).toBe(
      "Inscription : 40 € par équipe, à régler selon les indications de l'organisateur.",
    );
    expect(registrationFeeLine(i18nFr, null, "EUR", 2)).toBeNull();
    expect(registrationFeeLine(i18nFr, { amount: 0, per: "team" }, "EUR", 2)).toBeNull();
  });

  it("confirmation : récapitulatif, prix, créer mon compte, lien d'annulation", () => {
    const mail = guestRegistrationEmail(i18nFr, data);
    expect(mail.subject).toBe("Demande d'inscription envoyée : Open de padel · P250 Mixte");
    expect(mail.text).toContain("Bonjour Awa,");
    expect(mail.text).toContain("Votre équipe « Les Lions du Lac » (Awa Diop, Moussa Sarr) est inscrite en attente de validation au tableau P250 Mixte de Open de padel.");
    expect(mail.text).toContain("par joueur");
    expect(mail.text).toContain(`Créer mon compte : ${data.signUpUrl}`);
    expect(mail.text).toContain(data.cancelUrl);
    expect(mail.html).toContain(`href="${data.signUpUrl}"`);
    expect(mail.html).toContain(`href="${data.cancelUrl}"`);
    expect(mail.html).toContain("Annuler la demande");
    const waitlist = guestRegistrationEmail(i18nFr, { ...data, waitlisted: true, fee: null });
    expect(waitlist.subject).toBe("Liste d'attente : Open de padel · P250 Mixte");
    expect(waitlist.text).not.toContain("Inscription :");
    const hostile = guestRegistrationEmail(i18nFr, { ...data, team: "<img src=x onerror=alert(1)>" });
    expect(hostile.html).not.toContain("<img");
    for (const locale of ALL_LOCALES) {
      const m = guestRegistrationEmail(testI18n(locale), data);
      expect(m.subject).toContain("Open de padel");
      expect(m.text).toContain("Les Lions du Lac");
      expect(m.html).toContain(data.cancelUrl);
    }
  });

  it("validation et refus : compte ou équipe sans compte", () => {
    const base = {
      name: "Awa Diop",
      team: "Les Lions du Lac",
      playerCount: 2,
      draw: "P250 Mixte",
      tournament: "Open de padel",
      fee: data.fee,
      currency: data.currency,
      url: "https://tournaone.com/t/open",
      signUpUrl: data.signUpUrl,
    };
    const guestOk = registrationDecisionEmail(i18nFr, { ...base, accepted: true, guest: true });
    expect(guestOk.subject).toBe("Inscription acceptée : Open de padel · P250 Mixte");
    expect(guestOk.text).toContain("Bonne nouvelle");
    expect(guestOk.text).toContain("20 000");
    expect(guestOk.html).toContain(`href="${data.signUpUrl}"`);
    const accountOk = registrationDecisionEmail(i18nFr, { ...base, accepted: true, guest: false, signUpUrl: null });
    expect(accountOk.html).toContain('href="https://tournaone.com/t/open"');
    expect(accountOk.text).toContain("Voir mon inscription");
    const refused = registrationDecisionEmail(i18nFr, { ...base, accepted: false, guest: true });
    expect(refused.subject).toBe("Inscription refusée : Open de padel · P250 Mixte");
    expect(refused.text).not.toContain("20 000");
    expect(refused.html).toContain('href="https://tournaone.com/t/open"');
    for (const locale of ALL_LOCALES) {
      for (const accepted of [true, false]) {
        const m = registrationDecisionEmail(testI18n(locale), { ...base, accepted, guest: true });
        expect(m.subject).toContain("P250 Mixte");
        expect(m.text).toContain("Les Lions du Lac");
      }
    }
  });
});
