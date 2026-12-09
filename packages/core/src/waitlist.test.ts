import { describe, expect, it } from "vitest";
import { ALL_LOCALES, i18nFr, testI18n } from "./test-i18n";
import {
  drawIsFull,
  duplicateName,
  duplicateStartDate,
  duplicateTournamentSchema,
  freePlaces,
  moveItem,
  myRegistrationState,
  myRegistrationText,
  nameYear,
  shiftedEndDate,
  sortWaitlist,
  waitlistPromotedEmail,
  waitlistTodo,
} from "./waitlist";

const counts = { teamCount: 16, confirmed: 16, reserved: 0, waitlisted: 3, generated: false, autoAccept: true };

describe("liste d'attente", () => {
  it("places libres : confirmées et places réservées déduites", () => {
    expect(freePlaces(counts)).toBe(0);
    expect(drawIsFull(counts)).toBe(true);
    expect(freePlaces({ ...counts, confirmed: 14, reserved: 1 })).toBe(1);
    expect(drawIsFull({ ...counts, confirmed: 15, reserved: 1 })).toBe(true);
    expect(freePlaces({ ...counts, confirmed: 18 })).toBe(0);
  });

  it("« À traiter » : seulement si des places sont libres sans promotion automatique", () => {
    expect(waitlistTodo(counts)).toBe(0);
    expect(waitlistTodo({ ...counts, confirmed: 15 })).toBe(0); // promotion automatique
    expect(waitlistTodo({ ...counts, confirmed: 15, autoAccept: false })).toBe(3);
    expect(waitlistTodo({ ...counts, confirmed: 15, generated: true })).toBe(3);
    expect(waitlistTodo({ ...counts, confirmed: 15, autoAccept: false, reserved: 1 })).toBe(0); // place réservée
    expect(waitlistTodo({ ...counts, confirmed: 15, autoAccept: false, waitlisted: 0 })).toBe(0);
  });

  it("ordre : position, puis arrivée", () => {
    const teams = [
      { id: "c", waitlistPosition: 2, createdAt: "2026-11-02T10:00:00Z" },
      { id: "a", waitlistPosition: 1, createdAt: "2026-11-03T10:00:00Z" },
      { id: "b", waitlistPosition: 2, createdAt: "2026-11-01T10:00:00Z" },
    ];
    expect(sortWaitlist(teams).map((t) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("monter / descendre d'un cran", () => {
    expect(moveItem(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveItem(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });

  it("état vu par le joueur, dans les 6 langues", () => {
    expect(myRegistrationText(i18nFr, myRegistrationState({ status: "waitlisted", waitlistRank: 2, promotedAt: null }))).toBe(
      "Vous êtes 2e sur la liste d'attente",
    );
    expect(myRegistrationText(i18nFr, myRegistrationState({ status: "waitlisted", waitlistRank: 1, promotedAt: null }))).toBe(
      "Vous êtes 1er sur la liste d'attente",
    );
    expect(myRegistrationText(testI18n("en"), myRegistrationState({ status: "waitlisted", waitlistRank: 3, promotedAt: null }))).toBe(
      "You are 3rd on the waiting list",
    );
    expect(myRegistrationState({ status: "confirmed", waitlistRank: null, promotedAt: "2026-11-20T10:00:00Z" })).toEqual({ kind: "promoted", confirmed: true });
    expect(myRegistrationState({ status: "pending", waitlistRank: null, promotedAt: "2026-11-20T10:00:00Z" })).toEqual({ kind: "promoted", confirmed: false });
    expect(myRegistrationState({ status: "rejected", waitlistRank: null, promotedAt: "2026-11-20T10:00:00Z" })).toEqual({ kind: "rejected" });
    expect(myRegistrationText(i18nFr, { kind: "pending" })).toBe("En attente de validation");
    for (const locale of ALL_LOCALES) {
      const i18n = testI18n(locale);
      for (const state of [{ kind: "waitlisted", rank: 2 }, { kind: "promoted", confirmed: true }, { kind: "promoted", confirmed: false }] as const) {
        expect(myRegistrationText(i18n, state).length).toBeGreaterThan(5);
      }
    }
  });

  it("e-mail du joueur promu, dans sa langue", () => {
    const data = { name: "Hugo", team: "Les Rapides", draw: "P100 Hommes", tournament: "Open du Lac", url: "https://tournaone.com/t/open/inscription/x" };
    const confirmed = waitlistPromotedEmail(i18nFr, { ...data, confirmed: true });
    expect(confirmed.subject).toBe("Une place s'est libérée : Open du Lac · P100 Hommes");
    expect(confirmed.text).toContain("« Les Rapides » sort de la liste d'attente et son inscription est acceptée.");
    expect(confirmed.text).toContain(data.url);
    expect(confirmed.html).toContain('href="https://tournaone.com/t/open/inscription/x"');
    const pending = waitlistPromotedEmail(i18nFr, { ...data, confirmed: false });
    expect(pending.text).toContain("l'organisateur va valider l'inscription");
    const hostile = waitlistPromotedEmail(i18nFr, { ...data, team: "<script>x</script>", confirmed: true });
    expect(hostile.html).not.toContain("<script>");
    for (const locale of ALL_LOCALES) {
      const mail = waitlistPromotedEmail(testI18n(locale), { ...data, confirmed: true });
      expect(mail.subject).toContain("Open du Lac");
      expect(mail.text).toContain("Les Rapides");
    }
  });
});

describe("duplication", () => {
  it("nom : année suivante, sinon « (copie) »", () => {
    expect(duplicateName(i18nFr, "Open de padel du Lac 2026")).toBe("Open de padel du Lac 2027");
    expect(duplicateName(i18nFr, "Coupe 2025 - édition 2026 ")).toBe("Coupe 2025 - édition 2027");
    expect(duplicateName(i18nFr, "Tournoi des Jeunes du Lac")).toBe("Tournoi des Jeunes du Lac (copie)");
    expect(duplicateName(testI18n("en"), "Summer Cup")).toBe("Summer Cup (copy)");
    expect(duplicateName(i18nFr, "U2026 Cup")).toBe("U2026 Cup (copie)"); // pas une année isolée
    const long = duplicateName(i18nFr, "x".repeat(80));
    expect(long.length).toBe(80);
    expect(long.endsWith("(copie)")).toBe(true);
    expect(nameYear("Open 1999 et 2026")).toBe(2026);
    expect(nameYear("Open")).toBeNull();
  });

  it("dates proposées : 52 semaines plus tard s'il y a une année (même jour de la semaine), sinon les mêmes", () => {
    expect(duplicateStartDate("Open 2026", "2026-11-21")).toBe("2027-11-20");
    expect(new Date("2027-11-20").getUTCDay()).toBe(new Date("2026-11-21").getUTCDay());
    expect(duplicateStartDate("Open", "2026-11-21")).toBe("2026-11-21");
    expect(shiftedEndDate("2026-11-21", "2026-11-22", "2027-11-20")).toBe("2027-11-21");
    expect(shiftedEndDate("2026-11-21", "2026-11-21", "2027-01-01")).toBe("2027-01-01");
  });

  it("formulaire", () => {
    expect(duplicateTournamentSchema.safeParse({ name: "Open 2027", startsOn: "2027-11-20", copyTeams: false }).success).toBe(true);
    expect(duplicateTournamentSchema.safeParse({ name: "Op", startsOn: "2027-11-20", copyTeams: false }).success).toBe(false);
    expect(duplicateTournamentSchema.safeParse({ name: "Open 2027", startsOn: "2027-02-30", copyTeams: false }).success).toBe(false);
  });
});
