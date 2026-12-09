import { describe, expect, it } from "vitest";
import { i18nFr as fr, trFr } from "./test-i18n";
import {
  applyPreset,
  customFormatFields,
  drawPeriodOptions,
  drawPreview,
  drawStepperRows,
  formatOptions,
  initialDrawValues,
  matchingPreset,
  setPhaseFormat,
  stepDrawValue,
  tiebreakField,
  updateCustomFormat,
} from "./draw-form";
import { emptyTeamForm, teamFormFrom, teamFormReady, teamFormWeight } from "./team-form";
import type { ScoreFormat } from "./score-formats";

const padel = { sport: "padel" as const, startsOn: "2026-11-09", endsOn: "2026-11-22" };
const foot = { sport: "football" as const, startsOn: "2027-05-08", endsOn: "2027-05-08" };

describe("formulaire de tableau", () => {
  it("valeurs initiales padel : double, semaine 1, point décisif, durée calculée", () => {
    const v = initialDrawValues(padel);
    expect(v).toMatchObject({ kind: "double", startsOn: "2026-11-09", endsOn: "2026-11-15", teamCount: 16, poolCount: 4, qualifiedCount: 8, goldenPoint: true, pointsWin: 3 });
    expect(Object.keys(v.formats)).toEqual(["poules", "r8", "r4", "r2"]);
    expect(v.matchMinutes).toBe(80); // 2 sets + super tie-break + 10 min de marge
    expect(v.standing).toMatchObject({ forfeit: 0, order: ["wins", "head_to_head", "main_diff", "second_diff"] });
  });

  it("valeurs initiales football : équipe, nul à 1 point, pas de point décisif", () => {
    const v = initialDrawValues(foot);
    expect(v).toMatchObject({ kind: "team", pointsWin: 3, pointsDraw: 1, pointsLoss: 0, goldenPoint: false });
    expect(v.matchMinutes).toBe(115); // 2 × 45 min + 15 min de mi-temps + 10 min
    expect(v.standing).toMatchObject({ forfeit: 0, order: ["points", "head_to_head", "main_diff", "scored"] });
    expect(drawStepperRows(fr, v, "football").points.map((r) => r.key)).toEqual(["pointsWin", "pointsDraw", "pointsLoss"]);
    expect(drawStepperRows(fr, initialDrawValues(padel), "padel").points.map((r) => r.key)).toEqual(["pointsWin", "pointsLoss"]);
  });

  it("moins d'équipes : poules et qualifiés suivent, les phases aussi", () => {
    let v = initialDrawValues(padel);
    for (let i = 0; i < 10; i++) v = stepDrawValue(v, "padel", "teamCount", -1);
    expect(v.teamCount).toBe(6);
    expect(v.poolCount).toBe(2);
    expect(v.qualifiedCount).toBe(6);
    expect(Object.keys(v.formats)).toEqual(["poules", "barrages", "r4", "r2"]);
  });

  it("durée modifiée à la main : plus recalculée", () => {
    let v = stepDrawValue(initialDrawValues(padel), "padel", "matchMinutes", 1);
    expect(v.matchMinutes).toBe(85);
    v = stepDrawValue(v, "padel", "teamCount", 1);
    expect(v.matchMinutes).toBe(85);
    // Nouveau format des poules : la durée est de nouveau proposée.
    v = setPhaseFormat(v, "padel", "poules", formatOptions(fr, "padel", "poules")[4].format, 4);
    expect(v.matchMinutes).toBe(40);
  });

  it("aperçu", () => {
    const p = drawPreview(fr, initialDrawValues(padel), "padel", 6);
    expect(p.summary).toBe("16 paires · 4 poules de 4");
    expect(p.knockout).toBe("Les 2 premiers de chaque poule, puis des quarts de finale.");
    expect(p.estimate).toMatch(/^31 matchs · environ \d+ h de jeu à répartir du lun\. 9 au dim\. 15 novembre sur 6 terrains$/);
    expect(p.phases.map((x) => `${x.label} ${x.matches}`)).toEqual(["Poules 24 matchs", "Quarts de finale 4 matchs", "Demi-finales 2 matchs", "Finale 1 match"]);
  });

  it("périodes proposées", () => {
    expect(drawPeriodOptions(fr, padel).map((o) => o.label)).toEqual(["Semaine 1", "Semaine 2", "Tout le tournoi"]);
    expect(drawPeriodOptions(fr, foot).map((o) => o.label)).toEqual(["Tout le tournoi"]);
  });
});

describe("préréglages et personnalisé", () => {
  it("préréglage reconnu, ou personnalisé", () => {
    const v = initialDrawValues(padel);
    expect(matchingPreset("padel", "poules", v.formats.poules)).toBe(0);
    expect(matchingPreset("padel", "r2", v.formats.r2)).toBe(0);
    expect(matchingPreset("padel", "r2", { type: "sets_games", setsToWin: 3, gamesPerSet: 6, decidingSet: "full" })).toBe(-1);
    // Ancien format (sans réglage du point décisif) : personnalisé, rien n'est modifié.
    expect(matchingPreset("padel", "poules", { type: "sets_games", setsToWin: 1, gamesPerSet: 9, decidingSet: "full" })).toBe(-1);
    expect(formatOptions(fr, "padel", "poules").map((o) => o.label)).toEqual([
      "Officiel FFT (recommandé) · 2 sets gagnants + super tie-break · point décisif",
      "Avantage classique · 2 sets gagnants + super tie-break · avantage",
      "Format court FFT · 2 sets gagnants de 4 jeux + super tie-break · point décisif",
      "Set unique · 1 set de 9 jeux · tie-break à 8-8 · point décisif",
      "Express · 1 set de 6 jeux · point décisif",
      "Super tie-break seul (10 points)",
    ]);
  });

  it("chronométré : le départage est conservé en changeant de durée", () => {
    const v = initialDrawValues({ ...foot });
    const next = applyPreset("football", "r2", 1, v.formats.r2);
    expect(next).toEqual({ type: "timed", periods: 1, minutes: 10, tiebreak: "penalties" });
    expect(matchingPreset("football", "r2", next)).toBe(1);
    // Départage changé à la main : le format reste reconnu.
    expect(matchingPreset("football", "r2", { type: "timed", periods: 1, minutes: 10, tiebreak: "extra_time_penalties", extraTimeMinutes: 5 })).toBe(1);
    expect(formatOptions(fr, "football", "poules")[3].label).toBe("2 × 10 min");
    expect(formatOptions(fr, "football", "poules")[0].label).toBe("Officiel FFF (recommandé) · 2 × 45 min");
  });

  it("champs personnalisés par famille", () => {
    expect(customFormatFields(fr, { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "full" }, "padel", true).map((f) => f.key)).toEqual([
      "setsToWin",
      "gamesPerSet",
      "tiebreakAt",
      "tiebreakPoints",
      "decidingSet",
      "decisivePoint",
    ]);
    expect(customFormatFields(fr, { type: "sets_games", setsToWin: 2, gamesPerSet: 4, decidingSet: "super_tiebreak" }, "tennis", true).map((f) => f.key)).toContain("superTiebreakPoints");
    expect(customFormatFields(fr, { type: "sets_points", setsToWin: 1, pointsPerSet: 25, decidingSetPoints: 25 }, "volleyball", false).map((f) => f.key)).toEqual(["setsToWin", "pointsPerSet", "winByTwo"]);
    expect(customFormatFields(fr, { type: "timed", periods: 4, minutes: 10, tiebreak: "extra_time", extraTimeMinutes: 5 }, "basketball", true).map((f) => f.key)).toEqual([
      "periods",
      "minutes",
      "targetPoints",
      "extraTimeMode",
      "extraTimeMinutes",
      "extraTimePeriods",
    ]);
    expect(
      customFormatFields(fr, { type: "timed", periods: 2, minutes: 30, tiebreak: "extra_time_penalties", extraTimeMinutes: 5, extraTimePeriods: 2, extraTimeRounds: 2 }, "handball", true).map((f) => f.key),
    ).toEqual(["periods", "minutes", "extraTimeMode", "extraTimeMinutes", "extraTimePeriods", "extraTimeRounds"]);
    // En poules d'un sport avec nul : pas de prolongation.
    expect(customFormatFields(fr, { type: "timed", periods: 2, minutes: 30, tiebreak: "none" }, "handball", false).map((f) => f.key)).toEqual(["periods", "minutes"]);
    const hand = tiebreakField(fr, { type: "timed", periods: 2, minutes: 10, tiebreak: "penalties" }, "handball", true);
    expect(hand?.kind === "select" && hand.options[0].label).toBe("Jets de 7 m");
    expect(tiebreakField(fr, { type: "timed", periods: 2, minutes: 10, tiebreak: "none" }, "football", false)).toBeNull();
    expect(tiebreakField(fr, { type: "timed", periods: 4, minutes: 10, tiebreak: "extra_time" }, "basketball", true)).toBeNull();
  });

  it("mise à jour d'un champ personnalisé", () => {
    expect(updateCustomFormat({ type: "sets_games", setsToWin: 2, gamesPerSet: 6, tiebreakAt: 5, decidingSet: "full" }, "gamesPerSet", 4)).toEqual({ type: "sets_games", setsToWin: 2, gamesPerSet: 4, decidingSet: "full" });
    expect(updateCustomFormat({ type: "timed", periods: 2, minutes: 10, tiebreak: "penalties" }, "tiebreak", "extra_time")).toEqual({ type: "timed", periods: 2, minutes: 10, tiebreak: "extra_time", extraTimeMinutes: 5 });
    expect(updateCustomFormat({ type: "timed", periods: 2, minutes: 10, tiebreak: "extra_time", extraTimeMinutes: 5 }, "tiebreak", "none")).toEqual({ type: "timed", periods: 2, minutes: 10, tiebreak: "none" });
    const sevens: ScoreFormat = { type: "timed", periods: 2, minutes: 7, tiebreak: "extra_time", extraTimeMinutes: 5 };
    expect(updateCustomFormat(sevens, "extraTimeMode", "sudden_death")).toEqual({ ...sevens, extraTimeTarget: 1 });
    expect(updateCustomFormat(sevens, "extraTimeMode", "first_to")).toEqual({ type: "timed", periods: 2, minutes: 7, tiebreak: "extra_time", extraTimeTarget: 2 });
    expect(updateCustomFormat({ ...sevens, extraTimeTarget: 1 }, "extraTimeMode", "timed")).toEqual(sevens);
    expect(updateCustomFormat({ type: "timed", periods: 1, minutes: 10, tiebreak: "extra_time", targetPoints: 21 }, "targetPoints", 0)).toEqual({ type: "timed", periods: 1, minutes: 10, tiebreak: "extra_time" });
    expect(updateCustomFormat({ type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak", superTiebreakPoints: 7 }, "decidingSet", "full")).toEqual({
      type: "sets_games",
      setsToWin: 2,
      gamesPerSet: 6,
      decidingSet: "full",
    });
  });
});

describe("formulaire d'équipe", () => {
  it("double : poids pendant la saisie", () => {
    const f = emptyTeamForm("double");
    expect(f.players).toHaveLength(2);
    expect(teamFormReady("double", f)).toBe(false);
    const filled = { ...f, players: [{ name: "Karim Haddad", seed: "1420" }, { name: "Yanis Morel", seed: "" }] };
    expect(teamFormReady("double", filled)).toBe(true);
    expect(teamFormWeight(fr, "double", filled)).toMatchObject({ weight: 1420, title: "Poids de la paire (un seul seed renseigné)" });
    expect(teamFormWeight(fr, "double", { ...filled, players: [filled.players[0], { name: "Y", seed: "1 105" }] }).title).toBe("Poids de la paire (1\u202f420 + 1\u202f105)");
  });

  it("équipe : nom, seed de l'équipe", () => {
    const f = { ...emptyTeamForm("team"), name: "FC du Lac", seed: "3" };
    expect(f.players).toEqual([]);
    expect(teamFormWeight(fr, "team", f)).toMatchObject({ weight: 3 });
    expect(teamFormFrom("team", { name: "FC", seed: null, players: [{ fullName: "Tom", seed: null }] })).toEqual({ name: "FC", seed: "", players: [{ name: "Tom", seed: "" }] });
  });
});
