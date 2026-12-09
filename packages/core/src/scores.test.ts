import { describe, expect, it } from "vitest";
import { SPORTS } from "./sports";
import { checkScore, emptyScore, formatScore, normalizeScore, parseMatchScore, scoreRows, scoreToInput, scoreTotals, tiebreakInputs, type MatchScore } from "./scores";
import type { ScoreFormat } from "./score-formats";
import { i18nFr, testI18n, trFr } from "./test-i18n";

const padel: ScoreFormat = { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak" };
const tennisFull: ScoreFormat = { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "full" };
const nineGames: ScoreFormat = { type: "sets_games", setsToWin: 1, gamesPerSet: 9, tiebreakAt: 8, decidingSet: "full" };
const superTb: ScoreFormat = { type: "super_tiebreak", points: 10 };
const volley: ScoreFormat = { type: "sets_points", setsToWin: 2, pointsPerSet: 25, decidingSetPoints: 15 };
const foot = (tiebreak: "none" | "penalties" | "extra_time" | "extra_time_penalties"): ScoreFormat => ({ type: "timed", periods: 2, minutes: 10, tiebreak });

const sets = (...s: [number, number][]): MatchScore => ({ kind: "sets", sets: s });
const pool = { knockout: false, allowsDraw: false };
const ko = { knockout: true, allowsDraw: false };

describe("saisie selon le format de la phase", () => {
  it("lignes de saisie : sets en jeux, super tie-break décisif, volley", () => {
    expect(scoreRows(padel).map((r) => r.kind)).toEqual(["games", "games", "superTiebreak"]);
    expect(scoreRows(superTb)).toEqual([{ kind: "superTiebreak", target: 10, winByTwo: true }]);
    expect(scoreRows(volley).map((r) => r.target)).toEqual([25, 25, 15]);
    expect(scoreRows(foot("none"))).toEqual([]);
    expect(emptyScore(padel)).toEqual(sets([0, 0], [0, 0], [0, 0]));
    expect(emptyScore(foot("penalties"))).toEqual({ kind: "goals", a: 0, b: 0 });
  });

  it("normalise : sets 0-0 de fin retirés, super tie-break marqué", () => {
    expect(normalizeScore(padel, sets([6, 4], [6, 3], [0, 0]))).toEqual(sets([6, 4], [6, 3]));
    expect(normalizeScore(padel, sets([6, 4], [3, 6], [10, 8]))).toEqual({ kind: "sets", sets: [[6, 4], [3, 6], [10, 8]], lastSetPoints: true });
    expect(scoreToInput(padel, sets([6, 4], [6, 3]))).toEqual(sets([6, 4], [6, 3], [0, 0]));
    expect(parseMatchScore({ kind: "sets", sets: [[6, 4]] })).toEqual(sets([6, 4]));
    expect(parseMatchScore({ kind: "sets", sets: [[-1, 4]] })).toBeNull();
  });
});

describe("validation du score (padel, tennis)", () => {
  it("accepte les scores de set réels et désigne le vainqueur", () => {
    expect(checkScore(padel, normalizeScore(padel, sets([6, 4], [3, 6], [10, 8])), ko)).toEqual({ ok: true, winner: "a", sets: [2, 1] });
    expect(checkScore(padel, sets([7, 5], [7, 6]), ko)).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(padel, sets([4, 6], [6, 7], [0, 0]).kind === "sets" ? normalizeScore(padel, sets([4, 6], [6, 7])) : sets(), ko)).toMatchObject({ winner: "b" });
    expect(checkScore(padel, sets([6, 4], [3, 6], [11, 9]), ko)).toMatchObject({ ok: true });
    expect(checkScore(tennisFull, sets([6, 4], [3, 6], [7, 6]), ko)).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(nineGames, sets([9, 7]), pool)).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(nineGames, sets([9, 8]), pool)).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(superTb, sets([8, 10]), ko)).toMatchObject({ ok: true, winner: "b" });
  });

  it("refuse les scores impossibles avec un message clair", () => {
    const err = (format: ScoreFormat, score: MatchScore) => {
      const r = checkScore(format, score, ko);
      return r.ok ? null : trFr(r.error);
    };
    expect(err(padel, sets([6, 5], [6, 4]))).toBe("Set 1 : score impossible pour un set en 6 jeux (6-4, 7-5 ou 7-6).");
    expect(err(padel, sets([6, 4], [3, 6], [10, 9]))).toBe("Set 3 : il faut 10 points et 2 points d'écart.");
    expect(err(padel, sets([6, 4], [6, 3], [10, 4]))).toBe("Le match est déjà gagné : retirez les sets en trop.");
    expect(err(padel, sets([6, 4]))).toBe("Score incomplet : il faut 2 sets gagnants.");
    expect(err(padel, sets([6, 4], [0, 0], [6, 3]))).toBe("Set 2 : saisissez le score.");
    expect(err(nineGames, sets([10, 8]))).not.toBeNull();
    expect(err(foot("none"), sets([6, 4]))).not.toBeNull();
  });

  it("forfait et abandon : l'équipe gagnante est choisie", () => {
    expect(checkScore(padel, sets(), { ...ko, finish: "walkover" })).toMatchObject({ ok: false });
    expect(checkScore(padel, sets(), { ...ko, finish: "walkover", chosen: "b" })).toEqual({ ok: true, winner: "b" });
    expect(checkScore(padel, sets([6, 4], [2, 1]), { ...ko, finish: "retired", chosen: "a" })).toEqual({ ok: true, winner: "a" });
  });
});

describe("validation du score (volley, sports chronométrés)", () => {
  it("volley : 25 points et 2 d'écart, set décisif en 15", () => {
    expect(checkScore(volley, sets([25, 20], [23, 25], [15, 13]), pool)).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(volley, sets([25, 20], [27, 25]), pool)).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(volley, sets([25, 24], [25, 20]), pool)).toMatchObject({ ok: false });
    expect(checkScore(volley, sets([25, 20], [28, 25]), pool)).toMatchObject({ ok: false });
  });

  it("football : nul en poules, tirs au but en phase finale", () => {
    const allowDraw = { knockout: false, allowsDraw: SPORTS.football.allowsDraw };
    expect(checkScore(foot("none"), { kind: "goals", a: 1, b: 1 }, allowDraw)).toEqual({ ok: true, winner: null });
    expect(checkScore(foot("penalties"), { kind: "goals", a: 2, b: 1 }, ko)).toEqual({ ok: true, winner: "a" });
    const tie = checkScore(foot("penalties"), { kind: "goals", a: 1, b: 1 }, ko);
    expect(tie.ok ? null : trFr(tie.error)).toBe("Égalité : saisissez le résultat de la séance de tirs au but.");
    expect(checkScore(foot("penalties"), { kind: "goals", a: 1, b: 1, shootout: [4, 4] }, ko)).toMatchObject({ ok: false });
    expect(checkScore(foot("penalties"), { kind: "goals", a: 1, b: 1, shootout: [3, 4] }, ko)).toEqual({ ok: true, winner: "b" });
    expect(tiebreakInputs(foot("penalties"), { kind: "goals", a: 1, b: 1 }, ko)).toEqual({ extraTime: false, shootout: true, chooseQualified: false });
  });

  it("prolongation puis tirs au but (rugby, handball), basket sans nul", () => {
    const f = foot("extra_time_penalties");
    expect(tiebreakInputs(f, { kind: "goals", a: 10, b: 10 }, ko)).toEqual({ extraTime: true, shootout: false, chooseQualified: false });
    expect(checkScore(f, { kind: "goals", a: 10, b: 10 }, ko)).toMatchObject({ ok: false });
    expect(checkScore(f, { kind: "goals", a: 13, b: 10, extraTime: true }, ko)).toEqual({ ok: true, winner: "a" });
    expect(checkScore(f, { kind: "goals", a: 13, b: 13, extraTime: true, shootout: [2, 3] }, ko)).toEqual({ ok: true, winner: "b" });
    const basket: ScoreFormat = { type: "timed", periods: 2, minutes: 10, tiebreak: "extra_time", extraTimeMinutes: 5 };
    expect(checkScore(basket, { kind: "goals", a: 40, b: 40 }, { knockout: false, allowsDraw: SPORTS.basketball.allowsDraw })).toMatchObject({ ok: false });
    expect(checkScore(basket, { kind: "goals", a: 44, b: 41, extraTime: true }, { knockout: false, allowsDraw: false })).toEqual({ ok: true, winner: "a" });
    // Sans départage prévu en phase finale : l'organisateur désigne l'équipe qualifiée.
    expect(checkScore(foot("none"), { kind: "goals", a: 0, b: 0 }, ko)).toMatchObject({ ok: false });
    expect(checkScore(foot("none"), { kind: "goals", a: 0, b: 0 }, { ...ko, chosen: "a" })).toEqual({ ok: true, winner: "a" });
  });
});

describe("libellés et totaux", () => {
  it("affiche le score dans chaque langue", () => {
    expect(formatScore(i18nFr, sets([6, 4], [3, 6], [10, 8]), "padel")).toBe("6-4 · 3-6 · 10-8");
    expect(formatScore(i18nFr, sets([6, 4]), "padel", true)).toBe("4-6");
    expect(formatScore(i18nFr, { kind: "goals", a: 1, b: 1, shootout: [4, 3] }, "football")).toBe("1 – 1 · tirs au but 4-3");
    expect(formatScore(i18nFr, { kind: "goals", a: 3, b: 2, extraTime: true }, "handball")).toBe("3 – 2 a.p.");
    expect(formatScore(testI18n("de"), { kind: "goals", a: 1, b: 1, shootout: [4, 3] }, "football")).toContain("4-3");
    expect(formatScore(i18nFr, null, "padel")).toBe("");
  });

  it("totaux : super tie-break compté 1-0 en jeux", () => {
    expect(scoreTotals({ kind: "sets", sets: [[6, 4], [3, 6], [10, 8]], lastSetPoints: true })).toEqual({ main: [2, 1], second: [10, 10] });
    expect(scoreTotals({ kind: "goals", a: 3, b: 1 })).toEqual({ main: [3, 1], second: [3, 1] });
  });
});
