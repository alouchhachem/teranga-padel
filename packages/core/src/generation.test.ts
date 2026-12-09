import { describe, expect, it } from "vitest";
import { i18nFr as fr, trFr } from "./test-i18n";
import { estimateMatches } from "./draws";
import {
  bracketSeedOrder,
  createRng,
  distributeTeams,
  knockoutPlan,
  planDrawMatches,
  poolLetter,
  poolName,
  poolWeight,
  roundRobin,
  sourceLabel,
  type KnockoutMatch,
  type MatchSource,
} from "./generation";

/** n équipes classées TS1…TSn ; les `unweighted` dernières sont sans poids. */
const teams = (n: number, unweighted = 0) =>
  Array.from({ length: n }, (_, i) => ({ id: `T${i + 1}`, ts: i + 1, weight: i < n - unweighted ? (i + 1) * 100 : null }));

const ids = (pools: { ts: number }[][]) => pools.map((p) => p.map((t) => t.ts));

describe("noms des poules", () => {
  it("A, B… Z, AA", () => {
    expect([0, 1, 25, 26, 27].map(poolLetter)).toEqual(["A", "B", "Z", "AA", "AB"]);
    expect(poolName(fr, 3)).toBe("Poule D");
  });
});

describe("serpentin", () => {
  it("16 équipes, 4 poules : A B C D puis D C B A", () => {
    const pools = distributeTeams(teams(16), 4, { method: "serpentin" });
    expect(ids(pools)).toEqual([
      [1, 8, 9, 16],
      [2, 7, 10, 15],
      [3, 6, 11, 14],
      [4, 5, 12, 13],
    ]);
  });

  it("poules équilibrées en poids", () => {
    const pools = distributeTeams(teams(16), 4, { method: "serpentin" });
    const weights = pools.map((p) => poolWeight(p).total);
    expect(new Set(weights).size).toBe(1);
  });

  it("tailles inégales : 18 équipes en 4 poules → 5, 5, 4, 4", () => {
    const pools = distributeTeams(teams(18), 4, { method: "serpentin" });
    expect(pools.map((p) => p.length).sort()).toEqual([4, 4, 5, 5]);
    expect(pools.flat()).toHaveLength(18);
    // TS1 à TS4 dans des poules différentes
    expect(pools.map((p) => p[0].ts)).toEqual([1, 2, 3, 4]);
  });

  it("tailles inégales : 10 équipes en 3 poules, la dernière ligne saute les poules pleines", () => {
    const pools = distributeTeams(teams(10), 3, { method: "serpentin" });
    expect(ids(pools)).toEqual([
      [1, 6, 7],
      [2, 5, 8],
      [3, 4, 9, 10],
    ]);
  });

  it("équipes sans poids placées après les TS", () => {
    const pools = distributeTeams(teams(12, 4), 4, { method: "serpentin" });
    for (const pool of pools) {
      const w = pool.map((t) => t.weight);
      const firstNull = w.indexOf(null);
      if (firstNull >= 0) expect(w.slice(firstNull).every((x) => x === null)).toBe(true);
    }
    expect(poolWeight(pools[0]).complete).toBe(false);
  });
});

describe("aléatoire", () => {
  it("même graine, même tirage ; autre graine, autre tirage", () => {
    const a = distributeTeams(teams(16), 4, { method: "random", seed: 42 });
    const b = distributeTeams(teams(16), 4, { method: "random", seed: 42 });
    const c = distributeTeams(teams(16), 4, { method: "random", seed: 43 });
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).not.toEqual(ids(c));
  });

  it("têtes de série protégées : TS1 à TS4 dans 4 poules différentes, quel que soit le tirage", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const pools = distributeTeams(teams(16), 4, { method: "random", seed, protectSeeds: true });
      const heads = pools.map((p) => p.filter((t) => t.ts <= 4).length);
      expect(heads).toEqual([1, 1, 1, 1]);
      expect(pools.map((p) => p.length)).toEqual([4, 4, 4, 4]);
    }
  });

  it("sans protection : deux têtes de série finissent parfois dans la même poule", () => {
    let together = false;
    for (let seed = 1; seed <= 100 && !together; seed++) {
      const pools = distributeTeams(teams(16), 4, { method: "random", seed, protectSeeds: false });
      together = pools.some((p) => p.filter((t) => t.ts <= 4).length > 1);
    }
    expect(together).toBe(true);
  });

  it("toutes les équipes placées une seule fois, tailles inégales respectées", () => {
    const pools = distributeTeams(teams(14), 4, { method: "random", seed: 7 });
    expect(pools.map((p) => p.length)).toEqual([4, 4, 3, 3]);
    expect(new Set(pools.flat().map((t) => t.id)).size).toBe(14);
  });

  it("protection limitée aux équipes qui ont un poids", () => {
    // 2 équipes seulement ont un poids : elles sont séparées, les autres sont tirées au sort.
    for (let seed = 1; seed <= 50; seed++) {
      const pools = distributeTeams(teams(12, 10), 4, { method: "random", seed });
      expect(pools.filter((p) => p.some((t) => t.weight !== null))).toHaveLength(2);
    }
  });

  it("chaque poule est rangée par TS, sans poids en dernier", () => {
    const pools = distributeTeams(teams(12, 3), 3, { method: "random", seed: 9 });
    for (const pool of pools) expect(pool.map((t) => t.ts)).toEqual([...pool.map((t) => t.ts)].sort((a, b) => a - b));
  });

  it("générateur reproductible entre 0 et 1", () => {
    const r = createRng(5);
    const values = Array.from({ length: 100 }, r);
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(createRng(5)()).toBe(values[0]);
  });
});

describe("round-robin (méthode du cercle)", () => {
  for (let n = 2; n <= 10; n++) {
    it(`${n} équipes : n(n-1)/2 matchs, chaque paire une fois`, () => {
      const list = Array.from({ length: n }, (_, i) => `E${i}`);
      const matches = roundRobin(list);
      expect(matches).toHaveLength((n * (n - 1)) / 2);
      const pairs = new Set(matches.map((m) => [m.a, m.b].sort().join("-")));
      expect(pairs.size).toBe(matches.length);
      expect(matches.every((m) => m.a !== m.b)).toBe(true);
      // Une équipe joue au plus une fois par journée
      const rounds = new Map<number, string[]>();
      for (const m of matches) rounds.set(m.round, [...(rounds.get(m.round) ?? []), m.a, m.b]);
      for (const teamsOfRound of rounds.values()) expect(new Set(teamsOfRound).size).toBe(teamsOfRound.length);
      expect(rounds.size).toBe(n % 2 === 0 ? n - 1 : n);
    });
  }

  for (let n = 5; n <= 10; n++) {
    it(`${n} équipes : personne ne joue deux matchs de suite`, () => {
      const matches = roundRobin(Array.from({ length: n }, (_, i) => i));
      for (let i = 1; i < matches.length; i++) {
        const prev = [matches[i - 1].a, matches[i - 1].b];
        expect(prev.includes(matches[i].a) || prev.includes(matches[i].b)).toBe(false);
      }
    });
  }

  it("équilibre : chaque équipe est « A » à peu près une fois sur deux", () => {
    const matches = roundRobin(Array.from({ length: 6 }, (_, i) => i));
    for (let t = 0; t < 6; t++) {
      const home = matches.filter((m) => m.a === t).length;
      expect(home).toBeGreaterThanOrEqual(2);
      expect(home).toBeLessThanOrEqual(3);
    }
  });
});

describe("phase finale", () => {
  const label = (s: MatchSource) => sourceLabel(fr, s);
  const firstRound = (plan: KnockoutMatch[]) => {
    const phases = plan.filter((m) => m.phase !== "barrages").map((m) => m.phase);
    const first = phases[0];
    return plan.filter((m) => m.phase === first);
  };
  const poolOf = (s: MatchSource) => (s.type === "pool_rank" ? s.pool : null);

  it("ordre classique des têtes de série", () => {
    expect(bracketSeedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(bracketSeedOrder(4)).toEqual([1, 4, 2, 3]);
  });

  it("8 qualifiés (4 poules) : quarts, demies, finale ; le 1er de A ne joue pas le 2e de A", () => {
    const plan = knockoutPlan({ pools: 4, qualified: 8 });
    expect(plan.map((m) => m.phase)).toEqual(["r8", "r8", "r8", "r8", "r4", "r4", "r2"]);
    for (const m of firstRound(plan)) {
      // un 1er contre un 2e, de poules différentes
      expect([m.sourceA, m.sourceB].map((s) => (s.type === "pool_rank" ? s.rank : 0)).sort()).toEqual([1, 2]);
      expect(poolOf(m.sourceA)).not.toBe(poolOf(m.sourceB));
    }
    // Le 1er et le 2e d'une même poule sont dans des moitiés opposées (ne se retrouvent qu'en finale)
    const quarters = firstRound(plan);
    const half = (pool: number) =>
      quarters.findIndex((m) => [m.sourceA, m.sourceB].some((s) => s.type === "pool_rank" && s.pool === pool && s.rank === 2)) < 2;
    const halfOfFirst = (pool: number) =>
      quarters.findIndex((m) => [m.sourceA, m.sourceB].some((s) => s.type === "pool_rank" && s.pool === pool && s.rank === 1)) < 2;
    for (let pool = 1; pool <= 4; pool++) expect(half(pool)).not.toBe(halfOfFirst(pool));
    expect(label(plan[0].sourceA)).toBe("1er poule A");
    expect(plan.find((m) => m.phase === "r4")!.sourceA).toEqual({ type: "winner", phase: "r8", slot: 1 });
    expect(label(plan.find((m) => m.phase === "r2")!.sourceB)).toBe("Vainqueur demi 2");
  });

  it("10 qualifiés (4 poules) : 2 barrages, les mieux classés exemptés", () => {
    const plan = knockoutPlan({ pools: 4, qualified: 10 });
    const barrages = plan.filter((m) => m.phase === "barrages");
    expect(barrages).toHaveLength(2);
    expect(plan).toHaveLength(9); // qualifiés - 1
    // Les barrages opposent les 4 moins bien classés : 2 deuxièmes et les 2 meilleurs 3es.
    const players = barrages.flatMap((m) => [m.sourceA, m.sourceB]);
    expect(players.filter((s) => s.type === "best_rank")).toHaveLength(2);
    expect(barrages.every((m) => m.sourceB.type === "best_rank")).toBe(true);
    // Le vainqueur d'un barrage rejoint les quarts et y affronte un premier de poule.
    const quarters = plan.filter((m) => m.phase === "r8");
    expect(quarters).toHaveLength(4);
    const vsBarrage = quarters.filter((m) => [m.sourceA, m.sourceB].some((s) => s.type === "winner" && s.phase === "barrages"));
    expect(vsBarrage).toHaveLength(2);
    for (const m of vsBarrage) expect(m.sourceA).toMatchObject({ type: "pool_rank", rank: 1 });
    expect(label(vsBarrage[0].sourceB)).toMatch(/^Vainqueur barrage \d$/);
    expect(label(barrages[0].sourceB)).toBe("Meilleur 3e n°2");
  });

  it("12 qualifiés (4 poules) : 4 barrages, puis quarts", () => {
    const plan = knockoutPlan({ pools: 4, qualified: 12 });
    expect(plan.filter((m) => m.phase === "barrages")).toHaveLength(4);
    expect(plan.filter((m) => m.phase === "r8")).toHaveLength(4);
    expect(plan).toHaveLength(11);
    // Barrages entre 2es et 3es de poules différentes
    for (const m of plan.filter((x) => x.phase === "barrages")) expect(poolOf(m.sourceA)).not.toBe(poolOf(m.sourceB));
    // Les 4 premiers sont exemptés et affrontent chacun un vainqueur de barrage
    for (const m of plan.filter((x) => x.phase === "r8")) {
      expect(m.sourceA).toMatchObject({ type: "pool_rank", rank: 1 });
      expect(m.sourceB).toMatchObject({ type: "winner", phase: "barrages" });
    }
  });

  it("16 qualifiés (8 poules) : huitièmes 1er contre 2e d'une autre poule", () => {
    const plan = knockoutPlan({ pools: 8, qualified: 16 });
    expect(plan.filter((m) => m.phase === "r16")).toHaveLength(8);
    expect(plan).toHaveLength(15);
    for (const m of firstRound(plan)) expect(poolOf(m.sourceA)).not.toBe(poolOf(m.sourceB));
  });

  it("16 qualifiés (4 poules, 4 par poule) : pas de rencontre d'une même poule au premier tour", () => {
    const plan = knockoutPlan({ pools: 4, qualified: 16 });
    for (const m of firstRound(plan)) expect(poolOf(m.sourceA)).not.toBe(poolOf(m.sourceB));
  });

  it("chaque place n'apparaît qu'une fois et chaque vainqueur alimente exactement un match", () => {
    for (const [pools, qualified] of [[4, 8], [4, 10], [4, 12], [8, 16], [3, 8], [2, 4], [6, 12], [5, 7]]) {
      const plan = knockoutPlan({ pools, qualified });
      const sources = plan.flatMap((m) => [m.sourceA, m.sourceB]).map((s) => JSON.stringify(s));
      expect(new Set(sources).size).toBe(sources.length);
      expect(plan).toHaveLength(qualified - 1);
      const direct = plan.flatMap((m) => [m.sourceA, m.sourceB]).filter((s) => s.type !== "winner");
      expect(direct).toHaveLength(qualified);
    }
  });

  it("nombre de matchs identique à l'estimation du lot 1", () => {
    for (const [teamsCount, pools, qualified] of [[16, 4, 8], [18, 4, 10], [24, 6, 12], [32, 8, 16], [10, 3, 5]]) {
      const pools2 = distributeTeams(teams(teamsCount), pools, { method: "serpentin" });
      const plan = planDrawMatches(pools2.map((p) => p.map((t) => t.id)), qualified);
      expect(plan).toHaveLength(estimateMatches({ teams: teamsCount, pools, qualified }).total);
    }
  });
});

describe("plan complet", () => {
  it("numérotation : journées de poule en alternant les poules, puis phase finale", () => {
    const pools = distributeTeams(teams(8), 2, { method: "serpentin" }).map((p) => p.map((t) => t.id));
    const plan = planDrawMatches(pools, 4);
    expect(plan.map((m) => m.number)).toEqual(plan.map((_, i) => i + 1));
    const poolMatches = plan.filter((m) => m.phase === "poules");
    expect(poolMatches).toHaveLength(12);
    expect(poolMatches.slice(0, 4).map((m) => m.pool)).toEqual([0, 0, 1, 1]);
    expect(poolMatches.every((m) => m.teamA && m.teamB && pools[m.pool!].includes(m.teamA) && pools[m.pool!].includes(m.teamB))).toBe(true);
    const ko = plan.filter((m) => m.phase !== "poules");
    expect(ko.map((m) => m.phase)).toEqual(["r4", "r4", "r2"]);
    expect(ko.every((m) => m.teamA === null && m.sourceA !== null)).toBe(true);
    // Deux matchs de suite n'ont jamais d'équipe commune quand il y a au moins 2 poules
    for (let i = 1; i < poolMatches.length; i++) {
      const prev = [poolMatches[i - 1].teamA, poolMatches[i - 1].teamB];
      expect(prev.includes(poolMatches[i].teamA) || prev.includes(poolMatches[i].teamB)).toBe(false);
    }
  });
});
