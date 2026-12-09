import { describe, expect, it } from "vitest";
import { i18nFr as fr, trFr } from "./test-i18n";

/** Résultat de validation avec ses messages traduits en français. */
const inFrench = <R extends { success: boolean; errors?: Record<string, string> }>(r: R) =>
  r.errors ? { ...r, errors: Object.fromEntries(Object.entries(r.errors).map(([k, v]) => [k, trFr(v)])) } : r;
import {
  formatDateArrow,
  formatDateRange,
  formatDateShort,
  eachDay,
  isTime,
  tournamentWeeks,
  tournamentDayIndex,
} from "./dates";
import { defaultPhaseFormats, drawPhases } from "./draws";
import {
  createTournamentSchema,
  drawSchema,
  teamSchema,
  tournamentPlaceSchema,
  validateFields,
} from "./tournament-schemas";

const place = {
  startsOn: "2026-11-09",
  endsOn: "2026-11-22",
  venue: "Padel Club du Lac",
  city: "Annecy",
  courts: ["Court 1", "Court 2", "Central"],
  firstMatch: "08:30",
  lastMatch: "21:00",
};

describe("dates", () => {
  it("libellés français", () => {
    expect(formatDateShort("fr", "2026-11-09")).toBe("lun. 9 nov. 2026");
    expect(formatDateRange(fr, "2026-11-09", "2026-11-22")).toBe("Du lun. 9 au dim. 22 novembre 2026");
    expect(formatDateRange(fr, "2026-11-30", "2026-12-01")).toBe("Du lun. 30 nov. au mar. 1 déc. 2026");
    expect(formatDateRange(fr, "2026-11-14", "2026-11-14")).toBe("Le sam. 14 novembre 2026");
    expect(formatDateArrow("fr", "2026-11-09", "2026-11-15")).toBe("lun. 9 → dim. 15 nov.");
  });

  it("semaines du tournoi (lundi → dimanche)", () => {
    expect(tournamentWeeks("2026-11-09", "2026-11-22")).toEqual([
      { index: 1, start: "2026-11-09", end: "2026-11-15" },
      { index: 2, start: "2026-11-16", end: "2026-11-22" },
    ]);
    expect(tournamentWeeks("2026-11-14", "2026-11-17")).toHaveLength(2);
    expect(eachDay("2026-11-09", "2026-11-11")).toEqual(["2026-11-09", "2026-11-10", "2026-11-11"]);
    expect(tournamentDayIndex("2026-11-09", "2026-11-22", "2026-11-14")).toEqual({ day: 6, total: 14 });
    expect(tournamentDayIndex("2026-11-09", "2026-11-22", "2026-12-01")).toBeNull();
  });

  it("heures", () => {
    expect(isTime("08:30")).toBe(true);
    expect(isTime("08:30:00")).toBe(true);
    expect(isTime("24:00")).toBe(false);
    expect(isTime("8h30")).toBe(false);
  });
});

describe("création du tournoi", () => {
  it("accepte un tournoi complet", () => {
    const result = createTournamentSchema.safeParse({ name: "Open de padel du Lac", sport: "padel", visibility: "public", ...place });
    expect(result.success).toBe(true);
  });

  it("au moins un terrain, noms uniques", () => {
    expect(validateFields(tournamentPlaceSchema, { ...place, courts: [] })).toMatchObject({
      success: false,
      errors: { courts: "errors.validation.courtsRequired" },
    });
    expect(validateFields(tournamentPlaceSchema, { ...place, courts: ["Court 1", "court 1"] })).toMatchObject({
      success: false,
      errors: { courts: "errors.validation.courtsDuplicate" },
    });
    expect(validateFields(tournamentPlaceSchema, { ...place, courts: ["Court 1", " "] })).toMatchObject({
      success: false,
      errors: { "courts.1": "errors.validation.courtName" },
    });
  });

  it("dates et horaires cohérents", () => {
    const r = validateFields(tournamentPlaceSchema, { ...place, endsOn: "2026-11-01", lastMatch: "08:00" });
    expect(r).toMatchObject({
      success: false,
      errors: { endsOn: "errors.validation.endBeforeStart", lastMatch: "errors.validation.lastMatchBeforeFirst" },
    });
  });
});

const baseDraw = {
  name: "P500 Hommes",
  kind: "double" as const,
  startsOn: "2026-11-16",
  endsOn: "2026-11-22",
  teamCount: 16,
  poolCount: 4,
  qualifiedCount: 8,
  pointsWin: 3,
  pointsDraw: 0,
  pointsLoss: 0,
  matchMinutes: 60,
  marginMinutes: 10,
  goldenPoint: true,
  formats: defaultPhaseFormats("padel", drawPhases(8)),
};
const padelCtx = { sport: "padel" as const, startsOn: "2026-11-09", endsOn: "2026-11-22" };
const footCtx = { sport: "football" as const, startsOn: "2027-05-08", endsOn: "2027-05-09" };

describe("tableau", () => {
  it("padel double valide", () => {
    expect(drawSchema(padelCtx).safeParse(baseDraw).success).toBe(true);
  });

  it("période dans les dates du tournoi", () => {
    const r = validateFields(drawSchema(padelCtx), { ...baseDraw, endsOn: "2026-11-30" });
    expect(r).toMatchObject({ success: false, errors: { startsOn: "errors.validation.drawPeriod" } });
  });

  it("poules et qualifiés", () => {
    const r = validateFields(drawSchema(padelCtx), { ...baseDraw, poolCount: 6, qualifiedCount: 20 });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(trFr(r.errors.poolCount)).toMatch(/5 poules maximum/);
      expect(trFr(r.errors.qualifiedCount)).toBe("Plus de qualifiés que d'équipes");
    }
  });

  it("format manquant pour une phase", () => {
    const r = validateFields(drawSchema(padelCtx), { ...baseDraw, qualifiedCount: 10 });
    expect(inFrench(r)).toMatchObject({ success: false, errors: { "formats.barrages": "Choisissez un format" } });
  });

  it("football : type équipe, nul permis, formats chronométrés, pas de point décisif", () => {
    const foot = {
      ...baseDraw,
      name: "U11",
      kind: "team" as const,
      startsOn: "2027-05-08",
      endsOn: "2027-05-08",
      teamCount: 8,
      poolCount: 2,
      qualifiedCount: 4,
      pointsWin: 3,
      pointsDraw: 1,
      pointsLoss: 0,
      goldenPoint: false,
      formats: defaultPhaseFormats("football", drawPhases(4)),
    };
    expect(drawSchema(footCtx).safeParse(foot).success).toBe(true);
    const wrong = validateFields(drawSchema(footCtx), { ...foot, kind: "double", goldenPoint: true, formats: defaultPhaseFormats("padel", drawPhases(4)) });
    expect(wrong.success).toBe(false);
    if (!wrong.success) {
      expect(trFr(wrong.errors.kind)).toBe("Type de tableau impossible en football");
      expect(wrong.errors.goldenPoint).toBeDefined();
      expect(trFr(wrong.errors["formats.poules"])).toBe("Format incompatible avec le sport");
    }
  });

  it("basket : départage obligatoire en phase finale, pas de nul", () => {
    const ctx = { sport: "basketball" as const, startsOn: "2027-01-10", endsOn: "2027-01-10" };
    const formats = defaultPhaseFormats("basketball", drawPhases(4));
    const draw = { ...baseDraw, kind: "team" as const, startsOn: "2027-01-10", endsOn: "2027-01-10", teamCount: 8, poolCount: 2, qualifiedCount: 4, pointsWin: 2, pointsDraw: 0, pointsLoss: 1, goldenPoint: false, formats };
    expect(drawSchema(ctx).safeParse(draw).success).toBe(true);
    const r = validateFields(drawSchema(ctx), {
      ...draw,
      pointsDraw: 1,
      formats: { ...formats, r2: { type: "timed", periods: 4, minutes: 10, tiebreak: "none" } },
    });
    expect(inFrench(r)).toMatchObject({ success: false, errors: { pointsDraw: "Pas de match nul dans ce sport", "formats.r2": "Un départage est obligatoire" } });
  });
});

describe("équipes", () => {
  it("double : 2 joueurs, seeds facultatifs", () => {
    const r = teamSchema("double").safeParse({ players: [{ name: "Hugo Lambert", seed: "312" }, { name: "Nathan Roche", seed: "" }] });
    expect(r.success && r.data.players.map((p) => p.seed)).toEqual([312, null]);
    expect(r.success && r.data.name).toBeNull();
  });

  it("double : nom facultatif de la paire ; simple : jamais de nom", () => {
    const named = teamSchema("double").safeParse({ name: " Les Lions ", players: [{ name: "Awa Diop", seed: "" }, { name: "Moussa Sarr", seed: "" }] });
    expect(named.success && named.data.name).toBe("Les Lions");
    const single = teamSchema("single").safeParse({ name: "Ignoré", players: [{ name: "Awa Diop", seed: "" }] });
    expect(single.success && single.data.name).toBeNull();
  });

  it("double : il manque un joueur / seed invalide", () => {
    const r = validateFields(teamSchema("double"), { players: [{ name: "Hugo Lambert", seed: "-3" }, { name: "", seed: "" }] });
    expect(inFrench(r)).toMatchObject({ success: false, errors: { "players.0.seed": "Seed : nombre entier positif", "players.1.name": "Nom du joueur : 2 caractères minimum" } });
  });

  it("simple : un seul joueur", () => {
    expect(teamSchema("single").safeParse({ players: [{ name: "Léo Martin", seed: "640" }] }).success).toBe(true);
    expect(teamSchema("single").safeParse({ players: [{ name: "A B", seed: "" }, { name: "C D", seed: "" }] }).success).toBe(false);
  });

  it("équipe : nom obligatoire, seed facultatif, joueurs sans seed", () => {
    const r = teamSchema("team").safeParse({ name: "FC du Lac", seed: "2", players: [{ name: "Tom" }, { name: "" }] });
    expect(r.success && r.data).toEqual({ name: "FC du Lac", seed: 2, players: [{ name: "Tom", seed: null }] });
    expect(inFrench(validateFields(teamSchema("team"), { name: "", seed: "", players: [] }))).toMatchObject({
      success: false,
      errors: { name: "Nom de l'équipe : 2 caractères minimum" },
    });
  });
});
