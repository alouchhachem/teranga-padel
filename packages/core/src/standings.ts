/**
 * Classements de poule, classement entre poules (meilleurs 2es / 3es, non-qualifiés) et remplissage
 * automatique de la phase finale (lot 4).
 *
 * Mêmes règles que les fonctions SQL `pool_standings` et `refresh_draw_bracket`, qui remplissent la
 * phase finale en base après chaque score : l'affichage et le tableau ne peuvent pas diverger.
 *
 * Points d'un match (barème du tableau, `standing-rules.ts`) : victoire / nul / défaite, forfait (points de
 * l'équipe forfait), barème au set décisif (FIVB : victoire 3-2 = 2 pts, défaite 2-3 = 1 pt), bonus offensif
 * (essais) et défensif (écart de points) du rugby.
 *
 * Critères de départage dans une poule : ceux du tableau, dans l'ordre choisi (points, victoires,
 * confrontation directe — points obtenus contre les équipes au même nombre de points —, différence et ratio de
 * sets / buts, différence et ratio de jeux / points, buts / jeux marqués, essais marqués), puis tête de série
 * (TS) et ordre dans la poule. Tableaux d'origine : points › confrontation directe › différence de sets
 * (ou de buts) › différence de jeux / points (sets) ou buts marqués (chronométré).
 * Entre poules (poules de tailles différentes possibles) : mêmes critères sans la confrontation directe,
 * en moyenne par match (les ratios tels quels), puis tête de série, puis ordre des poules.
 */
import { DRAW_PHASES, qualificationRule, type DrawPhase } from "./draws";
import type { MatchSource } from "./generation";
import type { Bracket, MatchStatus } from "./planning";
import { scoreTotals, type MatchFinish, type MatchScore } from "./scores";
import type { StandingCriterion, StandingRules } from "./standing-rules";

export type ResultMatch = {
  id: string;
  poolId: string | null;
  phase: DrawPhase;
  bracket: Bracket;
  slot: number;
  teamA: string | null;
  teamB: string | null;
  sourceA: MatchSource | null;
  sourceB: MatchSource | null;
  status: MatchStatus;
  finish: MatchFinish | null;
  winner: string | null;
  score: MatchScore | null;
};

/** Barème complet du tableau (alias historique). */
export type StandingPointsRule = StandingRules;

export type StandingRow = {
  teamId: string;
  /** 1 = premier */
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  /** Sets (ou buts) pour / contre */
  mainFor: number;
  mainAgainst: number;
  /** Jeux (ou points marqués) pour / contre */
  secondFor: number;
  secondAgainst: number;
  /** Points de la confrontation directe entre équipes à égalité */
  headToHead: number;
  /** Points de bonus (rugby) compris dans `points` */
  bonus: number;
  /** Essais marqués (rugby, si saisis) */
  triesFor: number;
  ts: number;
  /** Ordre dans la poule (1…) */
  position: number;
};

/** Le match compte au classement (terminé). */
export const isDone = (m: Pick<ResultMatch, "status">) => m.status === "finished" || m.status === "cancelled";

/** Points gagnés par `team` dans un match terminé : barème (forfait, set décisif) et bonus. */
export function matchPoints(m: Pick<ResultMatch, "status" | "winner" | "finish" | "score" | "teamA">, team: string, rule: StandingRules): { points: number; bonus: number } {
  if (m.status !== "finished") return { points: 0, bonus: 0 };
  const side = m.teamA === team ? 0 : 1;
  const totals = scoreTotals(m.score);
  const mine = totals.main[side];
  const theirs = totals.main[1 - side];
  const played = m.finish !== "walkover";
  // Set décisif (FIVB) : le perdant a gagné un set de moins que le vainqueur, au moins un.
  const tight = played && m.score?.kind === "sets" && Math.abs(mine - theirs) === 1 && Math.min(mine, theirs) >= 1;
  let points: number;
  if (!m.winner) points = rule.draw;
  else if (m.winner === team) points = tight && rule.tightWin !== null ? rule.tightWin : rule.win;
  else if (!played) points = rule.forfeit;
  else points = tight && rule.tightLoss !== null ? rule.tightLoss : rule.loss;
  let bonus = 0;
  if (m.finish === "played" && m.score?.kind === "goals") {
    const tries = m.score.tries;
    const off = rule.offensiveBonus;
    if (off && tries) {
      if (off.kind === "try_margin" ? tries[side] - tries[1 - side] >= off.value : tries[side] >= off.value) bonus++;
    }
    const def = rule.defensiveBonus;
    if (def && m.winner && m.winner !== team && theirs - mine <= def.margin) bonus++;
  }
  return { points: points + bonus, bonus };
}

function pointsFor(m: ResultMatch, team: string, rule: StandingRules): number {
  return matchPoints(m, team, rule).points;
}

/** Ratio « pour / contre » (FIVB) : sans rien contre, très grand si l'équipe a marqué. Même formule en SQL. */
export function standingRatio(scored: number, conceded: number): number {
  return conceded > 0 ? scored / conceded : scored * 1_000_000;
}

/** Valeur d'un critère pour une équipe (plus grand = mieux classé). `average` : par match (entre poules). */
export function criterionValue(r: StandingRow, c: StandingCriterion, average = false): number {
  const avg = (n: number) => (average ? (r.played ? n / r.played : 0) : n);
  switch (c) {
    case "points":
      return avg(r.points);
    case "wins":
      return avg(r.wins);
    case "head_to_head":
      return r.headToHead;
    case "main_diff":
      return avg(r.mainFor - r.mainAgainst);
    case "main_ratio":
      return standingRatio(r.mainFor, r.mainAgainst);
    case "second_diff":
      return avg(r.secondFor - r.secondAgainst);
    case "second_ratio":
      return standingRatio(r.secondFor, r.secondAgainst);
    case "scored":
      return avg(r.secondFor);
    case "tries":
      return avg(r.triesFor);
  }
}

/** Les matchs sont-ils comptés en sets ou en buts ? (premier score connu ; sets par défaut). */
export function scoringOf(matches: readonly Pick<ResultMatch, "score">[]): "sets" | "goals" {
  return matches.find((m) => m.score)?.score?.kind === "goals" ? "goals" : "sets";
}

/**
 * Classement d'une poule. `teamIds` : équipes dans l'ordre de la poule ; `seeds` : TS de chaque équipe
 * (1 = la plus forte). Les matchs non terminés sont ignorés.
 */
export function poolStandings(
  teamIds: readonly string[],
  matches: readonly ResultMatch[],
  rule: StandingRules,
  seeds: ReadonlyMap<string, number>,
): StandingRow[] {
  const finished = matches.filter((m) => m.status === "finished" && m.teamA && m.teamB);
  const rows = teamIds.map<StandingRow>((teamId, i) => ({
    teamId,
    rank: 0,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    points: 0,
    mainFor: 0,
    mainAgainst: 0,
    secondFor: 0,
    secondAgainst: 0,
    headToHead: 0,
    bonus: 0,
    triesFor: 0,
    ts: seeds.get(teamId) ?? Number.MAX_SAFE_INTEGER,
    position: i + 1,
  }));
  const byId = new Map(rows.map((r) => [r.teamId, r]));
  for (const m of finished) {
    const totals = scoreTotals(m.score);
    for (const [team, side] of [[m.teamA!, 0], [m.teamB!, 1]] as const) {
      const r = byId.get(team);
      if (!r) continue;
      r.played++;
      if (!m.winner) r.draws++;
      else if (m.winner === team) r.wins++;
      else r.losses++;
      const pts = matchPoints(m, team, rule);
      r.points += pts.points;
      r.bonus += pts.bonus;
      if (m.score?.kind === "goals" && m.score.tries) r.triesFor += m.score.tries[side];
      r.mainFor += totals.main[side];
      r.mainAgainst += totals.main[1 - side];
      r.secondFor += totals.second[side];
      r.secondAgainst += totals.second[1 - side];
    }
  }
  // Confrontation directe : points gagnés contre les équipes au même nombre de points.
  for (const m of finished) {
    const a = byId.get(m.teamA!);
    const b = byId.get(m.teamB!);
    if (!a || !b || a.points !== b.points) continue;
    a.headToHead += pointsFor(m, a.teamId, rule);
    b.headToHead += pointsFor(m, b.teamId, rule);
  }
  rows.sort((x, y) => compareBy(rule.order, x, y, false) || x.ts - y.ts || x.position - y.position);
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

function compareBy(order: readonly StandingCriterion[], x: StandingRow, y: StandingRow, average: boolean): number {
  for (const c of order) {
    if (average && c === "head_to_head") continue;
    const diff = criterionValue(y, c, average) - criterionValue(x, c, average);
    if (diff) return diff;
  }
  return 0;
}

/** Classement entre poules d'équipes de même rang (moyennes par match, sans confrontation directe). */
export function rankAcrossPools<T extends StandingRow & { poolPosition: number }>(rows: readonly T[], order: readonly StandingCriterion[]): T[] {
  return [...rows].sort((x, y) => compareBy(order, x, y, true) || x.ts - y.ts || x.poolPosition - y.poolPosition);
}

export type BracketPool = { id: string; position: number; teamIds: readonly string[] };
export type BracketDraw = { poolCount: number; qualifiedCount: number; points: StandingRules };

/** Classements de toutes les poules d'un tableau (et poules terminées). */
export function drawStandings(
  pools: readonly BracketPool[],
  matches: readonly ResultMatch[],
  rule: StandingRules,
  seeds: ReadonlyMap<string, number>,
): { pool: BracketPool; rows: StandingRow[]; complete: boolean }[] {
  return [...pools]
    .sort((a, b) => a.position - b.position)
    .map((pool) => {
      const list = matches.filter((m) => m.poolId === pool.id);
      return { pool, rows: poolStandings(pool.teamIds, list, rule, seeds), complete: list.length > 0 && list.every(isDone) };
    });
}

/**
 * Équipes de chaque place de la phase finale (et de la consolante), d'après les résultats :
 * - « 1er poule A » : dès que la poule A est terminée ;
 * - « Meilleur 2e n°1 », « Non qualifié n°3 » : quand toutes les poules sont terminées ;
 * - « Vainqueur / Perdant de … » : dès que ce match est terminé.
 * Renvoie, pour chaque match de phase finale, les équipes attendues (null : pas encore connue).
 */
export function resolveBracket(input: {
  draw: BracketDraw;
  pools: readonly BracketPool[];
  matches: readonly ResultMatch[];
  seeds: ReadonlyMap<string, number>;
}): Map<string, { teamA: string | null; teamB: string | null }> {
  const { draw, matches, seeds } = input;
  const standings = drawStandings(input.pools, matches, draw.points, seeds);
  const allComplete = standings.length > 0 && standings.every((s) => s.complete);
  const rule = qualificationRule({ teams: draw.qualifiedCount, pools: Math.max(1, standings.length), qualified: draw.qualifiedCount });
  const ofRank = (rank: number) =>
    rankAcrossPools(
      standings.flatMap((s) => (s.rows[rank - 1] ? [{ ...s.rows[rank - 1], poolPosition: s.pool.position }] : [])),
      draw.points.order,
    );
  let rest: string[] | null = null;
  const restList = () => {
    if (rest) return rest;
    const maxSize = Math.max(0, ...standings.map((s) => s.rows.length));
    rest = [];
    for (let r = rule.perPool + 1; r <= maxSize; r++) {
      const list = ofRank(r).map((x) => x.teamId);
      rest.push(...(r === rule.bestRank ? list.slice(rule.best) : list));
    }
    return rest;
  };

  const result = new Map<string, { teamA: string | null; teamB: string | null }>();
  const phaseIndex = (p: DrawPhase) => DRAW_PHASES.indexOf(p);
  const knockout = matches.filter((m) => !m.poolId).sort((a, b) => phaseIndex(a.phase) - phaseIndex(b.phase) || (a.bracket === "main" ? 0 : 1) - (b.bracket === "main" ? 0 : 1));
  const find = (bracket: Bracket, phase: DrawPhase, slot: number) => matches.find((m) => !m.poolId && m.bracket === bracket && m.phase === phase && m.slot === slot);

  const resolve = (source: MatchSource | null, bracket: Bracket): string | null => {
    if (!source) return null;
    switch (source.type) {
      case "pool_rank": {
        const s = standings.find((x) => x.pool.position === source.pool);
        return s?.complete ? (s.rows[source.rank - 1]?.teamId ?? null) : null;
      }
      case "best_rank":
        return allComplete ? (ofRank(source.rank)[source.index - 1]?.teamId ?? null) : null;
      case "rest":
        return allComplete ? (restList()[source.index - 1] ?? null) : null;
      case "winner": {
        const m = find(bracket, source.phase, source.slot);
        return m && m.status === "finished" ? m.winner : null;
      }
      case "loser": {
        const m = find("main", source.phase, source.slot);
        if (!m || m.status !== "finished" || !m.winner) return null;
        return m.winner === m.teamA ? m.teamB : m.teamA;
      }
    }
  };
  for (const m of knockout) result.set(m.id, { teamA: resolve(m.sourceA, m.bracket), teamB: resolve(m.sourceB, m.bracket) });
  return result;
}

/** Vainqueur du tableau : vainqueur de la finale du tableau principal, si elle est jouée. */
export function drawChampion(matches: readonly Pick<ResultMatch, "poolId" | "phase" | "bracket" | "status" | "winner">[]): string | null {
  const final = matches.find((m) => !m.poolId && m.bracket === "main" && m.phase === "r2");
  return final && final.status === "finished" ? final.winner : null;
}

/** Vainqueur de la consolante, si sa finale est jouée. */
export function consolationChampion(matches: readonly Pick<ResultMatch, "poolId" | "phase" | "bracket" | "status" | "winner">[]): string | null {
  const final = matches.find((m) => !m.poolId && m.bracket === "consolation" && m.phase === "r2");
  return final && final.status === "finished" ? final.winner : null;
}
