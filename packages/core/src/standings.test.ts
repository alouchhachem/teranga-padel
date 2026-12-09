import { describe, expect, it } from "vitest";
import { consolationPhases, consolationPlan, planDrawMatches, sourceLabel, knockoutMatchLabel } from "./generation";
import { drawChampion, consolationChampion, poolStandings, resolveBracket, type ResultMatch } from "./standings";
import { i18nFr, testI18n } from "./test-i18n";
import { standingRulesOf } from "./standing-rules";

const rule = standingRulesOf("football", { win: 3, draw: 1, loss: 0 }, null);

/** Matchs d'un tableau prêts à recevoir des résultats. */
function drawMatches(pools: string[][], qualified: number, consolation: "none" | "first_round_losers" | "non_qualified" = "none"): ResultMatch[] {
  return planDrawMatches(pools, qualified, consolation).map((m) => ({
    id: `${m.bracket === "main" ? "m" : "c"}${m.number}`,
    poolId: m.pool === null ? null : `p${m.pool + 1}`,
    phase: m.phase,
    bracket: m.bracket,
    slot: m.slot,
    teamA: m.teamA,
    teamB: m.teamB,
    sourceA: m.sourceA,
    sourceB: m.sourceB,
    status: "scheduled",
    finish: null,
    winner: null,
    score: null,
  }));
}

/** Joue un match : buts a-b (le vainqueur est déduit). */
function play(list: ResultMatch[], id: string, a: number, b: number): ResultMatch[] {
  return list.map((m) =>
    m.id === id ? { ...m, status: "finished", finish: "played", score: { kind: "goals", a, b }, winner: a > b ? m.teamA : b > a ? m.teamB : null } : m,
  );
}

/** Joue le match entre deux équipes connues. */
function playTeams(list: ResultMatch[], x: string, y: string, gx: number, gy: number): ResultMatch[] {
  const m = list.find((k) => (k.teamA === x && k.teamB === y) || (k.teamA === y && k.teamB === x));
  if (!m) throw new Error(`${x}-${y}`);
  return m.teamA === x ? play(list, m.id, gx, gy) : play(list, m.id, gy, gx);
}

/** Applique le remplissage (comme la base) puis renvoie la liste à jour. */
function fill(list: ResultMatch[], pools: string[][], qualified: number, seeds = new Map<string, number>()): ResultMatch[] {
  const res = resolveBracket({
    draw: { poolCount: pools.length, qualifiedCount: qualified, points: rule },
    pools: pools.map((teamIds, i) => ({ id: `p${i + 1}`, position: i + 1, teamIds })),
    matches: list,
    seeds,
  });
  return list.map((m) => (res.has(m.id) ? { ...m, ...res.get(m.id)! } : m));
}

describe("classement de poule", () => {
  it("points, confrontation directe, différence de buts, buts marqués, tête de série", () => {
    const teams = ["a", "b", "c", "d"];
    let list = drawMatches([teams], 2);
    list = playTeams(list, "a", "b", 1, 0);
    list = playTeams(list, "a", "c", 0, 3);
    list = playTeams(list, "a", "d", 2, 2);
    list = playTeams(list, "b", "c", 2, 0);
    list = playTeams(list, "b", "d", 1, 1);
    list = playTeams(list, "c", "d", 0, 0);
    // a, b, c : 4 points ; confrontation directe à 3 : 3 points chacun → différence de buts (b +1, c +1, a -2),
    // puis buts marqués (3 chacun), puis tête de série (c est TS1).
    const rows = poolStandings(teams, list.filter((m) => m.poolId), rule, new Map());
    expect(rows.map((r) => [r.teamId, r.points, r.headToHead])).toEqual([
      ["b", 4, 3],
      ["c", 4, 3],
      ["a", 4, 3],
      ["d", 3, 0],
    ]);
    expect(rows[0]).toMatchObject({ played: 3, wins: 1, draws: 1, losses: 1, mainFor: 3, mainAgainst: 2 });
    const seeded = poolStandings(teams, list, rule, new Map([["c", 1], ["b", 2]]));
    expect(seeded.map((r) => r.teamId)).toEqual(["c", "b", "a", "d"]);
  });

  it("trois équipes à égalité : mini-championnat, puis différence de buts", () => {
    const teams = ["a", "b", "c"];
    let list = drawMatches([teams], 2);
    list = playTeams(list, "a", "b", 0, 1);
    list = playTeams(list, "a", "c", 5, 0);
    list = playTeams(list, "b", "c", 0, 1);
    const rows = poolStandings(teams, list, rule, new Map());
    expect(rows.find((r) => r.teamId === "a")!.points).toBe(3);
    // Tous à 3 points : mini-championnat à égalité (3 chacun) → différence : a +4, b 0, c -4.
    expect(rows.map((r) => r.teamId)).toEqual(["a", "b", "c"]);
  });

  it("sets : différence de sets puis de jeux ; forfait = 0 point", () => {
    const teams = ["a", "b", "c"];
    const list = drawMatches([teams], 2).map((m) => {
      const pair = [m.teamA, m.teamB].sort().join("");
      const s = (sets: [number, number][], winner: string | null, finish: "played" | "walkover" = "played"): ResultMatch => ({
        ...m,
        status: "finished",
        finish,
        winner,
        score: finish === "walkover" ? null : { kind: "sets", sets: m.teamA === pair[0] ? sets : sets.map(([x, y]) => [y, x] as [number, number]) },
      });
      if (pair === "ab") return s([[6, 0], [6, 0]], "a");
      if (pair === "ac") return s([[4, 6], [4, 6]], "c");
      return s([], "b", "walkover");
    });
    const rows = poolStandings(teams, list, standingRulesOf("padel", { win: 3, draw: 0, loss: 1 }, null), new Map([["c", 1]]));
    // c forfait contre b : 0 point (au lieu du point de défaite) ; a et b à 4 : a a battu b.
    expect(rows.map((r) => [r.teamId, r.points])).toEqual([
      ["a", 4],
      ["b", 4],
      ["c", 3],
    ]);
    expect(rows[0]).toMatchObject({ mainFor: 2, mainAgainst: 2, secondFor: 20, secondAgainst: 12 });
  });
});

describe("remplissage automatique de la phase finale", () => {
  const pools = [
    ["a1", "a2", "a3"],
    ["b1", "b2", "b3"],
    ["c1", "c2", "c3"],
  ];

  it("1ers dès la fin de leur poule, meilleurs 2es à la fin de toutes les poules, barrages, vainqueur", () => {
    // 3 poules, 6 qualifiés : 3 premiers + 3 deuxièmes → 2 exemptés et 2 barrages, puis demies et finale.
    let list = drawMatches(pools, 6);
    const ko = list.filter((m) => !m.poolId);
    expect(ko.map((m) => m.phase)).toEqual(["barrages", "barrages", "r4", "r4", "r2"]);
    list = playTeams(list, "a1", "a2", 2, 0);
    list = playTeams(list, "a1", "a3", 2, 0);
    list = playTeams(list, "a2", "a3", 1, 0);
    list = fill(list, pools, 6);
    const placed = list.filter((m) => !m.poolId).flatMap((m) => [m.teamA, m.teamB]).filter(Boolean);
    expect(placed.sort()).toEqual(["a1", "a2"]);
    for (const [p, w, s, l] of [["b", "b2", "b1", "b3"], ["c", "c1", "c2", "c3"]]) {
      void p;
      list = playTeams(list, w, s, 3, 0);
      list = playTeams(list, w, l, 3, 0);
      list = playTeams(list, s, l, 1, 0);
    }
    list = fill(list, pools, 6);
    const knockout = list.filter((m) => !m.poolId);
    expect(knockout.filter((m) => m.phase === "barrages").every((m) => m.teamA && m.teamB)).toBe(true);
    expect(knockout.filter((m) => m.phase === "r4").every((m) => !!m.teamA !== !!m.teamB)).toBe(true);
    // Les barrages se jouent, les vainqueurs montent en demies.
    for (const m of knockout.filter((x) => x.phase === "barrages")) list = play(list, m.id, 1, 0);
    list = fill(list, pools, 6);
    for (const m of list.filter((x) => x.phase === "r4")) list = play(list, m.id, 2, 1);
    list = fill(list, pools, 6);
    const final = list.find((m) => m.phase === "r2")!;
    expect(final.teamA && final.teamB).toBeTruthy();
    expect(drawChampion(list)).toBeNull();
    list = play(list, final.id, 0, 1);
    expect(drawChampion(list)).toBe(final.teamB);
  });

  it("meilleur 2e choisi entre poules (moyenne par match)", () => {
    let list = drawMatches(pools, 4);
    const best = list.find((m) => m.sourceB?.type === "best_rank" || m.sourceA?.type === "best_rank")!;
    expect(sourceLabel(i18nFr, (best.sourceA?.type === "best_rank" ? best.sourceA : best.sourceB)!)).toBe("Meilleur 2e n°1");
    list = playTeams(list, "a1", "a2", 1, 0);
    list = playTeams(list, "a1", "a3", 1, 0);
    list = playTeams(list, "a2", "a3", 1, 0);
    list = playTeams(list, "b1", "b2", 1, 0);
    list = playTeams(list, "b1", "b3", 1, 0);
    list = playTeams(list, "b2", "b3", 5, 0);
    list = playTeams(list, "c1", "c2", 1, 0);
    list = playTeams(list, "c1", "c3", 1, 0);
    list = fill(list, pools, 4);
    expect(list.filter((m) => !m.poolId).flatMap((m) => [m.teamA, m.teamB]).filter(Boolean)).not.toContain("b2");
    list = playTeams(list, "c2", "c3", 2, 0);
    list = fill(list, pools, 4);
    expect(list.filter((m) => !m.poolId).flatMap((m) => [m.teamA, m.teamB])).toContain("b2");
  });
});

describe("tableau de consolante", () => {
  it("perdants du 1er tour : structure et remplissage", () => {
    const shape = { teams: 16, qualified: 8 };
    expect(consolationPlan(shape, "none")).toEqual([]);
    expect(consolationPhases(shape, "first_round_losers")).toEqual(["r4", "r2"]);
    expect(consolationPlan({ teams: 8, qualified: 2 }, "first_round_losers")).toEqual([]);
    const pools = [["a1", "a2", "a3"], ["b1", "b2", "b3"]];
    let list = drawMatches(pools, 4, "first_round_losers");
    const cons = list.filter((m) => m.bracket === "consolation");
    expect(cons).toHaveLength(1);
    expect(sourceLabel(i18nFr, cons[0].sourceA!)).toBe("Perdant demi 1");
    expect(knockoutMatchLabel(i18nFr, "r2", 1, "consolation")).toBe("Consolante · Finale");
    for (const p of pools) {
      list = playTeams(list, p[0], p[1], 1, 0);
      list = playTeams(list, p[0], p[2], 1, 0);
      list = playTeams(list, p[1], p[2], 1, 0);
    }
    list = fill(list, pools, 4);
    for (const m of list.filter((x) => x.bracket === "main" && x.phase === "r4")) list = play(list, m.id, 2, 0);
    list = fill(list, pools, 4);
    const c = list.find((m) => m.bracket === "consolation")!;
    expect(c.teamA && c.teamB).toBeTruthy();
    // Le perdant de la demie 1 (place B) et celui de la demie 2.
    list = play(list, c.id, 3, 1);
    expect(consolationChampion(list)).toBe(c.teamA);
    expect(drawChampion(list)).toBeNull();
  });

  it("non-qualifiés : places classées entre poules, avec barrages si besoin", () => {
    // 3 poules de 3, 3 qualifiés (les 1ers) : 6 non-qualifiés → 2 barrages puis demies et finale.
    expect(consolationPhases({ teams: 9, qualified: 3 }, "non_qualified")).toEqual(["barrages", "r4", "r2"]);
    const pools = [["a1", "a2", "a3"], ["b1", "b2", "b3"], ["c1", "c2", "c3"]];
    let list = drawMatches(pools, 3, "non_qualified");
    for (const p of pools) {
      list = playTeams(list, p[0], p[1], 1, 0);
      list = playTeams(list, p[0], p[2], 1, 0);
      list = playTeams(list, p[1], p[2], 1, 0);
    }
    list = fill(list, pools, 3);
    const cons = list.filter((m) => m.bracket === "consolation");
    const entrants = cons.flatMap((m) => [m.teamA, m.teamB]).filter(Boolean);
    expect(entrants).toHaveLength(6);
    expect(entrants.every((t) => !["a1", "b1", "c1"].includes(t!))).toBe(true);
    expect(sourceLabel(testI18n("en"), { type: "rest", index: 2 })).toBeTruthy();
  });
});
