/**
 * Calcul du classement ASPS (guide § IV) : classement individuel, un par genre, glissant sur 12 mois,
 * somme des 7 meilleurs résultats. À égalité de points, même rang (rang suivant sauté : 26, 26, 28).
 */
export const RANKING_RULES_2026 = { bestOf: 7, windowMonths: 12 } as const;
export type RankingRules = { bestOf: number; windowMonths: number };

export type PlayerResult = {
  playerId: string;
  tournamentId: string;
  /** Date de fin du tournoi (AAAA-MM-JJ) : c'est elle qui fait entrer et sortir le résultat. */
  date: string;
  points: number;
};

export type RankedPlayer = {
  playerId: string;
  rank: number;
  points: number;
  /** Tournois disputés dans la fenêtre de 12 mois. */
  tournamentsPlayed: number;
  /** Identifiants des résultats retenus (les N meilleurs). */
  countedTournamentIds: string[];
};

/** Premier jour inclus de la fenêtre glissante pour une date d'arrêté (AAAA-MM-JJ). */
export function windowStart(asOf: string, windowMonths: number): string {
  const [y, m, d] = asOf.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1 - windowMonths, d));
  // 31 mars − 1 mois → 3 mars en JS ; on recolle au dernier jour du mois visé.
  if (date.getUTCDate() !== d) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

export function isInWindow(date: string, asOf: string, rules: RankingRules = RANKING_RULES_2026): boolean {
  return date >= windowStart(asOf, rules.windowMonths) && date <= asOf;
}

export function computeRanking(
  playerIds: readonly string[],
  results: readonly PlayerResult[],
  asOf: string,
  rules: RankingRules = RANKING_RULES_2026,
  /** Départage d'affichage à égalité (le rang reste le même) : par défaut l'identifiant. */
  displayOrder: (a: string, b: string) => number = (a, b) => a.localeCompare(b),
): RankedPlayer[] {
  const byPlayer = new Map<string, PlayerResult[]>(playerIds.map((id) => [id, []]));
  for (const result of results) {
    if (!isInWindow(result.date, asOf, rules)) continue;
    byPlayer.get(result.playerId)?.push(result);
  }
  const rows = [...byPlayer].map(([playerId, list]) => {
    const best = [...list].sort((a, b) => b.points - a.points || b.date.localeCompare(a.date)).slice(0, rules.bestOf);
    return {
      playerId,
      rank: 0,
      points: best.reduce((sum, r) => sum + r.points, 0),
      tournamentsPlayed: list.length,
      countedTournamentIds: best.map((r) => r.tournamentId),
    };
  });
  rows.sort((a, b) => b.points - a.points || displayOrder(a.playerId, b.playerId));
  rows.forEach((row, i) => {
    row.rank = i > 0 && rows[i - 1]!.points === row.points ? rows[i - 1]!.rank : i + 1;
  });
  return rows;
}

/** Évolution entre deux classements publiés : places gagnées (positif = progression) et points. */
export function rankEvolution(current: { rank: number; points: number }, previous?: { rank: number; points: number }) {
  if (!previous) return { isNew: true as const, rankDelta: null, pointsDelta: current.points };
  return { isNew: false as const, rankDelta: previous.rank - current.rank, pointsDelta: current.points - previous.points };
}
