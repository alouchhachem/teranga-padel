import { describe, expect, it } from "vitest";
import type { DrawPhase } from "./draws";
import type { MatchSource } from "./generation";
import {
  DEFAULT_PREDICTION_SETTINGS,
  cleanPicks,
  isPredictionComplete,
  leaderboardPreview,
  parsePredictionSettings,
  pickCount,
  pickOutcome,
  predictedChampion,
  predictionBracket,
  predictionClosesAt,
  predictionEligibleDraws,
  predictionOptions,
  predictionPoints,
  predictionRounds,
  predictionSettingsSchema,
  predictionState,
  rankPredictions,
  scorePrediction,
  setPick,
  shortPersonName,
  type PredictionInputMatch,
} from "./predictions";

const win = (phase: DrawPhase, slot: number): MatchSource => ({ type: "winner", phase, slot });
const rank = (pool: number, r: number): MatchSource => ({ type: "pool_rank", pool, rank: r });

function m(id: string, phase: DrawPhase, slot: number, extra: Partial<PredictionInputMatch> = {}): PredictionInputMatch {
  return {
    id,
    drawId: "d1",
    poolId: null,
    phase,
    bracket: "main",
    slot,
    teamA: null,
    teamB: null,
    sourceA: null,
    sourceB: null,
    status: "scheduled",
    winner: null,
    day: null,
    start: null,
    ...extra,
  };
}

/** Quarts (8 qualifiés de 4 poules), demis, finale, + une consolante et un match de poule ignorés. */
function eight(extra: Record<string, Partial<PredictionInputMatch>> = {}): PredictionInputMatch[] {
  const qf = (slot: number, a: string | null, b: string | null) =>
    m(`q${slot}`, "r8", slot, { teamA: a, teamB: b, sourceA: rank(slot, 1), sourceB: rank(5 - slot, 2), ...extra[`q${slot}`] });
  return [
    m("f", "r2", 1, { sourceA: win("r4", 1), sourceB: win("r4", 2), ...extra.f }),
    m("s2", "r4", 2, { sourceA: win("r8", 3), sourceB: win("r8", 4), ...extra.s2 }),
    m("s1", "r4", 1, { sourceA: win("r8", 1), sourceB: win("r8", 2), ...extra.s1 }),
    qf(4, "G", "H"),
    qf(3, "E", "F"),
    qf(2, "C", "D"),
    qf(1, "A", "B"),
    m("pool", "poules", 1, { poolId: "p1", teamA: "A", teamB: "X" }),
    m("cons", "r2", 1, { bracket: "consolation", teamA: "X", teamB: "Y" }),
    m("other", "r2", 1, { drawId: "d2" }),
  ];
}

const full = { q1: "A", q2: "C", q3: "E", q4: "G", s1: "A", s2: "E", f: "A" };
const now = { day: "2026-11-21", minutes: 9 * 60 };

describe("réglages des pronostics", () => {
  it("désactivés par défaut, valeurs invalides ignorées", () => {
    expect(parsePredictionSettings({})).toEqual(DEFAULT_PREDICTION_SETTINGS);
    expect(parsePredictionSettings(null)).toEqual(DEFAULT_PREDICTION_SETTINGS);
    const id = "8e1f5c3a-4b7d-4f0e-9a21-3c5d7e9f1a2b";
    expect(parsePredictionSettings({ enabled: true, drawIds: [id], prize: "  Un tube de balles  " })).toEqual({ enabled: true, drawIds: [id], prize: "Un tube de balles" });
    expect(parsePredictionSettings({ enabled: "oui", drawIds: ["x"], prize: 3 })).toEqual(DEFAULT_PREDICTION_SETTINGS);
    expect(predictionSettingsSchema.safeParse({ enabled: true, drawIds: [], prize: "x".repeat(161) }).success).toBe(false);
  });

  it("tableaux possibles : équipes publiques seulement", () => {
    expect(predictionEligibleDraws([{ id: "a", teamsPublic: true }, { id: "b", teamsPublic: false }]).map((d) => d.id)).toEqual(["a"]);
  });
});

describe("barème", () => {
  it("barrage, 16e, 8e, quart 1 pt ; demi 2 pts ; finale 4 pts", () => {
    expect((["barrages", "r64", "r32", "r16", "r8", "r4", "r2", "poules"] as DrawPhase[]).map(predictionPoints)).toEqual([1, 1, 1, 1, 1, 2, 4, 0]);
  });
});

describe("structure des choix", () => {
  const bracket = predictionBracket(eight(), "d1");

  it("tableau principal seulement, dans l'ordre des tours, places reliées aux choix", () => {
    expect(bracket.map((p) => p.match.id)).toEqual(["q1", "q2", "q3", "q4", "s1", "s2", "f"]);
    expect(predictionRounds(bracket).map((r) => [r.phase, r.matches.length])).toEqual([
      ["r8", 4],
      ["r4", 2],
      ["r2", 1],
    ]);
    expect(bracket[0].a).toEqual({ kind: "team", teamId: "A" });
    expect(bracket[4].a).toEqual({ kind: "pick", matchId: "q1" });
  });

  it("les tours suivants viennent de ses propres choix", () => {
    expect(predictionOptions(bracket, {}, "s1")).toEqual([null, null]);
    let picks = setPick(bracket, {}, "q1", "B");
    picks = setPick(bracket, picks, "q2", "C");
    expect(predictionOptions(bracket, picks, "s1")).toEqual(["B", "C"]);
    expect(setPick(bracket, picks, "s1", "Z")).toBe(picks);
  });

  it("changer un choix vide les choix qui en dépendaient", () => {
    let picks: Record<string, string> = { ...full };
    picks = setPick(bracket, picks, "q1", "B");
    expect(picks.s1).toBeUndefined();
    expect(picks.f).toBeUndefined();
    expect(picks.s2).toBe("E");
    // Changer un quart dont le vainqueur n'était pas choisi plus loin ne vide rien d'autre.
    const other = setPick(bracket, full, "q2", "D");
    expect(other).toEqual({ ...full, q2: "D" });
  });

  it("validation seulement quand tout le tableau est rempli et cohérent", () => {
    expect(isPredictionComplete(bracket, full)).toBe(true);
    expect(pickCount(bracket, full)).toBe(7);
    const { f: _f, ...missing } = full;
    expect(isPredictionComplete(bracket, missing)).toBe(false);
    expect(isPredictionComplete(bracket, { ...full, s1: "B" })).toBe(false);
    expect(isPredictionComplete(bracket, { ...full, extra: "A" })).toBe(false);
    expect(isPredictionComplete([], {})).toBe(false);
    expect(predictedChampion(bracket, full)).toBe("A");
    expect(cleanPicks(bracket, { ...full, q1: "B" })).toEqual({ q1: "B", q2: "C", q3: "E", q4: "G", s2: "E" });
  });
});

describe("barrages", () => {
  // 6 qualifiés : barrages (3e-6e), les 2 premiers exemptés ; demis contre les vainqueurs des barrages.
  const matches = [
    m("b1", "barrages", 1, { teamA: "C", teamB: "F", sourceA: rank(1, 2), sourceB: rank(2, 3) }),
    m("b2", "barrages", 2, { teamA: "D", teamB: "E", sourceA: rank(2, 2), sourceB: rank(1, 3) }),
    m("s1", "r4", 1, { teamA: "A", sourceA: rank(1, 1), sourceB: win("barrages", 2) }),
    m("s2", "r4", 2, { teamA: "B", sourceA: rank(2, 1), sourceB: win("barrages", 1) }),
    m("f", "r2", 1, { sourceA: win("r4", 1), sourceB: win("r4", 2) }),
  ];
  const bracket = predictionBracket(matches, "d1");

  it("barrages = premier tour ; une demi mêle une équipe réelle et son choix de barrage", () => {
    expect(bracket.map((p) => p.match.id)).toEqual(["b1", "b2", "s1", "s2", "f"]);
    expect(predictionState(bracket, now)).toBe("open");
    const picks = setPick(bracket, setPick(bracket, {}, "b1", "F"), "b2", "D");
    expect(predictionOptions(bracket, picks, "s1")).toEqual(["A", "D"]);
    expect(predictionOptions(bracket, picks, "s2")).toEqual(["B", "F"]);
  });

  it("un barrage gagné rapporte 1 point", () => {
    const played = predictionBracket(
      matches.map((x) => (x.id === "b1" ? { ...x, status: "finished" as const, winner: "F" } : x)),
      "d1",
    );
    expect(scorePrediction(played, { b1: "F", b2: "D", s1: "A", s2: "F", f: "A" }).points).toBe(1);
  });
});

describe("ouverture et clôture", () => {
  it("en attente tant qu'une place du premier tour n'est pas connue", () => {
    expect(predictionState(predictionBracket(eight({ q3: { teamB: null } }), "d1"), now)).toBe("waiting");
    expect(predictionState([], now)).toBe("waiting");
  });

  it("ouvert quand toutes les équipes du premier tour sont connues", () => {
    expect(predictionState(predictionBracket(eight(), "d1"), now)).toBe("open");
  });

  it("clos au démarrage, au score, ou à l'heure prévue du premier match", () => {
    expect(predictionState(predictionBracket(eight({ q2: { status: "in_progress" } }), "d1"), now)).toBe("closed");
    expect(predictionState(predictionBracket(eight({ q2: { status: "finished", winner: "C" } }), "d1"), now)).toBe("closed");
    const planned = eight({ q1: { day: "2026-11-21", start: 9 * 60 + 30 }, q2: { day: "2026-11-21", start: 10 * 60 } });
    const bracket = predictionBracket(planned, "d1");
    expect(predictionState(bracket, now)).toBe("open");
    expect(predictionState(bracket, { day: "2026-11-21", minutes: 9 * 60 + 30 })).toBe("closed");
    expect(predictionState(bracket, { day: "2026-11-22", minutes: 0 })).toBe("closed");
    expect(predictionClosesAt(bracket)).toEqual({ day: "2026-11-21", start: 570, phase: "r8" });
    expect(predictionClosesAt(predictionBracket(eight(), "d1"))).toBeNull();
  });

  it("un match annulé ne compte pas", () => {
    const ms = eight({ q4: { status: "cancelled" } });
    expect(predictionBracket(ms, "d1").map((p) => p.match.id)).not.toContain("q4");
  });
});

describe("points et statut des choix", () => {
  const played = eight({
    q1: { status: "finished", winner: "A" },
    q2: { status: "finished", winner: "D" },
    q3: { status: "finished", winner: "E" },
    q4: { status: "in_progress" },
  });
  const bracket = predictionBracket(played, "d1");

  it("un point seulement si le choix est le vainqueur réel de CE match", () => {
    expect(scorePrediction(bracket, full)).toEqual({ points: 2, won: 2, decided: 3, championOk: false, championAlive: true });
    expect(pickOutcome(bracket, full, "q1")).toEqual({ status: "won", points: 1 });
    expect(pickOutcome(bracket, full, "q2")).toEqual({ status: "lost", points: 0 });
    expect(pickOutcome(bracket, full, "q4")).toEqual({ status: "live", points: 0 });
    expect(pickOutcome(bracket, full, "s1")).toEqual({ status: "upcoming", points: 0 });
  });

  it("équipe déjà éliminée : choix perdu avant le match", () => {
    const picks = { ...full, s1: "C" };
    expect(pickOutcome(bracket, picks, "s1").status).toBe("lost");
  });

  it("finale : 4 points et bon vainqueur", () => {
    const done = predictionBracket(
      eight({
        q1: { status: "finished", winner: "A" },
        q2: { status: "finished", winner: "C" },
        q3: { status: "finished", winner: "E" },
        q4: { status: "finished", winner: "G" },
        s1: { status: "finished", winner: "A", teamA: "A", teamB: "C" },
        s2: { status: "finished", winner: "E", teamA: "E", teamB: "G" },
        f: { status: "finished", winner: "A", teamA: "A", teamB: "E" },
      }),
      "d1",
    );
    expect(scorePrediction(done, full)).toEqual({ points: 4 + 2 * 2 + 4, won: 7, decided: 7, championOk: true, championAlive: null });
    // Bon finaliste choisi d'un autre côté : le point n'est gagné que pour le bon match.
    expect(scorePrediction(done, { ...full, f: "E" }).points).toBe(8);
  });
});

describe("classement", () => {
  it("points, puis bon vainqueur final, puis validé le plus tôt", () => {
    const ranked = rankPredictions([
      { id: "tom", points: 3, championOk: false, submittedAt: "2026-11-20T08:00:00Z" },
      { id: "lea", points: 3, championOk: true, submittedAt: "2026-11-20T10:00:00Z" },
      { id: "karim", points: 3, championOk: false, submittedAt: "2026-11-20T07:00:00Z" },
      { id: "nadia", points: 5, championOk: false, submittedAt: "2026-11-20T11:00:00Z" },
    ]);
    expect(ranked.map((r) => `${r.rank}:${r.id}`)).toEqual(["1:nadia", "2:lea", "3:karim", "4:tom"]);
  });

  it("aperçu : les premiers, plus sa propre ligne", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ rank: i + 1, me: i === 9 }));
    expect(leaderboardPreview(rows, 7).map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 10]);
    expect(leaderboardPreview(rows.slice(0, 5), 7)).toHaveLength(5);
  });

  it("prénom + initiale du nom, jamais l'e-mail", () => {
    expect(shortPersonName("Léa Martin")).toBe("Léa M.");
    expect(shortPersonName("  Jean   de la Fontaine ")).toBe("Jean F.");
    expect(shortPersonName("Tom")).toBe("Tom");
    expect(shortPersonName("élodie émery")).toBe("élodie É.");
    expect(shortPersonName("")).toBe("");
  });
});
