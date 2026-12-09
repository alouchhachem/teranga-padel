import { describe, expect, it } from "vitest";
import {
  applyLiveOps,
  effectiveTiebreak,
  gamePointLabels,
  liveClock,
  liveCurrentScore,
  liveDisplay,
  liveFinalScore,
  liveState,
  liveUndoTarget,
  parseLiveEvents,
  shootoutDecided,
  type LiveConfig,
  type LiveEvent,
  type LiveEventInput,
  type LiveSetsState,
  type LiveTimedState,
} from "./live";
import { checkScore, formatScore, normalizeScore, type MatchScore } from "./scores";
import type { ScoreFormat } from "./score-formats";
import { i18nFr } from "./test-i18n";

const padel: ScoreFormat = { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak" };
const tennisFull: ScoreFormat = { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "full" };
const tennisTbDecider: ScoreFormat = { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "tiebreak" };
const fourGames: ScoreFormat = { type: "sets_games", setsToWin: 1, gamesPerSet: 4, tiebreakAt: 3, decidingSet: "full" };
const superTb: ScoreFormat = { type: "super_tiebreak", points: 10 };
const volley: ScoreFormat = { type: "sets_points", setsToWin: 3, pointsPerSet: 25, decidingSetPoints: 15 };
const foot = (tiebreak: "none" | "penalties" | "extra_time" | "extra_time_penalties", extra?: number): ScoreFormat => ({
  type: "timed",
  periods: 2,
  minutes: 10,
  tiebreak,
  extraTimeMinutes: extra,
});

const cfg = (format: ScoreFormat, over: Partial<LiveConfig> = {}): LiveConfig => ({ format, goldenPoint: false, knockout: true, allowsDraw: false, ...over });

/** Fabrique d'événements : identifiants et heures croissants. */
function journal() {
  let n = 0;
  let clock = 1_000_000;
  const events: LiveEvent[] = [];
  const add = (e: LiveEventInput & { at?: number }, advanceMs = 1000) => {
    clock += advanceMs;
    const ev = { id: `e${++n}`, at: e.at ?? clock, ...e } as LiveEvent;
    events.push(ev);
    return ev;
  };
  return {
    events,
    add,
    serve: (side: "a" | "b") => add({ type: "serve", side }),
    point: (side: "a" | "b", times = 1) => {
      for (let i = 0; i < times; i++) add({ type: "point", side });
    },
    /** Jeu blanc gagné par `side` */
    game: (side: "a" | "b", times = 1) => {
      for (let i = 0; i < times * 4; i++) add({ type: "point", side });
    },
    goal: (side: "a" | "b", advanceMs = 1000) => add({ type: "goal", side }, advanceMs),
    run: (advanceMs = 0) => add({ type: "clock", run: true }, advanceMs),
    pause: (advanceMs: number) => add({ type: "clock", run: false }, advanceMs),
    end: (segment: number, advanceMs = 0) => add({ type: "period", end: segment }, advanceMs),
    kick: (side: "a" | "b", scored: boolean) => add({ type: "kick", side, scored }),
    now: () => clock,
  };
}

const sets = (config: LiveConfig, events: LiveEvent[]) => liveState(config, events) as LiveSetsState;
const timed = (config: LiveConfig, events: LiveEvent[]) => liveState(config, events) as LiveTimedState;
const labels = (s: LiveSetsState) => liveDisplay(s, "AV").points;

describe("jeu de tennis / padel", () => {
  it("compte 0-15-30-40 puis jeu", () => {
    const j = journal();
    j.serve("a");
    j.point("a");
    expect(labels(sets(cfg(padel), j.events))).toEqual(["15", "0"]);
    j.point("b");
    j.point("a", 2);
    expect(labels(sets(cfg(padel), j.events))).toEqual(["40", "15"]);
    j.point("a");
    const s = sets(cfg(padel), j.events);
    expect(s.games).toEqual([1, 0]);
    expect(s.points).toEqual([0, 0]);
    expect(s.history.at(-1)).toMatchObject({ kind: "game", side: "a", games: [1, 0], set: 1 });
  });

  it("égalité, avantage, retour à l'égalité puis jeu (sans point en or)", () => {
    const j = journal();
    j.point("a", 3);
    j.point("b", 3);
    let s = sets(cfg(padel), j.events);
    expect(s.situation).toBe("deuce");
    expect(labels(s)).toEqual(["40", "40"]);
    j.point("a");
    s = sets(cfg(padel), j.events);
    expect(s.situation).toBe("advantage");
    expect(labels(s)).toEqual(["AV", "40"]);
    j.point("b");
    s = sets(cfg(padel), j.events);
    expect(s.situation).toBe("deuce");
    expect(s.points).toEqual([3, 3]);
    j.point("b");
    expect(labels(sets(cfg(padel), j.events))).toEqual(["40", "AV"]);
    j.point("b");
    s = sets(cfg(padel), j.events);
    expect(s.games).toEqual([0, 1]);
  });

  it("point en or : à 40-40 le point suivant gagne le jeu", () => {
    const j = journal();
    j.point("a", 3);
    j.point("b", 3);
    const golden = cfg(padel, { goldenPoint: true });
    expect(sets(golden, j.events).situation).toBe("goldenPoint");
    j.point("b");
    const s = sets(golden, j.events);
    expect(s.games).toEqual([0, 1]);
    expect(s.points).toEqual([0, 0]);
  });

  it("service alterné à chaque jeu", () => {
    const j = journal();
    j.serve("b");
    expect(sets(cfg(padel), j.events).server).toBe("b");
    j.game("a");
    expect(sets(cfg(padel), j.events).server).toBe("a");
    j.game("a");
    expect(sets(cfg(padel), j.events).server).toBe("b");
  });

  it("sans choix du service, l'équipe au service reste inconnue", () => {
    const j = journal();
    j.game("a");
    expect(sets(cfg(padel), j.events).server).toBeNull();
  });
});

describe("sets et tie-break", () => {
  it("set gagné à 6-4, 7-5 ; pas à 6-5", () => {
    const j = journal();
    j.game("a", 5);
    j.game("b", 4);
    j.game("a");
    let s = sets(cfg(padel), j.events);
    expect(s.sets).toEqual([{ games: [6, 4], tiebreak: null }]);
    expect(s.set).toBe(2);
    j.game("a", 5);
    j.game("b", 5);
    j.game("a");
    s = sets(cfg(padel), j.events);
    expect(s.games).toEqual([6, 5]);
    expect(s.sets).toHaveLength(1);
    j.game("a");
    s = sets(cfg(padel), j.events);
    expect(s.finished).toBe(true);
    expect(s.winner).toBe("a");
    expect(liveFinalScore(s)).toEqual({ kind: "sets", sets: [[6, 4], [7, 5]] });
  });

  it("tie-break à 6-6 en 7 points à 2 d'écart, points gardés dans le score", () => {
    const j = journal();
    j.serve("a");
    j.game("a", 5);
    j.game("b", 5);
    j.game("a");
    j.game("b");
    let s = sets(cfg(padel), j.events);
    expect(s.mode).toBe("tiebreak");
    expect(s.games).toEqual([6, 6]);
    j.point("a", 6);
    j.point("b", 6);
    s = sets(cfg(padel), j.events);
    expect(s.mode).toBe("tiebreak");
    expect(labels(s)).toEqual(["6", "6"]);
    j.point("b");
    j.point("a");
    j.point("a");
    j.point("a");
    s = sets(cfg(padel), j.events);
    expect(s.sets[0]).toEqual({ games: [7, 6], tiebreak: [9, 7] });
    expect(s.history.at(-1)).toMatchObject({ kind: "set", side: "a", games: [7, 6], tiebreak: [9, 7] });
    // 7-4 direct
    j.game("b", 5);
    j.game("a", 5);
    j.game("b");
    j.game("a");
    j.point("a", 7);
    s = sets(cfg(padel), j.events);
    expect(s.sets[1]).toEqual({ games: [7, 6], tiebreak: [7, 0] });
    const final = liveFinalScore(s)!;
    expect(final).toEqual({ kind: "sets", sets: [[7, 6], [7, 6]], tiebreaks: [[9, 7], [7, 0]] });
    expect(checkScore(padel, final, { knockout: true, allowsDraw: false })).toMatchObject({ ok: true, winner: "a" });
    expect(formatScore(i18nFr, final, "padel")).toBe("7-6 (9-7) · 7-6 (7-0)");
  });

  it("service en tie-break : 1 point puis tous les 2 points ; set suivant à l'autre équipe", () => {
    const j = journal();
    j.serve("a");
    // 12 jeux : a sert les jeux impairs, le tie-break revient à a.
    for (let i = 0; i < 6; i++) {
      j.game("a");
      j.game("b");
    }
    const servers: (string | null)[] = [];
    let s = sets(cfg(padel), j.events);
    servers.push(s.server);
    for (let i = 0; i < 6; i++) {
      j.point(i % 2 ? "a" : "b");
      s = sets(cfg(padel), j.events);
      servers.push(s.server);
    }
    expect(servers).toEqual(["a", "b", "b", "a", "a", "b", "b"]);
    // a gagne le tie-break : le set 2 commence au service de b (qui a reçu en premier).
    j.point("a", 7);
    s = sets(cfg(padel), j.events);
    expect(s.sets[0].games).toEqual([7, 6]);
    expect(s.server).toBe("b");
  });

  it("super tie-break décisif en 10 points (dernier set en points)", () => {
    const j = journal();
    j.serve("a");
    j.game("a", 6);
    j.game("b", 6);
    let s = sets(cfg(padel), j.events);
    expect(s.set).toBe(3);
    expect(s.mode).toBe("points");
    j.point("a", 9);
    j.point("b", 9);
    s = sets(cfg(padel), j.events);
    expect(s.finished).toBe(false);
    expect(liveDisplay(s, "AV")).toMatchObject({ score: { kind: "sets", sets: [[6, 0], [0, 6], [9, 9]] }, points: null });
    j.point("b", 2);
    s = sets(cfg(padel), j.events);
    expect(s.winner).toBe("b");
    const final = liveFinalScore(s)!;
    expect(final).toEqual({ kind: "sets", sets: [[6, 0], [0, 6], [9, 11]], lastSetPoints: true });
    expect(checkScore(padel, final, { knockout: true, allowsDraw: false })).toMatchObject({ ok: true, winner: "b" });
  });

  it("service dans le super tie-break décisif", () => {
    const j = journal();
    j.serve("a");
    j.game("a", 6);
    j.game("b", 6);
    // 12 jeux joués : le 13e « jeu » (super tie-break) revient à a.
    let s = sets(cfg(padel), j.events);
    expect(s.server).toBe("a");
    j.point("a");
    s = sets(cfg(padel), j.events);
    expect(s.server).toBe("b");
  });

  it("tennis en sets complets : 3e set joué en jeux avec tie-break", () => {
    const j = journal();
    j.game("a", 6);
    j.game("b", 6);
    j.game("a", 5);
    j.game("b", 5);
    j.game("a");
    j.game("b");
    j.point("b", 7);
    const s = sets(cfg(tennisFull), j.events);
    expect(s.winner).toBe("b");
    const final = liveFinalScore(s)!;
    expect(final).toEqual({ kind: "sets", sets: [[6, 0], [0, 6], [6, 7]], tiebreaks: [null, null, [0, 7]] });
    expect(checkScore(tennisFull, final, { knockout: true, allowsDraw: false })).toMatchObject({ ok: true, winner: "b" });
    expect(formatScore(i18nFr, final, "tennis")).toBe("6-0 · 0-6 · 6-7 (0-7)");
  });

  it("tie-break décisif en 7 points", () => {
    const j = journal();
    j.game("a", 6);
    j.game("b", 6);
    j.point("a", 7);
    const s = sets(cfg(tennisTbDecider), j.events);
    expect(liveFinalScore(s)).toEqual({ kind: "sets", sets: [[6, 0], [0, 6], [7, 0]], lastSetPoints: true });
  });

  it("set en 4 jeux avec tie-break à 3-3", () => {
    const j = journal();
    j.game("a", 3);
    j.game("b", 3);
    expect(sets(cfg(fourGames), j.events).mode).toBe("tiebreak");
    j.point("b", 7);
    const s = sets(cfg(fourGames), j.events);
    const final = liveFinalScore(s)!;
    expect(final).toEqual({ kind: "sets", sets: [[3, 4]], tiebreaks: [[0, 7]] });
    expect(checkScore(fourGames, final, { knockout: false, allowsDraw: false })).toMatchObject({ ok: true, winner: "b" });
  });

  it("super tie-break seul (match en 10 points)", () => {
    const j = journal();
    j.serve("b");
    j.point("a", 10);
    const s = sets(cfg(superTb), j.events);
    expect(s.winner).toBe("a");
    expect(liveFinalScore(s)).toEqual({ kind: "sets", sets: [[10, 0]], lastSetPoints: true });
  });

  it("ignore les points après la fin du match", () => {
    const j = journal();
    j.game("a", 12);
    j.point("b", 5);
    const s = sets(cfg(padel), j.events);
    expect(s.finished).toBe(true);
    expect(s.sets).toHaveLength(2);
  });
});

describe("volley", () => {
  it("sets de 25 points à 2 d'écart, 5e set en 15, l'équipe qui marque sert", () => {
    const j = journal();
    j.serve("a");
    j.point("b");
    expect(sets(cfg(volley), j.events).server).toBe("b");
    j.point("a", 24);
    j.point("b", 23);
    let s = sets(cfg(volley), j.events);
    expect(s.points).toEqual([24, 24]);
    j.point("a");
    j.point("a");
    s = sets(cfg(volley), j.events);
    expect(s.sets[0].games).toEqual([26, 24]);
    // Le set 2 commence au service de b (a a servi en premier au set 1).
    expect(s.server).toBe("b");
    j.point("b", 25);
    j.point("a", 25);
    j.point("b", 25);
    s = sets(cfg(volley), j.events);
    expect(s.set).toBe(5);
    j.point("a", 15);
    s = sets(cfg(volley), j.events);
    expect(s.winner).toBe("a");
    const final = liveFinalScore(s)!;
    expect(final).toEqual({ kind: "sets", sets: [[26, 24], [0, 25], [25, 0], [0, 25], [15, 0]] });
    expect(checkScore(volley, final, { knockout: true, allowsDraw: false })).toMatchObject({ ok: true, winner: "a" });
  });
});

describe("sports chronométrés", () => {
  it("chrono, pause et reprise, minute des buts, mi-temps", () => {
    const j = journal();
    j.run();
    j.goal("a", 6 * 60_000 + 10_000); // 7e minute
    j.pause(30_000);
    j.run(120_000); // la pause ne compte pas
    let s = timed(cfg(foot("none"), { knockout: false, allowsDraw: true }), j.events);
    expect(s.history.find((h) => h.kind === "goal")).toMatchObject({ minute: { minute: 7, plus: 0 }, score: [1, 0] });
    expect(liveClock(s, j.now() + 60_000).text).toBe("07:40");
    j.end(0, 3 * 60_000);
    s = timed(cfg(foot("none"), { knockout: false, allowsDraw: true }), j.events);
    expect(s.phase).toBe("break");
    expect(s.segments.at(-1)).toMatchObject({ kind: "regular", number: 2 });
    j.run(5 * 60_000);
    j.goal("b", 60_000);
    s = timed(cfg(foot("none"), { knockout: false, allowsDraw: true }), j.events);
    expect(s.history.filter((h) => h.kind === "goal").at(-1)).toMatchObject({ minute: { minute: 12, plus: 0 } });
    j.end(1, 12 * 60_000); // temps additionnel
    s = timed(cfg(foot("none"), { knockout: false, allowsDraw: true }), j.events);
    expect(s.finished).toBe(true);
    expect(s.winner).toBeNull();
    expect(s.needsChoice).toBe(false);
    expect(liveFinalScore(s)).toEqual({ kind: "goals", a: 1, b: 1 });
  });

  it("temps additionnel : 10+2'", () => {
    const j = journal();
    j.run();
    j.goal("a", 11 * 60_000 + 5_000);
    const s = timed(cfg(foot("penalties")), j.events);
    expect(s.history.find((h) => h.kind === "goal")).toMatchObject({ minute: { minute: 10, plus: 2 } });
  });

  it("une fin de période déjà enregistrée par un autre appareil est ignorée", () => {
    const j = journal();
    j.run();
    j.end(0, 60_000);
    j.end(0, 1000);
    const s = timed(cfg(foot("penalties")), j.events);
    expect(s.segments).toHaveLength(2);
    expect(s.phase).toBe("break");
  });

  it("phase finale à égalité : tirs au but, mort subite", () => {
    const j = journal();
    j.run();
    j.end(0, 60_000);
    j.run();
    j.end(1, 60_000);
    let s = timed(cfg(foot("penalties")), j.events);
    expect(s.phase).toBe("shootout");
    for (let i = 0; i < 5; i++) {
      j.kick("a", true);
      j.kick("b", true);
    }
    s = timed(cfg(foot("penalties")), j.events);
    expect(s.finished).toBe(false);
    j.kick("a", false);
    j.kick("b", true);
    s = timed(cfg(foot("penalties")), j.events);
    expect(s.finished).toBe(true);
    expect(s.winner).toBe("b");
    const final = liveFinalScore(s)!;
    expect(final).toEqual({ kind: "goals", a: 0, b: 0, shootout: [5, 6] });
    expect(checkScore(foot("penalties"), final, { knockout: true, allowsDraw: false })).toMatchObject({ ok: true, winner: "b" });
  });

  it("tirs au but décidés avant 5 tirs", () => {
    expect(shootoutDecided([3, 0], [3, 3])).toBe(true);
    expect(shootoutDecided([3, 1], [3, 3])).toBe(false);
    expect(shootoutDecided([3, 0], [3, 2])).toBe(false);
    expect(shootoutDecided([5, 4], [5, 5])).toBe(true);
    expect(shootoutDecided([5, 5], [6, 5])).toBe(false);
  });

  it("prolongation puis tirs au but", () => {
    const f = foot("extra_time_penalties", 10);
    const j = journal();
    j.run();
    j.goal("a");
    j.goal("b");
    j.end(0, 60_000);
    j.run();
    j.end(1, 60_000);
    let s = timed(cfg(f), j.events);
    expect(s.phase).toBe("break");
    expect(s.extraTime).toBe(true);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", minutes: 10 });
    j.run();
    j.end(2, 60_000);
    s = timed(cfg(f), j.events);
    expect(s.phase).toBe("shootout");
    j.kick("a", true);
    j.kick("b", false);
    j.kick("a", true);
    j.kick("b", false);
    j.kick("a", true);
    j.kick("b", false);
    s = timed(cfg(f), j.events);
    expect(s.winner).toBe("a");
    const final = liveFinalScore(s)!;
    expect(final).toEqual({ kind: "goals", a: 1, b: 1, extraTime: true, shootout: [3, 0] });
    expect(checkScore(f, final, { knockout: true, allowsDraw: false })).toMatchObject({ ok: true, winner: "a" });
  });

  it("prolongation qui fait la différence : pas de tirs au but", () => {
    const f = foot("extra_time_penalties", 10);
    const j = journal();
    j.end(0);
    j.end(1);
    j.run();
    j.goal("b", 30_000);
    j.end(2, 60_000);
    const s = timed(cfg(f), j.events);
    expect(s.winner).toBe("b");
    expect(liveFinalScore(s)).toEqual({ kind: "goals", a: 0, b: 1, extraTime: true });
  });

  it("basket : prolongations répétées jusqu'à un vainqueur", () => {
    const basket: ScoreFormat = { type: "timed", periods: 4, minutes: 10, tiebreak: "extra_time", extraTimeMinutes: 5 };
    const j = journal();
    for (let p = 0; p < 4; p++) j.end(p);
    let s = timed(cfg(basket, { knockout: false }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", number: 1, minutes: 5 });
    j.end(4);
    s = timed(cfg(basket, { knockout: false }), j.events);
    expect(s.segments.at(-1)).toMatchObject({ kind: "extra", number: 2 });
    j.goal("a");
    j.end(5);
    s = timed(cfg(basket, { knockout: false }), j.events);
    expect(s.winner).toBe("a");
  });

  it("égalité en phase finale sans départage : équipe qualifiée à désigner", () => {
    const j = journal();
    j.end(0);
    j.end(1);
    const s = timed(cfg(foot("none")), j.events);
    expect(s.finished).toBe(true);
    expect(s.needsChoice).toBe(true);
    expect(effectiveTiebreak(cfg(foot("none")))).toBe("none");
    expect(effectiveTiebreak(cfg(foot("none"), { knockout: false, allowsDraw: false }))).toBe("extra_time");
    expect(effectiveTiebreak(cfg(foot("penalties"), { knockout: false, allowsDraw: true }))).toBe("none");
  });

  it("le chrono ignore une reprise sur un chrono déjà lancé", () => {
    const j = journal();
    j.run();
    j.run(60_000);
    j.pause(60_000);
    const s = timed(cfg(foot("none")), j.events);
    expect(liveClock(s, j.now() + 600_000).text).toBe("02:00");
    expect(liveClock(s, j.now()).running).toBe(false);
  });
});

describe("journal : annulation, opérations, lecture", () => {
  it("annuler = retirer le dernier événement (hors chrono)", () => {
    const j = journal();
    j.run();
    j.goal("a");
    j.pause(1000);
    expect(liveUndoTarget(j.events)?.type).toBe("goal");
    const j2 = journal();
    j2.point("a");
    j2.point("b");
    const target = liveUndoTarget(j2.events)!;
    const { events } = applyLiveOps(j2.events, [{ op: "remove", id: target.id }]);
    expect(labels(sets(cfg(padel), events))).toEqual(["15", "0"]);
  });

  it("opérations idempotentes (renvoi après une coupure réseau)", () => {
    const j = journal();
    j.point("a");
    const ev: LiveEvent = { id: "x1", at: 5, type: "point", side: "b" };
    const once = applyLiveOps(j.events, [{ op: "add", event: ev }]);
    const twice = applyLiveOps(once.events, [{ op: "add", event: ev }], once.removed);
    expect(twice.events).toHaveLength(2);
    const removed = applyLiveOps(twice.events, [{ op: "remove", id: "x1" }], twice.removed);
    // Un ajout rejoué après son annulation reste annulé.
    const replay = applyLiveOps(removed.events, [{ op: "add", event: ev }], removed.removed);
    expect(replay.events).toHaveLength(1);
    expect(applyLiveOps(replay.events, [{ op: "remove", id: "inconnu" }], replay.removed).events).toHaveLength(1);
  });

  it("lecture du journal en base : événements mal formés ignorés", () => {
    expect(
      parseLiveEvents([
        { id: "a", at: 1, type: "point", side: "a" },
        { id: "b", at: 1, type: "point", side: "c" },
        { id: "c", at: 1, type: "nope" },
        "x",
      ]),
    ).toHaveLength(1);
    expect(parseLiveEvents(null)).toEqual([]);
  });

  it("score en cours pour la saisie du score final (abandon)", () => {
    const j = journal();
    j.game("a", 6);
    j.game("b", 2);
    const s = sets(cfg(padel), j.events);
    const current: MatchScore = liveCurrentScore(s);
    expect(current).toEqual({ kind: "sets", sets: [[6, 0], [0, 2]] });
  });

  it("libellés des points", () => {
    expect(gamePointLabels([0, 2], "AV")).toEqual(["0", "30"]);
    expect(gamePointLabels([4, 3], "AD")).toEqual(["AD", "40"]);
  });
});

describe("score final : points des tie-breaks", () => {
  it("normalisation et saisie gardent les points d'un set encore gagné au tie-break", () => {
    const score: MatchScore = { kind: "sets", sets: [[7, 6], [6, 4]], tiebreaks: [[7, 4], null] };
    expect(normalizeScore(padel, score)).toEqual(score);
    // Set corrigé en 6-4 : les points du tie-break ne s'appliquent plus.
    expect(normalizeScore(padel, { kind: "sets", sets: [[6, 4], [6, 4]], tiebreaks: [[7, 4], null] })).toEqual({ kind: "sets", sets: [[6, 4], [6, 4]] });
    expect(formatScore(i18nFr, score, "padel", true)).toBe("6-7 (4-7) · 4-6");
  });
});
