/**
 * Génération d'un tableau : répartition des équipes dans les poules (serpentin ou tirage),
 * rencontres de chaque poule (round-robin, méthode du cercle) et structure complète de la
 * phase finale avec ses « places » (1er poule A, Meilleur 2e n°1, Vainqueur quart 2…).
 *
 * Logique pure, partagée par le web et le mobile : l'aperçu affiché est exactement ce qui est
 * enregistré (la fonction SQL `save_draw_generation` vérifie la cohérence puis insère).
 */
import { DRAW_PHASES, poolSizes, qualificationRule, type DrawPhase } from "./draws";
import type { CoreI18n } from "./i18n";

/* ---------- Poules ---------- */

export type PoolMethod = "serpentin" | "random";
export const POOL_METHODS = ["serpentin", "random"] as const;

/** « Serpentin » et son explication. */
export function poolMethodLabel(i18n: CoreI18n, method: PoolMethod): { name: string; hint: string } {
  return { name: i18n.t(`core.poolMethods.${method}.name`), hint: i18n.t(`core.poolMethods.${method}.hint`) };
}

/** Lettre d'une poule : 0 → A, 25 → Z, 26 → AA… */
export function poolLetter(index: number): string {
  let n = index;
  let letters = "";
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letters;
}

/** Nom d'une poule : 0 → « Poule A ». */
export function poolName(i18n: CoreI18n, index: number): string {
  return i18n.t("core.pool.name", { letter: poolLetter(index) });
}

/**
 * Nom affiché d'une poule enregistrée, d'après sa position (1 → « Poule A ») : la base garde le nom
 * français écrit par `save_draw_generation`, l'interface le traduit à l'affichage.
 */
export function poolLabel(i18n: CoreI18n, position: number): string {
  return poolName(i18n, position - 1);
}

/** Générateur pseudo-aléatoire reproductible (mulberry32) : même graine, même tirage. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Nouvelle graine de tirage (« Relancer le tirage »). */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export type PoolOptions = {
  method: PoolMethod;
  /** Aléatoire : TS1…TSn (n = nombre de poules) dans des poules différentes. Vrai par défaut. */
  protectSeeds?: boolean;
  /** Graine du tirage (aléatoire) : injectable pour les tests et pour « Relancer le tirage ». */
  seed?: number;
};

/**
 * Répartit les équipes (déjà classées : `ts` = 1 pour la plus forte, sans poids en fin) dans
 * `poolCount` poules. Tailles : celles de `poolSizes` (les premières poules ont une équipe de plus
 * quand le compte ne tombe pas juste), sauf en serpentin où l'aller-retour décide quelles poules
 * reçoivent les équipes en plus.
 *
 * - serpentin : TS1 → A, TS2 → B… puis retour D, C, B, A, en sautant les poules pleines ;
 * - aléatoire : tirage au sort ; avec protection, les n meilleures têtes de série (avec poids)
 *   vont chacune dans une poule différente, le reste est tiré au sort.
 * Dans chaque poule, les équipes sont rangées par TS (les équipes sans poids après les TS).
 */
export function distributeTeams<T extends { ts: number; weight: number | null }>(
  teams: readonly T[],
  poolCount: number,
  options: PoolOptions,
): T[][] {
  const count = Math.max(1, Math.min(poolCount, teams.length || 1));
  const sorted = [...teams].sort((a, b) => a.ts - b.ts);
  const pools: T[][] = Array.from({ length: count }, () => []);
  const { sizes } = poolSizes(sorted.length, count);

  if (options.method === "serpentin") {
    // Aller-retour A B C D, D C B A… en sautant les poules pleines.
    let row = 0;
    let col = 0;
    for (const team of sorted) {
      for (;;) {
        const index = row % 2 === 0 ? col : count - 1 - col;
        col++;
        if (col === count) {
          col = 0;
          row++;
        }
        if (hasRoom(pools, sizes, index, sorted.length)) {
          pools[index].push(team);
          break;
        }
      }
    }
    return pools;
  }

  const rng = createRng(options.seed ?? 1);
  let rest = sorted;
  if (options.protectSeeds !== false) {
    const heads = sorted.filter((t) => t.weight !== null).slice(0, count);
    shuffle(heads, rng).forEach((team, i) => pools[i].push(team));
    rest = sorted.filter((t) => !heads.includes(t));
  }
  for (const team of shuffle(rest, rng)) {
    let target = 0;
    for (let i = 1; i < count; i++) {
      if (sizes[i] - pools[i].length > sizes[target] - pools[target].length) target = i;
    }
    pools[target].push(team);
  }
  return pools.map((pool) => pool.sort((a, b) => a.ts - b.ts));
}

/**
 * Serpentin : une poule peut encore recevoir une équipe tant que la somme des places restantes
 * le permet. Les poules ont toutes la taille de base, et autant de poules que d'équipes en plus
 * reçoivent une équipe supplémentaire (premières servies par l'aller-retour).
 */
function hasRoom<T>(pools: T[][], sizes: number[], index: number, total: number): boolean {
  const base = Math.min(...sizes);
  const extra = total - base * sizes.length;
  const current = pools[index].length;
  if (current < base) return true;
  if (current > base) return false;
  const used = pools.filter((p) => p.length > base).length;
  return used < extra;
}

/** Poids total d'une poule (somme des poids connus) ; `complete` faux si une équipe n'a pas de poids. */
export function poolWeight(teams: readonly { weight: number | null }[]): { total: number; complete: boolean } {
  let total = 0;
  let complete = true;
  for (const t of teams) {
    if (t.weight === null) complete = false;
    else total += t.weight;
  }
  return { total, complete };
}

/* ---------- Rencontres des poules ---------- */

export type PoolPairing<T> = { round: number; a: T; b: T };

/**
 * Toutes les rencontres d'une poule (chaque équipe rencontre chaque autre une fois), par la méthode
 * du cercle : n(n-1)/2 matchs en n-1 journées (n pair) ou n journées (n impair, une équipe exempte).
 * Dans l'ordre de jeu, le premier match d'une journée évite les équipes du match précédent quand
 * c'est possible : une équipe ne joue pas deux fois de suite (à partir de 5 équipes).
 */
export function roundRobin<T>(teams: readonly T[]): PoolPairing<T>[] {
  if (teams.length < 2) return [];
  const list: (T | null)[] = [...teams];
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  const rounds: PoolPairing<T>[][] = [];
  let order = list;
  for (let r = 0; r < n - 1; r++) {
    const matches: PoolPairing<T>[] = [];
    for (let i = 0; i < n / 2; i++) {
      const x = order[i];
      const y = order[n - 1 - i];
      if (x === null || y === null) continue;
      // L'équipe fixe alterne « A » / « B » d'une journée à l'autre.
      const swap = i === 0 ? r % 2 === 1 : i % 2 === 1;
      matches.push(swap ? { round: r + 1, a: y, b: x } : { round: r + 1, a: x, b: y });
    }
    rounds.push(matches);
    order = [order[0], order[n - 1], ...order.slice(1, n - 1)];
  }

  // Ordre de jeu : dans chaque journée, on commence par un match sans équipe du match précédent,
  // et on finit par un match qui laisse un premier match libre à la journée suivante.
  const result: PoolPairing<T>[] = [];
  for (let r = 0; r < rounds.length; r++) {
    const prev = result[result.length - 1];
    const next = rounds[r + 1] ?? [];
    const remaining = [...rounds[r]];
    const firstIndex = prev ? Math.max(0, remaining.findIndex((m) => !shares(m, prev))) : 0;
    const [first] = remaining.splice(firstIndex, 1);
    const ordered = [first];
    if (remaining.length) {
      const lastIndex = remaining.findIndex((m) => next.some((n2) => !shares(m, n2)));
      const [last] = remaining.splice(lastIndex < 0 ? remaining.length - 1 : lastIndex, 1);
      ordered.push(...remaining, last);
    }
    result.push(...ordered);
  }
  return result;
}

function shares<T>(m: PoolPairing<T>, other: PoolPairing<T>): boolean {
  return m.a === other.a || m.a === other.b || m.b === other.a || m.b === other.b;
}

/* ---------- Phase finale ---------- */

/**
 * Origine d'une place de la phase finale :
 * - `pool_rank` : le Ne d'une poule (poule numérotée à partir de 1) ;
 * - `best_rank` : le n-ième meilleur des Nes de poule (« Meilleur 2e n°1 ») ;
 * - `winner` : le vainqueur d'un match (phase + numéro dans la phase) du même tableau (principal ou consolante) ;
 * - `loser` : le perdant d'un match du tableau principal (consolante « perdants du 1er tour ») ;
 * - `rest` : la n-ième meilleure équipe non qualifiée des poules (consolante « non-qualifiés »).
 * Même forme que les colonnes jsonb `source_a` / `source_b` de la table `matches`.
 */
export type MatchSource =
  | { type: "pool_rank"; pool: number; rank: number }
  | { type: "best_rank"; rank: number; index: number }
  | { type: "winner"; phase: DrawPhase; slot: number }
  | { type: "loser"; phase: DrawPhase; slot: number }
  | { type: "rest"; index: number };

/** Libellé d'une place : « 1er poule A », « Meilleur 2e n°1 », « Vainqueur barrage 1 ». */
export function sourceLabel(i18n: CoreI18n, source: MatchSource): string {
  switch (source.type) {
    case "pool_rank":
      return i18n.t("core.source.poolRank", { rank: source.rank, pool: poolLetter(source.pool - 1) });
    case "best_rank":
      return i18n.t("core.source.bestRank", { rank: source.rank, index: source.index });
    case "winner":
      return i18n.t("core.source.winner", { phase: source.phase, slot: source.slot });
    case "loser":
      return i18n.t("core.source.loser", { phase: source.phase, slot: source.slot });
    case "rest":
      return i18n.t("core.source.rest", { index: source.index });
  }
}

/** Vérifie la forme d'une source lue en base (jsonb). */
export function parseMatchSource(value: unknown): MatchSource | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const int = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 1;
  if (v.type === "pool_rank" && int(v.pool) && int(v.rank)) return { type: "pool_rank", pool: v.pool as number, rank: v.rank as number };
  if (v.type === "best_rank" && int(v.rank) && int(v.index)) return { type: "best_rank", rank: v.rank as number, index: v.index as number };
  if ((v.type === "winner" || v.type === "loser") && int(v.slot) && (DRAW_PHASES as readonly string[]).includes(v.phase as string)) {
    return { type: v.type, phase: v.phase as DrawPhase, slot: v.slot as number };
  }
  if (v.type === "rest" && int(v.index)) return { type: "rest", index: v.index as number };
  return null;
}

/** Ordre classique des têtes de série dans un tableau de `size` : 8 → [1, 8, 4, 5, 2, 7, 3, 6]. */
export function bracketSeedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export type KnockoutMatch = { phase: DrawPhase; slot: number; sourceA: MatchSource; sourceB: MatchSource };

/** Taille du premier tour à élimination (puissance de 2, 64 au plus : 32es de finale). */
export function knockoutBracketSize(qualified: number): number {
  let size = 1;
  while (size * 2 <= qualified && size < 64) size *= 2;
  return size;
}

type Entrant = { source: MatchSource; tier: string; pools: number[] };

/* ---------- Consolante ---------- */

/**
 * Tableau de consolante (option du tableau, désactivée par défaut) :
 * - `first_round_losers` : les perdants du premier tour complet du tableau principal (les quarts pour
 *   8 qualifiés) ; les perdants des barrages n'en font pas partie ;
 * - `non_qualified` : les équipes non qualifiées des poules, classées entre poules comme les meilleurs 2es.
 */
export type ConsolationMode = "none" | "first_round_losers" | "non_qualified";
export const CONSOLATION_MODES = ["none", "first_round_losers", "non_qualified"] as const;

/**
 * Matchs de la consolante (élimination directe, places à remplir) pour `teams` équipes en poules et
 * `qualified` qualifiés. Vide si la consolante compterait moins de 2 équipes.
 */
export function consolationPlan(shape: { teams: number; qualified: number }, mode: ConsolationMode): KnockoutMatch[] {
  if (mode === "first_round_losers") {
    const size = knockoutBracketSize(shape.qualified);
    const first = `r${size}` as DrawPhase;
    const losers = size / 2;
    if (losers < 2) return [];
    // Les perdants des matchs 1 et 2 se rencontrent, puis ceux des matchs 3 et 4…
    const matches: KnockoutMatch[] = [];
    let phase = `r${losers}` as DrawPhase;
    for (let k = 1; k <= losers / 2; k++) {
      matches.push({
        phase,
        slot: k,
        sourceA: { type: "loser", phase: first, slot: 2 * k - 1 },
        sourceB: { type: "loser", phase: first, slot: 2 * k },
      });
    }
    for (let n = losers / 2; n >= 2; n /= 2) {
      const next = `r${n}` as DrawPhase;
      for (let k = 1; k <= n / 2; k++) {
        matches.push({ phase: next, slot: k, sourceA: { type: "winner", phase, slot: 2 * k - 1 }, sourceB: { type: "winner", phase, slot: 2 * k } });
      }
      phase = next;
    }
    return matches;
  }
  if (mode === "non_qualified") {
    const count = Math.max(0, shape.teams - shape.qualified);
    if (count < 2) return [];
    const entrants: Entrant[] = Array.from({ length: count }, (_, i) => ({ source: { type: "rest", index: i + 1 }, tier: "rest", pools: [] }));
    return buildBracket(entrants).matches;
  }
  return [];
}

/** Phases de la consolante, dans l'ordre de jeu. */
export function consolationPhases(shape: { teams: number; qualified: number }, mode: ConsolationMode): DrawPhase[] {
  const phases = new Set(consolationPlan(shape, mode).map((m) => m.phase));
  return DRAW_PHASES.filter((p) => phases.has(p));
}

/** « Perdants du 1er tour de la phase finale », « Équipes non qualifiées des poules ». */
export function consolationModeLabel(i18n: CoreI18n, mode: ConsolationMode): string {
  return i18n.t("core.consolation.mode", { mode });
}

/**
 * Structure complète de la phase finale pour `pools` poules et `qualified` qualifiés (règle de
 * `qualificationRule`) :
 * - qualifiés classés du meilleur au moins bon : tous les 1ers (A, B…), puis les 2es…, puis les
 *   meilleurs suivants (« Meilleur 3e n°1 ») ;
 * - si leur nombre n'est pas une puissance de 2, des barrages : les mieux classés sont exemptés,
 *   les autres jouent un barrage (le mieux classé d'entre eux contre le moins bon…) et le vainqueur
 *   prend la place de tête de série correspondante ;
 * - premier tour selon l'ordre classique (1 contre 8, 4 contre 5…) : les meilleurs affrontent les
 *   moins bons et les deux meilleurs ne peuvent se retrouver qu'en finale ;
 * - à l'intérieur d'un même rang (tous les 2es…), les places sont échangées pour que deux équipes
 *   d'une même poule se rencontrent le plus tard possible : jamais au premier tour quand c'est
 *   possible (le 1er de A ne joue pas le 2e de A), et de préférence dans des moitiés opposées.
 */
export function knockoutPlan(shape: { pools: number; qualified: number }): KnockoutMatch[] {
  const pools = Math.max(1, shape.pools);
  const qualified = shape.qualified;
  if (qualified < 2) return [];
  const rule = qualificationRule({ teams: qualified, pools, qualified });
  const entrants: Entrant[] = [];
  for (let rank = 1; rank <= rule.perPool; rank++) {
    for (let pool = 1; pool <= pools; pool++) {
      entrants.push({ source: { type: "pool_rank", pool, rank }, tier: `r${rank}`, pools: [pool] });
    }
  }
  for (let index = 1; index <= rule.best; index++) {
    entrants.push({ source: { type: "best_rank", rank: rule.bestRank, index }, tier: "best", pools: [] });
  }

  const best = optimizeEntrants(entrants);
  return buildBracket(best).matches;
}

function buildBracket(entrants: Entrant[]): { matches: KnockoutMatch[]; cost: number } {
  const q = entrants.length;
  const size = knockoutBracketSize(q);
  const byes = 2 * size - q;
  const playoffs = q - size;
  const matches: KnockoutMatch[] = [];
  let cost = 0;
  const levels = Math.log2(size);

  // Barrages : entrant (byes + j - 1) contre entrant (q - j).
  const seeds: { source: MatchSource; pools: number[]; weight: number }[] = [];
  for (let s = 0; s < byes; s++) seeds.push({ source: entrants[s].source, pools: entrants[s].pools, weight: 1 });
  for (let j = 1; j <= playoffs; j++) {
    const a = entrants[byes + j - 1];
    const b = entrants[q - j];
    matches.push({ phase: "barrages", slot: j, sourceA: a.source, sourceB: b.source });
    if (a.pools.some((p) => b.pools.includes(p))) cost += 4 ** (levels + 1);
    seeds.push({ source: { type: "winner", phase: "barrages", slot: j }, pools: [...a.pools, ...b.pools], weight: 0.5 });
  }

  // Premier tour du tableau : positions selon l'ordre classique des têtes de série.
  const order = bracketSeedOrder(size);
  const placed = order.map((seed) => seeds[seed - 1]);
  for (let p = 0; p < size; p++) {
    for (let r = p + 1; r < size; r++) {
      const shared = placed[p].pools.filter((x) => placed[r].pools.includes(x)).length;
      if (!shared) continue;
      const level = Math.floor(Math.log2(p ^ r)); // 0 : premier tour, levels - 1 : finale
      cost += 4 ** (levels - 1 - level) * Math.min(placed[p].weight, placed[r].weight);
    }
  }

  let phase = `r${size}` as DrawPhase;
  for (let k = 1; k <= size / 2; k++) {
    matches.push({ phase, slot: k, sourceA: placed[2 * k - 2].source, sourceB: placed[2 * k - 1].source });
  }
  for (let n = size / 2; n >= 2; n /= 2) {
    const next = `r${n}` as DrawPhase;
    for (let k = 1; k <= n / 2; k++) {
      matches.push({
        phase: next,
        slot: k,
        sourceA: { type: "winner", phase, slot: 2 * k - 1 },
        sourceB: { type: "winner", phase, slot: 2 * k },
      });
    }
    phase = next;
  }
  return { matches, cost };
}

/** Échanges à l'intérieur d'un même rang tant qu'ils retardent les rencontres d'une même poule. */
function optimizeEntrants(entrants: Entrant[]): Entrant[] {
  let current = [...entrants];
  let cost = buildBracket(current).cost;
  let improved = cost > 0;
  let guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = 0; i < current.length; i++) {
      for (let j = i + 1; j < current.length; j++) {
        // Les 1ers gardent leur ordre (1er poule A en tête) ; les meilleurs suivants n'ont pas de poule connue.
        if (current[i].tier !== current[j].tier || current[i].tier === "best" || current[i].tier === "r1") continue;
        const next = [...current];
        [next[i], next[j]] = [next[j], next[i]];
        const c = buildBracket(next).cost;
        if (c < cost) {
          current = next;
          cost = c;
          improved = true;
        }
      }
    }
  }
  return current;
}

/* ---------- Plan complet d'un tableau ---------- */

export type PlannedMatch = {
  /** Numéro du match dans le tableau (ordre de jeu conseillé) */
  number: number;
  phase: DrawPhase;
  /** Tableau principal ou consolante */
  bracket: "main" | "consolation";
  /** Poule (index à partir de 0) pour un match de poule */
  pool: number | null;
  /** Journée de poule (1, 2…) ; null en phase finale */
  round: number | null;
  /** Numéro dans la poule ou dans le tour (Quart 1, Quart 2…) */
  slot: number;
  teamA: string | null;
  teamB: string | null;
  sourceA: MatchSource | null;
  sourceB: MatchSource | null;
};

/**
 * Tous les matchs d'un tableau à partir des poules (identifiants d'équipes, dans l'ordre des TS) :
 * rencontres de poule numérotées journée par journée en alternant les poules (journée 1 de A, de B…,
 * puis journée 2), puis barrages et tours de la phase finale avec leurs places, puis la consolante éventuelle.
 */
export function planDrawMatches(pools: readonly (readonly string[])[], qualified: number, consolation: ConsolationMode = "none"): PlannedMatch[] {
  const perPool = pools.map((teams) => roundRobin(teams));
  const maxRound = Math.max(0, ...perPool.flatMap((list) => list.map((m) => m.round)));
  const matches: PlannedMatch[] = [];
  let number = 1;
  const slots = pools.map(() => 0);
  // Les journées d'une poule : on garde l'ordre de jeu calculé par roundRobin.
  for (let round = 1; round <= maxRound; round++) {
    perPool.forEach((list, pool) => {
      for (const m of list.filter((x) => x.round === round)) {
        slots[pool]++;
        matches.push({ number: number++, phase: "poules", bracket: "main", pool, round, slot: slots[pool], teamA: m.a, teamB: m.b, sourceA: null, sourceB: null });
      }
    });
  }
  const phaseOrder = (p: DrawPhase) => DRAW_PHASES.indexOf(p);
  const knockout = knockoutPlan({ pools: pools.length, qualified }).sort(
    (a, b) => phaseOrder(a.phase) - phaseOrder(b.phase) || a.slot - b.slot,
  );
  for (const m of knockout) {
    matches.push({ number: number++, phase: m.phase, bracket: "main", pool: null, round: null, slot: m.slot, teamA: null, teamB: null, sourceA: m.sourceA, sourceB: m.sourceB });
  }
  const teams = pools.reduce((sum, p) => sum + p.length, 0);
  const extra = consolationPlan({ teams, qualified }, consolation).sort((a, b) => phaseOrder(a.phase) - phaseOrder(b.phase) || a.slot - b.slot);
  for (const m of extra) {
    matches.push({ number: number++, phase: m.phase, bracket: "consolation", pool: null, round: null, slot: m.slot, teamA: null, teamB: null, sourceA: m.sourceA, sourceB: m.sourceB });
  }
  return matches;
}

/** Libellé d'un match de phase finale : « Quart de finale 2 », « Barrage 1 », « Finale » ; « Consolante · Finale ». */
export function knockoutMatchLabel(i18n: CoreI18n, phase: DrawPhase, slot: number, bracket: "main" | "consolation" = "main"): string {
  const label = i18n.t("core.knockoutMatch", { phase, slot });
  return bracket === "consolation" ? i18n.t("core.consolation.match", { match: label }) : label;
}

/**
 * Aperçu complet d'une génération (poules + matchs) : utilisé pour l'aperçu et pour l'enregistrement,
 * qui produisent donc exactement le même résultat pour la même méthode et la même graine.
 */
export function buildDrawGeneration<T extends { id: string; ts: number; weight: number | null }>(
  teams: readonly T[],
  shape: { pools: number; qualified: number; consolation?: ConsolationMode },
  options: PoolOptions,
): { pools: T[][]; matches: PlannedMatch[] } {
  const pools = distributeTeams(teams, shape.pools, options);
  const matches = planDrawMatches(
    pools.map((p) => p.map((t) => t.id)),
    shape.qualified,
    shape.consolation ?? "none",
  );
  return { pools, matches };
}

/** Nom court pour les poules : le nom de l'équipe, sinon les noms de famille « Lambert / Roche ». */
export function shortTeamName(i18n: CoreI18n, team: { name?: string | null; players: readonly { fullName: string }[] }): string {
  if (team.name && team.name.trim()) return team.name.trim();
  const names = team.players.map((p) => {
    const parts = p.fullName.trim().split(/\s+/);
    return parts.length > 1 ? parts.slice(1).join(" ") : parts[0];
  });
  return names.join(" / ") || i18n.t("core.team.unnamed");
}

/** Nombre de rencontres de poule pour des poules de ces tailles. */
export function poolMatchCount(sizes: readonly number[]): number {
  return sizes.reduce((sum, n) => sum + (n * (n - 1)) / 2, 0);
}
