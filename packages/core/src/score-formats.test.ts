import { describe, expect, it } from "vitest";
import { i18nFr as fr, trFr } from "./test-i18n";
import {
  customFormatType,
  estimateMatchMinutes,
  formatForPhase,
  formatMatchesSport,
  sameScoreFormat,
  scoreFormatLabel,
  scoreFormatSchema,
  tiebreakLabel,
  tiebreakOptions,
  type ScoreFormat,
} from "./score-formats";
import { SPORT_IDS, SPORTS, isPlayersSport, sportName, sportSheet, type SportId } from "./sports";

/** Formats des poules de chaque option d'un sport. */
const poolFormats = (sport: SportId): ScoreFormat[] => SPORTS[sport].options.map((o) => o.pools);

describe("fiches sport", () => {
  it("chaque sport a des préréglages valides, de sa famille, et des défauts parmi eux", () => {
    for (const sport of SPORT_IDS) {
      const sheet = sportSheet(sport);
      expect(sheet.options.length).toBeGreaterThanOrEqual(4);
      // Format par défaut en tête : l'officiel, sauf au rugby (rugby à 7, le XV restant une option).
      expect(sheet.options[0].id).toBe(sport === "rugby" ? "sevens" : "official");
      for (const format of sheet.options.flatMap((o) => [o.pools, o.knockout])) {
        expect(scoreFormatSchema.safeParse(format).success).toBe(true);
        expect(formatMatchesSport(format, sport)).toBe(true);
      }
      expect(sheet.standingPoints.win).toBeGreaterThan(sheet.standingPoints.loss);
      if (!sheet.allowsDraw) expect(sheet.standingPoints.draw).toBe(0);
      const byDefault = sheet.rulesPresets[0];
      expect([byDefault.rules.win, byDefault.rules.draw, byDefault.rules.loss]).toEqual([sheet.standingPoints.win, sheet.standingPoints.draw, sheet.standingPoints.loss]);
      // Le barème proposé avec le format par défaut est le barème par défaut.
      expect(sheet.options[0].rules ?? byDefault.id).toBe(byDefault.id);
      for (const option of sheet.options) {
        if (option.rules) expect(sheet.rulesPresets.some((r) => r.id === option.rules)).toBe(true);
      }
    }
  });

  it("participants et score", () => {
    expect(isPlayersSport("padel")).toBe(true);
    expect(isPlayersSport("tennis")).toBe(true);
    for (const sport of ["football", "basketball", "handball", "volleyball", "rugby"] as const) {
      expect(isPlayersSport(sport)).toBe(false);
    }
    expect(SPORTS.volleyball.scoring).toBe("sets_points");
    expect(SPORTS.football.scoring).toBe("goals");
    expect(SPORTS.basketball.scoring).toBe("points");
    expect(customFormatType("padel")).toBe("sets_games");
    expect(customFormatType("volleyball")).toBe("sets_points");
    expect(customFormatType("rugby")).toBe("timed");
  });

  it("matchs nuls et barèmes", () => {
    expect(SPORTS.football.allowsDraw).toBe(true);
    expect(SPORTS.handball.allowsDraw).toBe(true);
    expect(SPORTS.rugby.allowsDraw).toBe(true);
    expect(SPORTS.basketball.allowsDraw).toBe(false);
    expect(SPORTS.volleyball.allowsDraw).toBe(false);
    expect(SPORTS.football.standingPoints).toEqual({ win: 3, draw: 1, loss: 0 });
    expect(SPORTS.rugby.standingPoints).toEqual({ win: 3, draw: 2, loss: 1 });
    expect(sportName(fr, "football")).toBe("football");
  });
});

describe("libellés", () => {
  it("sets en jeux (tennis, padel)", () => {
    expect(poolFormats("padel").map((f) => scoreFormatLabel(fr, f, "padel"))).toEqual([
      "2 sets gagnants + super tie-break · point décisif",
      "2 sets gagnants + super tie-break · avantage",
      "2 sets gagnants de 4 jeux + super tie-break · point décisif",
      "1 set de 9 jeux · tie-break à 8-8 · point décisif",
      "1 set de 6 jeux · point décisif",
      "Super tie-break seul (10 points)",
    ]);
    expect(scoreFormatLabel(fr, poolFormats("tennis")[0], "tennis")).toBe("2 sets gagnants (3e set complet) · avantage");
    // Anciens formats (sans réglage du point décisif) : libellés inchangés.
    expect(scoreFormatLabel(fr, { type: "sets_games", setsToWin: 1, gamesPerSet: 9, decidingSet: "full" }, "padel")).toBe("1 set de 9 jeux");
    expect(
      scoreFormatLabel(fr, { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak", superTiebreakPoints: 7, tiebreakPoints: 5 }, "tennis"),
    ).toBe("2 sets gagnants + super tie-break en 7 · tie-break en 5 points");
    expect(
      scoreFormatLabel(fr, { type: "sets_games", setsToWin: 2, gamesPerSet: 4, tiebreakAt: 3, decidingSet: "tiebreak" }, "tennis"),
    ).toBe("2 sets gagnants de 4 jeux + tie-break au 3e set · tie-break à 3-3");
  });

  it("sets en points (volley)", () => {
    expect(poolFormats("volleyball").map((f) => scoreFormatLabel(fr, f, "volleyball"))).toEqual([
      "3 sets gagnants de 25, 5e en 15",
      "2 sets gagnants de 25, 3e en 15",
      "1 set de 25",
      "2 sets gagnants de 21, 3e en 15",
      "2 sets gagnants de 15",
    ]);
    expect(
      scoreFormatLabel(fr, { type: "sets_points", setsToWin: 2, pointsPerSet: 21, decidingSetPoints: 15, winByTwo: false }, "volleyball"),
    ).toBe("2 sets gagnants de 21, 3e en 15 · sans écart de 2");
  });

  it("temps de jeu : départage selon le sport, seulement en phase finale", () => {
    const f: ScoreFormat = { type: "timed", periods: 2, minutes: 10, tiebreak: "penalties" };
    expect(scoreFormatLabel(fr, f, "football")).toBe("2 × 10 min · tirs au but");
    expect(scoreFormatLabel(fr, f, "handball")).toBe("2 × 10 min · jets de 7 m");
    expect(scoreFormatLabel(fr, f, "football", false)).toBe("2 × 10 min");
    expect(scoreFormatLabel(fr, poolFormats("basketball")[4], "basketball", false)).toBe("4 × 8 min · prolongation de 5 min");
    expect(scoreFormatLabel(fr, poolFormats("basketball")[1], "basketball", false)).toBe("1 × 10 min · ou premier à 21 points · prolongation : premier à 2 points");
    expect(scoreFormatLabel(fr, SPORTS.football.options[0].knockout, "football")).toBe("2 × 45 min · prolongation de 2 × 15 min puis tirs au but");
    expect(scoreFormatLabel(fr, SPORTS.handball.options[0].knockout, "handball")).toBe("2 × 30 min · jusqu'à 2 prolongations de 2 × 5 min puis jets de 7 m");
    expect(scoreFormatLabel(fr, SPORTS.rugby.options[0].knockout, "rugby")).toBe("2 × 7 min · prolongation en mort subite (périodes de 5 min)");
    expect(scoreFormatLabel(fr, SPORTS.rugby.options[1].knockout, "rugby")).toBe("2 × 40 min · prolongation de 2 × 10 min puis coups de pied au but");
    expect(tiebreakLabel(fr, "extra_time_penalties", "rugby")).toBe("prolongation puis coups de pied au but");
    expect(tiebreakLabel(fr, "none", "football")).toMatch(/tête de série/);
    expect(tiebreakOptions("basketball")).toEqual(["extra_time"]);
    expect(tiebreakOptions("football")).toContain("none");
  });
});

describe("règles par phase", () => {
  it("en poules, un sport avec nul n'a pas de départage", () => {
    const f: ScoreFormat = { type: "timed", periods: 2, minutes: 10, tiebreak: "penalties" };
    expect(formatForPhase(f, { knockout: false, allowsDraw: true, defaultTiebreak: "penalties" })).toMatchObject({ tiebreak: "none" });
    expect(formatForPhase(f, { knockout: true, allowsDraw: true, defaultTiebreak: "penalties" })).toMatchObject({ tiebreak: "penalties" });
  });

  it("en phase finale, un sport sans nul reçoit son départage par défaut", () => {
    const f: ScoreFormat = { type: "timed", periods: 4, minutes: 10, tiebreak: "none" };
    expect(formatForPhase(f, { knockout: true, allowsDraw: false, defaultTiebreak: "extra_time" })).toMatchObject({ tiebreak: "extra_time" });
  });

  it("validation zod", () => {
    expect(scoreFormatSchema.safeParse({ type: "timed", periods: 0, minutes: 10, tiebreak: "none" }).success).toBe(false);
    expect(scoreFormatSchema.safeParse({ type: "sets_games", setsToWin: 4, gamesPerSet: 6, decidingSet: "full" }).success).toBe(false);
    expect(scoreFormatSchema.safeParse({ type: "inconnu" }).success).toBe(false);
  });

  it("comparaison des formats (valeurs par défaut ignorées)", () => {
    expect(
      sameScoreFormat(
        { type: "sets_games", setsToWin: 1, gamesPerSet: 9, decidingSet: "full" },
        { type: "sets_games", setsToWin: 1, gamesPerSet: 9, decidingSet: "full", tiebreakAt: 9 },
      ),
    ).toBe(true);
    expect(
      sameScoreFormat(
        { type: "sets_points", setsToWin: 2, pointsPerSet: 25, decidingSetPoints: 15, winByTwo: true },
        { type: "sets_points", setsToWin: 2, pointsPerSet: 25, decidingSetPoints: 15 },
      ),
    ).toBe(true);
  });
});

describe("durée estimée d'un match", () => {
  it("chronométré : temps de jeu + pauses + marge, arrondi à 5 min", () => {
    expect(estimateMatchMinutes({ type: "timed", periods: 1, minutes: 15, tiebreak: "none" }, 5)).toBe(20);
    expect(estimateMatchMinutes({ type: "timed", periods: 2, minutes: 10, tiebreak: "none" }, 10)).toBe(30);
    expect(estimateMatchMinutes({ type: "timed", periods: 2, minutes: 45, tiebreak: "none" }, 10)).toBe(115);
  });

  it("sets : un format plus long dure plus longtemps", () => {
    const [bo3stb, , , set9, set6, stb] = poolFormats("padel").map((f) => estimateMatchMinutes(f));
    const bo3full = estimateMatchMinutes(poolFormats("tennis")[0]);
    expect(set9).toBeGreaterThan(set6);
    expect(bo3full).toBeGreaterThan(bo3stb);
    expect(bo3stb).toBeGreaterThan(set9);
    expect(stb).toBeLessThan(set6);
    for (const minutes of [bo3stb, bo3full, set6, set9, stb]) expect(minutes % 5).toBe(0);
    // Padel officiel (2 sets + super tie-break) : 80 min avec 10 min de marge.
    expect(bo3stb).toBe(80);
  });

  it("chronométré : mi-temps selon la durée, chrono arrêté au basket", () => {
    expect(estimateMatchMinutes(poolFormats("football")[0], 10, "football")).toBe(115); // 90 + 15 de mi-temps + 10
    expect(estimateMatchMinutes(poolFormats("football")[0], 0, "football")).toBe(105);
    expect(estimateMatchMinutes(poolFormats("handball")[0], 10, "handball")).toBe(80);
    expect(estimateMatchMinutes(poolFormats("basketball")[0], 10, "basketball")).toBe(90);
    expect(estimateMatchMinutes(poolFormats("basketball")[1], 10, "basketball")).toBe(25);
    expect(estimateMatchMinutes(poolFormats("rugby")[0], 10, "rugby")).toBe(25);
    expect(estimateMatchMinutes(poolFormats("rugby")[1], 10, "rugby")).toBe(105);
  });

  it("volley", () => {
    const [bo5, bo3, one] = poolFormats("volleyball").map((f) => estimateMatchMinutes(f, 0));
    expect(bo3).toBeGreaterThan(one);
    expect(bo5).toBeGreaterThan(bo3);
  });
});
