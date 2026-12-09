import type { TournamentCategory } from "./bareme-2026";

/**
 * Règles de participation (guide § I.2 et tableau récapitulatif « Poids de paire »).
 * Poids de paire = rang joueur 1 + rang joueur 2 ; un non-classé vaut (dernier rang + 1).
 */
export type Gender = "M" | "F";

export const MEN_RULES: Record<TournamentCategory, { minWeight: number | null; maxWeight: number | null; bannedTop: number | null }> = {
  P500: { minWeight: null, maxWeight: 120, bannedTop: null },
  P250: { minWeight: 61, maxWeight: 400, bannedTop: null },
  P100: { minWeight: 151, maxWeight: 800, bannedTop: 50 },
  P50: { minWeight: 301, maxWeight: null, bannedTop: 100 },
};

export const WOMEN_RULES: Partial<Record<TournamentCategory, { bannedTop: number | null }>> = {
  P250: { bannedTop: null },
  P100: { bannedTop: 10 },
  P50: { bannedTop: 30 },
};

export const PAIR_LIMITS = {
  M: { P500: { min: 12, max: 16 }, P250: { min: 16, max: 48 }, P100: { min: 16, max: 48 }, P50: { min: 16, max: 48 } },
  F: { P250: { min: 8, max: 32 }, P100: { min: 8, max: 32 }, P50: { min: 8, max: 32 } },
} as const;

/** Rang utilisé pour le poids : rang réel, ou dernier rang + 1 pour un non-classé. */
export function weightRank(rank: number | null, lastRank: number): number {
  return rank ?? lastRank + 1;
}

/**
 * Rang assimilé d'une joueuse dans un tournoi messieurs : TOP 5 dames → 150 (P250) / 100 (P100),
 * hors TOP 5 sur WC → 200 (P50, P100) ou 150 (P250 avec accord ASPS) ; son rang masculin s'il est meilleur.
 */
export function womanAssimilatedRank(
  category: TournamentCategory,
  womenRank: number | null,
  menRank: number | null,
): number | null {
  if (category === "P500") return null;
  const top5 = womenRank !== null && womenRank <= 5;
  const base = category === "P250" ? 150 : top5 && category === "P100" ? 100 : 200;
  return menRank !== null ? Math.min(base, menRank) : base;
}

export type EligibilityIssue =
  | { code: "banned_top"; playerIndex: 0 | 1; limit: number }
  | { code: "weight_too_low"; weight: number; min: number }
  | { code: "weight_too_high"; weight: number; max: number }
  | { code: "category_closed_to_women" };

/** Vérifie une paire messieurs (rangs déjà résolus : réels, non-classés ou assimilés). */
export function checkMenPair(category: TournamentCategory, ranks: [number, number]): { weight: number; issues: EligibilityIssue[] } {
  const rules = MEN_RULES[category];
  const weight = ranks[0] + ranks[1];
  const issues: EligibilityIssue[] = [];
  ranks.forEach((rank, i) => {
    if (rules.bannedTop !== null && rank <= rules.bannedTop) issues.push({ code: "banned_top", playerIndex: i as 0 | 1, limit: rules.bannedTop });
  });
  if (rules.minWeight !== null && weight < rules.minWeight) issues.push({ code: "weight_too_low", weight, min: rules.minWeight });
  if (rules.maxWeight !== null && weight > rules.maxWeight) issues.push({ code: "weight_too_high", weight, max: rules.maxWeight });
  return { weight, issues };
}

/** Vérifie une paire dames. Le P500 n'existe pas chez les dames. */
export function checkWomenPair(category: TournamentCategory, ranks: [number, number]): { weight: number; issues: EligibilityIssue[] } {
  const weight = ranks[0] + ranks[1];
  const rules = WOMEN_RULES[category];
  if (!rules) return { weight, issues: [{ code: "category_closed_to_women" }] };
  const issues: EligibilityIssue[] = [];
  ranks.forEach((rank, i) => {
    if (rules.bannedTop !== null && rank <= rules.bannedTop) issues.push({ code: "banned_top", playerIndex: i as 0 | 1, limit: rules.bannedTop });
  });
  return { weight, issues };
}
