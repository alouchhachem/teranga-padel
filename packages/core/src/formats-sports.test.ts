/**
 * Formats et barèmes officiels par sport : nouveaux formats du moteur LIVE et de la validation
 * (basket 3x3, prolongation au point en or, double prolongation du handball, sets à 4 jeux,
 * tie-break en N points, point décisif du format), barème FIVB, bonus rugby et départage personnalisé.
 */
import { describe, expect, it } from "vitest";
import {
  applyRulesPreset,
  criteriaRows,
  drawValuesFrom,
  formatOptions,
  initialDrawValues,
  matchingPreset,
  matchingRulesPreset,
  moveCriterion,
  officialRulesReminder,
  rulesFields,
  rulesPresetOptions,
  setPhaseFormat,
  toggleCriterion,
  updateRules,
} from "./draw-form";
import { drawPhases } from "./draws";
import { formatGoldenPoint, liveFinalScore, liveScoreButtons, liveState, type LiveConfig, type LiveEvent, type LiveEventInput, type LiveSetsState, type LiveTimedState } from "./live";
import { liveHistoryLines } from "./live-labels";
import { checkScore, normalizeScore, scoreRows, scoreToInput, type MatchScore } from "./scores";
import type { ScoreFormat } from "./score-formats";
import { SPORTS, officialRules } from "./sports";
import { criteriaSummary, legacyOrder, rulesSummary, standingRulesOf, storedStandingRules, type StandingRules } from "./standing-rules";
import { matchPoints, poolStandings, rankAcrossPools, resolveBracket, type ResultMatch } from "./standings";
import { drawSchema as baseDrawSchema } from "./tournament-schemas";
import type { SportId } from "./sports";

const drawSchema = (sport: SportId) => baseDrawSchema({ sport, startsOn: "2027-05-08", endsOn: "2027-05-08" });
function tournamentInputs() {
  const v = initialDrawValues({ sport: "football", startsOn: "2027-05-08", endsOn: "2027-05-08" });
  const { matchMinutesTouched: _t, ...validFoot } = { ...v, name: "U13" };
  return { drawSchema, validFoot };
}
import { i18nFr as fr, testI18n } from "./test-i18n";

const cfg = (format: ScoreFormat, over: Partial<LiveConfig> = {}): LiveConfig => ({ format, goldenPoint: false, knockout: true, allowsDraw: false, ...over });

function journal() {
  let n = 0;
  let clock = 1_000_000;
  const events: LiveEvent[] = [];
  const add = (e: LiveEventInput, advanceMs = 1000) => {
    clock += advanceMs;
    events.push({ id: `e${++n}`, at: clock, ...e } as LiveEvent);
  };
  return {
    events,
    point: (side: "a" | "b", times = 1) => {
      for (let i = 0; i < times; i++) add({ type: "point", side });
    },
    game: (side: "a" | "b", times = 1) => {
      for (let i = 0; i < times * 4; i++) add({ type: "point", side });
    },
    goal: (side: "a" | "b", points?: number, isTry?: boolean) => add({ type: "goal", side, points, try: isTry }),
    end: (segment: number) => add({ type: "period", end: segment }, 60_000),
    kick: (side: "a" | "b", scored: boolean) => add({ type: "kick", side, scored }),
  };
}
const timed = (config: LiveConfig, events: LiveEvent[]) => liveState(config, events) as LiveTimedState;
const sets = (config: LiveConfig, events: LiveEvent[]) => liveState(config, events) as LiveSetsState;

/* ---------- Formats officiels ---------- */

describe("formats officiels par sport", () => {
  it("chaque sport : le format par défaut en tête (l'officiel, le rugby à 7 au rugby), barème des nouveaux tableaux", () => {
    expect(SPORTS.football.options[0].pools).toEqual({ type: "timed", periods: 2, minutes: 45, tiebreak: "none" });
    expect(SPORTS.basketball.options[0].pools).toMatchObject({ periods: 4, minutes: 10, tiebreak: "extra_time", extraTimeMinutes: 5 });
    expect(SPORTS.handball.options[0].pools).toMatchObject({ periods: 2, minutes: 30 });
    expect(SPORTS.volleyball.options[0].pools).toEqual({ type: "sets_points", setsToWin: 3, pointsPerSet: 25, decidingSetPoints: 15 });
    expect(SPORTS.tennis.options[0].pools).toEqual({ type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "full", decisivePoint: false });
    expect(SPORTS.padel.options[0].pools).toEqual({ type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak", decisivePoint: true });
    expect(SPORTS.rugby.options[0].pools).toMatchObject({ periods: 2, minutes: 7 });
    expect(SPORTS.rugby.options[1]).toMatchObject({ id: "fifteens", pools: { periods: 2, minutes: 40 }, rules: "world_rugby" });
    // Football : le forfait ne retire pas de point.
    expect(officialRules("football")).toMatchObject({ win: 3, draw: 1, loss: 0, forfeit: 0 });
    expect(officialRules("basketball")).toMatchObject({ win: 2, loss: 1, forfeit: 0, order: ["points", "head_to_head", "main_diff", "scored"] });
    expect(officialRules("handball")).toMatchObject({ win: 3, draw: 2, loss: 1 });
    expect(officialRules("volleyball")).toMatchObject({ win: 3, tightWin: 2, tightLoss: 1, loss: 0 });
    expect(officialRules("rugby")).toMatchObject({ win: 3, draw: 2, loss: 1, offensiveBonus: null, defensiveBonus: null });
    // Rugby à XV : World Rugby (défaite de 7 points ou moins) proposé d'abord, puis FFR (5 points ou moins).
    expect(SPORTS.rugby.rulesPresets.map((p) => p.id)).toEqual(["sevens", "world_rugby", "ffr", "no_bonus"]);
    expect(SPORTS.rugby.rulesPresets[1].rules).toMatchObject({ win: 4, draw: 2, loss: 0, offensiveBonus: { kind: "tries", value: 4 }, defensiveBonus: { margin: 7 } });
    expect(SPORTS.rugby.rulesPresets[2].rules).toMatchObject({ win: 4, draw: 2, loss: 0, offensiveBonus: { kind: "try_margin", value: 3 }, defensiveBonus: { margin: 5 } });
  });

  it("nouveau tableau de rugby : rugby à 7 par défaut ; option des poules → barème associé", () => {
    const ctx = { sport: "rugby" as const, startsOn: "2027-05-08", endsOn: "2027-05-08" };
    let v = initialDrawValues(ctx);
    expect(v.formats.poules).toEqual({ type: "timed", periods: 2, minutes: 7, tiebreak: "none" });
    expect(v.formats.r2).toEqual({ type: "timed", periods: 2, minutes: 7, tiebreak: "extra_time", extraTimeMinutes: 5, extraTimeTarget: 1 });
    expect(v).toMatchObject({ pointsWin: 3, pointsDraw: 2, pointsLoss: 1, matchMinutes: 25 });
    expect(matchingRulesPreset(v, "rugby")).toBe(0);
    expect(formatOptions(fr, "rugby", "poules").map((o) => o.label).slice(0, 2)).toEqual(["Rugby à 7 (recommandé) · 2 × 7 min", "Rugby à XV · 2 × 40 min"]);
    // Rugby à XV : barème World Rugby (défaite de 7 points ou moins), durée proposée de nouveau.
    v = setPhaseFormat(v, "rugby", "poules", SPORTS.rugby.options[1].pools, 1);
    expect(v).toMatchObject({ pointsWin: 4, pointsDraw: 2, pointsLoss: 0, matchMinutes: 105 });
    expect(v.standing).toMatchObject({ offensiveBonus: { kind: "tries", value: 4 }, defensiveBonus: { margin: 7 } });
    expect(matchingRulesPreset(v, "rugby")).toBe(1);
    // FFR (son règlement : 5 points ou moins) reste au choix.
    v = applyRulesPreset(v, "rugby", 2);
    expect(v.standing?.defensiveBonus).toEqual({ margin: 5 });
    // Retour au rugby à 7 : barème 3 / 2 / 1.
    v = setPhaseFormat(v, "rugby", "poules", SPORTS.rugby.options[0].pools, 0);
    expect(v).toMatchObject({ pointsWin: 3, pointsDraw: 2, pointsLoss: 1, matchMinutes: 25 });
    expect(v.standing?.offensiveBonus).toBeNull();
    // Barème personnalisé : il n'est plus remplacé par le choix d'un format.
    v = updateRules(v, "rugby", "win", 5);
    expect(matchingRulesPreset(v, "rugby")).toBe(-1);
    v = setPhaseFormat(v, "rugby", "poules", SPORTS.rugby.options[1].pools, 1);
    expect(v.pointsWin).toBe(5);
  });

  it("tableau de rugby existant (XV, FFR) : format et barème repris tels quels", () => {
    const ffr = SPORTS.rugby.rulesPresets.find((p) => p.id === "ffr")!.rules;
    const v = drawValuesFrom(
      {
        ...initialDrawValues({ sport: "rugby", startsOn: "2027-05-08", endsOn: "2027-05-08" }),
        pointsWin: 4,
        pointsDraw: 2,
        pointsLoss: 0,
        standing: storedStandingRules(ffr),
        matchMinutes: 105,
        formats: { poules: { type: "timed", periods: 2, minutes: 40, tiebreak: "none" } },
      },
      "rugby",
    );
    expect(v).toMatchObject({ pointsWin: 4, pointsDraw: 2, pointsLoss: 0, matchMinutes: 105 });
    expect(v.standing?.defensiveBonus).toEqual({ margin: 5 });
    expect(matchingRulesPreset(v, "rugby")).toBe(2);
    expect(matchingPreset("rugby", "poules", v.formats.poules)).toBe(1);
  });

  it("barèmes proposés et rappel du barème officiel", () => {
    expect(rulesPresetOptions(fr, "handball").map((o) => o.label)).toEqual([
      "Officiel FFHB (recommandé) — Victoire 3 · Nul 2 · Défaite 1 · Forfait 0",
      "International (IHF) — Victoire 2 · Nul 1 · Défaite 0 · Forfait 0",
    ]);
    expect(rulesPresetOptions(fr, "volleyball")[0].label).toBe(
      "Officiel FIVB (recommandé) — Victoire nette 3 · au set décisif 2 · défaite au set décisif 1 · défaite nette 0 · Forfait 0",
    );
    expect(officialRulesReminder(fr, "football")).toBe(
      "Barème officiel (FFF) : Victoire 3 · Nul 1 · Défaite 0 · Forfait 0. Départage : Points › confrontation directe › différence de buts › buts marqués.",
    );
    expect(rulesPresetOptions(fr, "rugby").map((o) => o.label)).toEqual([
      "Officiel Rugby à 7 (recommandé) — Victoire 3 · Nul 2 · Défaite 1 · Forfait 0",
      "World Rugby — Victoire 4 · Nul 2 · Défaite 0 · Forfait 0 · bonus offensif : 4 essais · bonus défensif : défaite de 7 points ou moins",
      "FFR — Victoire 4 · Nul 2 · Défaite 0 · Forfait 0 · bonus offensif : 3 essais de plus · bonus défensif : défaite de 5 points ou moins",
      "Sans bonus — Victoire 4 · Nul 2 · Défaite 0 · Forfait 0",
    ]);
    expect(rulesSummary(fr, SPORTS.rugby.rulesPresets[2].rules, true)).toBe(
      "Victoire 4 · Nul 2 · Défaite 0 · Forfait 0 · bonus offensif : 3 essais de plus · bonus défensif : défaite de 5 points ou moins",
    );
    expect(criteriaSummary(testI18n("de"), officialRules("basketball").order, "basketball")).toBe("Punkte › Direkter Vergleich › Punktdifferenz › Erzielte Punkte");
  });

  it("barème personnalisé : champs, bonus, ordre des critères", () => {
    let v = initialDrawValues({ sport: "volleyball", startsOn: "2027-05-08", endsOn: "2027-05-08" });
    expect(rulesFields(fr, v, "volleyball").map((f) => f.key)).toEqual(["win", "loss", "forfeit", "tight", "tightWin", "tightLoss"]);
    v = updateRules(v, "volleyball", "tight", false);
    expect(v.standing).toMatchObject({ tightWin: null, tightLoss: null });
    v = applyRulesPreset(v, "volleyball", 0);
    expect(criteriaRows(fr, v, "volleyball").filter((r) => r.active).map((r) => r.label)).toEqual([
      "Victoires",
      "Points",
      "Ratio de sets",
      "Ratio de points",
      "Confrontation directe",
    ]);
    v = moveCriterion(v, "volleyball", "points", -1);
    expect(v.standing?.order.slice(0, 2)).toEqual(["points", "wins"]);
    v = toggleCriterion(v, "volleyball", "head_to_head");
    expect(v.standing?.order).not.toContain("head_to_head");
    v = toggleCriterion(v, "volleyball", "second_diff");
    expect(v.standing?.order.at(-1)).toBe("second_diff");
    let r = initialDrawValues({ sport: "rugby", startsOn: "2027-05-08", endsOn: "2027-05-08" });
    expect(rulesFields(fr, r, "rugby").map((f) => f.key)).toEqual(["win", "draw", "loss", "forfeit", "offensiveKind", "defensive"]);
    r = updateRules(r, "rugby", "win", 4);
    r = updateRules(r, "rugby", "loss", 0);
    r = updateRules(r, "rugby", "offensiveKind", "tries");
    expect(r.standing?.offensiveBonus).toEqual({ kind: "tries", value: 4 });
    // Bonus défensif activé : défaite de 7 points ou moins par défaut.
    r = updateRules(r, "rugby", "defensive", true);
    expect(r.standing?.defensiveBonus).toEqual({ margin: 7 });
    expect(rulesFields(fr, r, "rugby").map((f) => f.key)).toEqual(["win", "draw", "loss", "forfeit", "offensiveKind", "offensiveValue", "defensive", "defensiveMargin"]);
    expect(matchingRulesPreset(r, "rugby")).toBe(1); // World Rugby
    r = updateRules(r, "rugby", "defensiveMargin", 5);
    expect(matchingRulesPreset(r, "rugby")).toBe(-1);
    // Les essais ne sont un critère qu'au rugby.
    expect(criteriaRows(fr, initialDrawValues({ sport: "football", startsOn: "2027-05-08", endsOn: "2027-05-08" }), "football").map((x) => x.criterion)).not.toContain("tries");
  });

  it("validation du tableau : barème au set décisif cohérent, bonus réservés au rugby", () => {
    const { drawSchema, validFoot } = tournamentInputs();
    const ok = drawSchema("football").safeParse(validFoot);
    expect(ok.success).toBe(true);
    const bonus = { ...validFoot, standing: { ...storedStandingRules(officialRules("football")), defensiveBonus: { margin: 5 } } };
    expect(drawSchema("football").safeParse(bonus).success).toBe(false);
    const tight = { ...validFoot, standing: { ...storedStandingRules(officialRules("football")), tightWin: 9 } };
    expect(drawSchema("football").safeParse(tight).success).toBe(false);
    expect(drawSchema("football").safeParse({ ...validFoot, standing: null }).success).toBe(true);
  });
});

/* ---------- Moteur LIVE ---------- */

describe("LIVE : nouveaux formats", () => {
  it("basket 3x3 : premier à 21 points, tirs à 1 et 2 points", () => {
    const f = SPORTS.basketball.options[1].pools;
    expect(liveScoreButtons("basketball", f).map((b) => b.points)).toEqual([1, 2]);
    expect(liveScoreButtons("basketball", SPORTS.basketball.options[0].pools).map((b) => b.points)).toEqual([1, 2, 3]);
    const j = journal();
    for (let i = 0; i < 10; i++) j.goal("a", 2);
    j.goal("b", 2);
    let s = timed(cfg(f, { knockout: false }), j.events);
    expect(s.goals).toEqual([20, 2]);
    expect(s.finished).toBe(false);
    j.goal("a", 1);
    s = timed(cfg(f, { knockout: false }), j.events);
    expect(s).toMatchObject({ finished: true, winner: "a", goals: [21, 2] });
    expect(liveFinalScore(s)).toEqual({ kind: "goals", a: 21, b: 2 });
  });

  it("basket 3x3 : prolongation, premier à 2 points marqués", () => {
    const f = SPORTS.basketball.options[1].pools;
    const j = journal();
    j.goal("a", 2);
    j.goal("b", 2);
    j.end(0);
    let s = timed(cfg(f, { knockout: false }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", minutes: 0 });
    j.goal("b", 1);
    j.goal("a", 1);
    s = timed(cfg(f, { knockout: false }), j.events);
    expect(s.finished).toBe(false);
    j.goal("a", 1);
    s = timed(cfg(f, { knockout: false }), j.events);
    expect(s).toMatchObject({ finished: true, winner: "a", extraTime: true, goals: [4, 3] });
    expect(checkScore(f, liveFinalScore(s)!, { knockout: false, allowsDraw: false })).toMatchObject({ ok: true, winner: "a" });
  });

  it("rugby à 7 : prolongation en mort subite par périodes de 5 min", () => {
    const f = SPORTS.rugby.options[0].knockout;
    const j = journal();
    j.goal("a", 5, true);
    j.goal("b", 5, true);
    j.end(0);
    j.end(1);
    let s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", number: 1, minutes: 5 });
    // Pas de point dans la 1re période : nouvelle période de 5 min.
    j.end(2);
    s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", number: 2 });
    j.goal("b", 3);
    s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s).toMatchObject({ finished: true, winner: "b", goals: [5, 8], tries: [1, 1] });
    expect(liveFinalScore(s)).toEqual({ kind: "goals", a: 5, b: 8, extraTime: true, tries: [1, 1] });
  });

  it("rugby : essai 5, transformation 2, pénalité 3 ; libellés du fil", () => {
    const f = SPORTS.rugby.options[0].pools;
    expect(liveScoreButtons("rugby", f)).toEqual([
      { points: 5, try: true, kind: "try" },
      { points: 2, kind: "conversion" },
      { points: 3, kind: "kick" },
    ]);
    const j = journal();
    j.goal("a", 5, true);
    j.goal("a", 2);
    j.goal("b", 3);
    const s = timed(cfg(f, { knockout: false, allowsDraw: true }), j.events);
    expect(s.goals).toEqual([7, 3]);
    expect(s.tries).toEqual([1, 0]);
    expect(liveHistoryLines(fr, s, { a: "A", b: "B" }, f, "rugby").map((l) => l.text)).toEqual(["Pénalité / drop B (+3)", "Transformation A (+2)", "🏉 Essai A (+5)"]);
  });

  it("football : prolongation de 2 × 15 min puis tirs au but", () => {
    const f = SPORTS.football.options[0].knockout;
    const j = journal();
    j.end(0);
    j.end(1);
    let s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", number: 1, minutes: 15 });
    // But dans la 1re période de prolongation : la 2e se joue quand même.
    j.goal("a");
    j.end(2);
    s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", number: 2, minutes: 15 });
    j.goal("b");
    j.end(3);
    s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.phase).toBe("shootout");
  });

  it("handball : jusqu'à deux prolongations de 2 × 5 min, puis jets de 7 m", () => {
    const f = SPORTS.handball.options[0].knockout;
    const j = journal();
    j.end(0);
    j.end(1);
    j.end(2);
    j.end(3);
    let s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", number: 3, minutes: 5 });
    j.end(4);
    j.end(5);
    s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.phase).toBe("shootout");
    for (let i = 0; i < 3; i++) {
      j.kick("a", true);
      j.kick("b", false);
    }
    s = timed(cfg(f, { allowsDraw: true }), j.events);
    expect(s.winner).toBe("a");
  });

  it("tennis : sets à 4 jeux, tie-break à 4-4, point décisif du format", () => {
    const f = SPORTS.tennis.options[2].pools;
    expect(formatGoldenPoint(f, false)).toBe(true);
    expect(formatGoldenPoint({ type: "sets_games", setsToWin: 1, gamesPerSet: 6, decidingSet: "full" }, true)).toBe(true);
    expect(formatGoldenPoint(SPORTS.padel.options[1].pools, true)).toBe(false);
    const j = journal();
    j.game("a", 3);
    j.game("b", 3);
    j.game("a");
    j.game("b");
    let s = sets(cfg(f, { goldenPoint: true }), j.events);
    expect(s.mode).toBe("tiebreak");
    j.point("a", 7);
    s = sets(cfg(f, { goldenPoint: true }), j.events);
    expect(s.sets[0]).toEqual({ games: [5, 4], tiebreak: [7, 0] });
    // Point décisif à 40-40.
    j.point("b", 3);
    j.point("a", 3);
    j.point("a");
    s = sets(cfg(f, { goldenPoint: true }), j.events);
    expect(s.games).toEqual([1, 0]);
  });

  it("tie-break et super tie-break en N points", () => {
    const f: ScoreFormat = { type: "sets_games", setsToWin: 2, gamesPerSet: 4, decidingSet: "super_tiebreak", tiebreakAt: 3, tiebreakPoints: 5, superTiebreakPoints: 7 };
    expect(scoreRows(f).map((r) => [r.kind, r.target, r.tiebreakPoints])).toEqual([
      ["games", 4, 5],
      ["games", 4, 5],
      ["superTiebreak", 7, undefined],
    ]);
    const j = journal();
    j.game("a", 3);
    j.game("b", 3);
    j.point("a", 5);
    j.game("b", 4);
    j.point("a", 7);
    const s = sets(cfg(f), j.events);
    expect(s.finished).toBe(true);
    expect(liveFinalScore(s)).toEqual({ kind: "sets", sets: [[4, 3], [0, 4], [7, 0]], lastSetPoints: true, tiebreaks: [[5, 0], null, null] });
    expect(checkScore(f, { kind: "sets", sets: [[4, 3], [0, 4], [7, 5]] }, { knockout: true, allowsDraw: false })).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(f, { kind: "sets", sets: [[4, 3], [0, 4], [10, 5]] }, { knockout: true, allowsDraw: false }).ok).toBe(false);
  });

  it("volley FIVB : 3 sets gagnants, 5e set en 15", () => {
    const f = SPORTS.volleyball.options[0].pools;
    expect(checkScore(f, { kind: "sets", sets: [[25, 20], [20, 25], [25, 23], [23, 25], [15, 13]] }, { knockout: false, allowsDraw: false })).toMatchObject({
      ok: true,
      winner: "a",
      sets: [3, 2],
    });
    expect(checkScore(f, { kind: "sets", sets: [[25, 20], [25, 20]] }, { knockout: false, allowsDraw: false }).ok).toBe(false);
  });
});

/* ---------- Score final ---------- */

describe("score final : essais (rugby)", () => {
  const f = SPORTS.rugby.options[0].pools;
  it("essais gardés, un essai vaut au moins 5 points", () => {
    const input: MatchScore = { kind: "goals", a: 24, b: 10, tries: [3, 1] };
    expect(normalizeScore(f, input)).toEqual(input);
    expect(normalizeScore(f, { kind: "goals", a: 6, b: 3, tries: [0, 0] })).toEqual({ kind: "goals", a: 6, b: 3 });
    expect(scoreToInput(f, input)).toEqual(input);
    expect(checkScore(f, input, { knockout: false, allowsDraw: true })).toMatchObject({ ok: true, winner: "a" });
    expect(checkScore(f, { kind: "goals", a: 12, b: 10, tries: [3, 1] }, { knockout: false, allowsDraw: true })).toMatchObject({ ok: false });
  });
});

/* ---------- Classements ---------- */

const finished = (id: string, teamA: string, teamB: string, score: MatchScore | null, winner: string | null, finish: "played" | "walkover" = "played"): ResultMatch => ({
  id,
  poolId: "p1",
  phase: "poules",
  bracket: "main",
  slot: 0,
  teamA,
  teamB,
  sourceA: null,
  sourceB: null,
  status: "finished",
  finish,
  winner,
  score,
});
const setsScore = (list: [number, number][]): MatchScore => ({ kind: "sets", sets: list });

describe("classement : barème FIVB", () => {
  const fivb = officialRules("volleyball");
  it("3-0 / 3-1 : 3 pts ; 3-2 : 2 pts et 1 pt au perdant", () => {
    const m30 = finished("m1", "a", "b", setsScore([[25, 20], [25, 20], [25, 20]]), "a");
    const m32 = finished("m2", "a", "c", setsScore([[25, 20], [20, 25], [25, 20], [20, 25], [13, 15]]), "c");
    expect(matchPoints(m30, "a", fivb)).toEqual({ points: 3, bonus: 0 });
    expect(matchPoints(m30, "b", fivb)).toEqual({ points: 0, bonus: 0 });
    expect(matchPoints(m32, "c", fivb)).toEqual({ points: 2, bonus: 0 });
    expect(matchPoints(m32, "a", fivb)).toEqual({ points: 1, bonus: 0 });
    // 2 sets gagnants : 2-1 compte comme un match au set décisif.
    expect(matchPoints(finished("m3", "a", "b", setsScore([[25, 20], [20, 25], [15, 10]]), "a"), "a", fivb).points).toBe(2);
    // Forfait : 0 point au forfait, victoire nette au vainqueur.
    const wo = finished("m4", "a", "b", null, "a", "walkover");
    expect(matchPoints(wo, "a", fivb).points).toBe(3);
    expect(matchPoints(wo, "b", fivb).points).toBe(0);
  });

  it("classement : victoires, puis points, puis ratio de sets", () => {
    const teams = ["a", "b", "c", "d"];
    const list = [
      finished("1", "a", "b", setsScore([[25, 20], [20, 25], [25, 20], [20, 25], [15, 13]]), "a"), // a 2, b 1
      finished("2", "c", "d", setsScore([[25, 20], [25, 20], [25, 20]]), "c"), // c 3
      finished("3", "a", "c", setsScore([[20, 25], [20, 25], [20, 25]]), "c"), // c 3
      finished("4", "b", "d", setsScore([[25, 10], [25, 10], [25, 10]]), "b"), // b 3
      finished("5", "a", "d", setsScore([[25, 10], [25, 10], [25, 10]]), "a"), // a 3
      finished("6", "b", "c", setsScore([[25, 20], [25, 20], [20, 25], [25, 20]]), "b"), // b 3
    ];
    const rows = poolStandings(teams, list, fivb, new Map());
    // a : 2 victoires, 5 pts ; b : 2 victoires, 7 pts ; c : 2 victoires, 6 pts ; d : 0.
    expect(rows.map((r) => [r.teamId, r.wins, r.points])).toEqual([
      ["b", 2, 7],
      ["c", 2, 6],
      ["a", 2, 5],
      ["d", 0, 0],
    ]);
  });
});

describe("classement : bonus rugby", () => {
  const ffr = SPORTS.rugby.rulesPresets.find((p) => p.id === "ffr")!.rules;
  const wr = SPORTS.rugby.rulesPresets.find((p) => p.id === "world_rugby")!.rules;
  const goals = (a: number, b: number, tries?: [number, number]): MatchScore => ({ kind: "goals", a, b, tries });
  it("FFR : bonus offensif à 3 essais d'écart, bonus défensif à 5 points ou moins", () => {
    const m = finished("1", "a", "b", goals(31, 26, [4, 1]), "a");
    expect(matchPoints(m, "a", ffr)).toEqual({ points: 5, bonus: 1 });
    expect(matchPoints(m, "b", ffr)).toEqual({ points: 1, bonus: 1 });
    const close = finished("2", "a", "b", goals(20, 14, [2, 1]), "a");
    expect(matchPoints(close, "a", ffr).points).toBe(4);
    expect(matchPoints(close, "b", ffr).points).toBe(0);
    // Essais non saisis : pas de bonus offensif.
    expect(matchPoints(finished("3", "a", "b", goals(40, 0), "a"), "a", ffr).points).toBe(4);
    // Nul : 2 points chacun, pas de bonus défensif.
    expect(matchPoints(finished("4", "a", "b", goals(10, 10, [1, 1]), null), "a", ffr).points).toBe(2);
  });

  it("World Rugby : bonus à 4 essais (même en cas de défaite), défaite de 7 points ou moins", () => {
    const m = finished("1", "a", "b", goals(35, 28, [5, 4]), "a");
    expect(matchPoints(m, "a", wr)).toEqual({ points: 5, bonus: 1 });
    expect(matchPoints(m, "b", wr)).toEqual({ points: 2, bonus: 2 });
  });

  it("classement avec bonus, puis essais marqués", () => {
    const teams = ["a", "b", "c"];
    const list = [
      finished("1", "a", "b", goals(30, 25, [4, 1]), "a"), // a 5, b 1
      finished("2", "b", "c", goals(20, 10, [2, 1]), "b"), // b 4
      finished("3", "c", "a", goals(15, 12, [1, 0]), "c"), // c 4, a 1
    ];
    const rows = poolStandings(teams, list, ffr, new Map());
    expect(rows.map((r) => [r.teamId, r.points, r.bonus, r.triesFor])).toEqual([
      ["a", 6, 2, 4],
      ["b", 5, 1, 3],
      ["c", 4, 0, 2],
    ]);
  });
});

describe("classement : départage personnalisé et tableaux d'origine", () => {
  const goals = (a: number, b: number): MatchScore => ({ kind: "goals", a, b });
  it("anciens tableaux : mêmes règles qu'avant (points › confrontation › différence › buts marqués)", () => {
    expect(standingRulesOf("football", { win: 3, draw: 1, loss: 0 }, null)).toEqual({
      win: 3,
      draw: 1,
      loss: 0,
      forfeit: 0,
      tightWin: null,
      tightLoss: null,
      offensiveBonus: null,
      defensiveBonus: null,
      order: ["points", "head_to_head", "main_diff", "scored"],
    });
    expect(legacyOrder("padel")).toEqual(["points", "head_to_head", "main_diff", "second_diff"]);
    // Réglages illisibles : règles d'origine.
    expect(standingRulesOf("padel", { win: 3, draw: 0, loss: 0 }, { order: ["inconnu"] }).order).toEqual(legacyOrder("padel"));
  });

  it("FIFA (différence de buts avant la confrontation directe) contre FFF", () => {
    const teams = ["a", "b", "c"];
    const list = [finished("1", "a", "b", goals(1, 0), "a"), finished("2", "b", "c", goals(5, 0), "b"), finished("3", "c", "a", goals(1, 0), "c")];
    // Tous à 3 points. FFF : confrontation directe à 3 points chacun → différence : b +4, a 0, c -4.
    const fff = poolStandings(teams, list, officialRules("football"), new Map());
    expect(fff.map((r) => r.teamId)).toEqual(["b", "a", "c"]);
    const custom: StandingRules = { ...officialRules("football"), order: ["scored", "points"] };
    expect(poolStandings(teams, list, custom, new Map()).map((r) => r.teamId)).toEqual(["b", "a", "c"]);
    const fewest: StandingRules = { ...officialRules("football"), order: ["points", "wins"] };
    // Égalité complète : tête de série.
    expect(poolStandings(teams, list, fewest, new Map([["c", 1]])).map((r) => r.teamId)).toEqual(["c", "a", "b"]);
  });

  it("forfait : FFF 0 point (aucun point retiré), −1 en barème personnalisé", () => {
    const m = finished("1", "a", "b", null, "a", "walkover");
    expect(matchPoints(m, "b", officialRules("football")).points).toBe(0);
    expect(matchPoints(m, "b", { ...officialRules("football"), forfeit: -1 }).points).toBe(-1);
    expect(matchPoints(m, "b", standingRulesOf("football", { win: 3, draw: 1, loss: 0 }, null)).points).toBe(0);
  });

  it("entre poules : moyennes des critères sans confrontation directe", () => {
    const row = (teamId: string, played: number, points: number, wins: number, poolPosition: number) => ({
      teamId,
      rank: 2,
      played,
      wins,
      draws: 0,
      losses: played - wins,
      points,
      mainFor: 0,
      mainAgainst: 0,
      secondFor: 0,
      secondAgainst: 0,
      headToHead: 9,
      bonus: 0,
      triesFor: 0,
      ts: 99,
      position: 2,
      poolPosition,
    });
    const rows = [row("x", 3, 6, 2, 1), row("y", 2, 5, 1, 2)];
    expect(rankAcrossPools(rows, ["points"]).map((r) => r.teamId)).toEqual(["y", "x"]); // 2,5 > 2 par match
    expect(rankAcrossPools(rows, ["wins"]).map((r) => r.teamId)).toEqual(["x", "y"]); // 0,67 > 0,5
  });

  it("phase finale : remplie selon le barème du tableau", () => {
    const rules = officialRules("volleyball");
    const pools = [{ id: "p1", position: 1, teamIds: ["a", "b", "c"] }];
    const list: ResultMatch[] = [
      finished("1", "a", "b", setsScore([[25, 20], [20, 25], [25, 20], [20, 25], [15, 13]]), "a"),
      finished("2", "b", "c", setsScore([[25, 20], [25, 20], [25, 20]]), "b"),
      finished("3", "c", "a", setsScore([[25, 20], [25, 20], [20, 25], [25, 20]]), "c"),
      { ...finished("f", "x", "y", null, null), poolId: null, phase: "r2", status: "scheduled", finish: null, teamA: null, teamB: null, sourceA: { type: "pool_rank", pool: 1, rank: 1 }, sourceB: { type: "pool_rank", pool: 1, rank: 2 } },
    ];
    // Toutes à 1 victoire ; points : b 3+1 = 4, c 3, a 2 → finale b contre c.
    const res = resolveBracket({ draw: { poolCount: 1, qualifiedCount: 2, points: rules }, pools, matches: list, seeds: new Map() });
    expect(res.get("f")).toEqual({ teamA: "b", teamB: "c" });
  });
});

describe("tous les sports : nouveaux tableaux valides", () => {
  it("valeurs initiales de chaque sport acceptées par le schéma", () => {
    const { drawSchema } = tournamentInputs();
    for (const sport of Object.keys(SPORTS) as (keyof typeof SPORTS)[]) {
      const v = initialDrawValues({ sport, startsOn: "2027-05-08", endsOn: "2027-05-08" });
      const { matchMinutesTouched: _t, ...input } = { ...v, name: "Test" };
      const parsed = drawSchema(sport).safeParse(input);
      expect(parsed.success, sport).toBe(true);
      expect(Object.keys(v.formats)).toEqual(drawPhases(8));
    }
  });
});
