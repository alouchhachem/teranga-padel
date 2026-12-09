import { BAREME_2026, PAIR_BANDS, type TournamentCategory } from "./bareme-2026";

/** Nombre minimum de paires pour qu'un tournoi rapporte des points (première colonne du barème). */
export const MIN_PAIRS_FOR_POINTS = 4;

/** Index de la colonne du barème pour un nombre de paires, ou null si le barème ne prévoit rien. */
export function pairBandIndex(category: TournamentCategory, pairs: number): number | null {
  if (!Number.isInteger(pairs) || pairs < MIN_PAIRS_FOR_POINTS) return null;
  const index = PAIR_BANDS.findIndex((band) => pairs >= band.min && pairs <= band.max);
  if (index < 0 || BAREME_2026[category][index] === null) return null;
  return index;
}

/**
 * Points d'un rang final (1 = vainqueur) dans un tournoi de `pairs` paires.
 * Au-delà de la dernière ligne de la colonne (« 32 & + »), la dernière valeur s'applique.
 * Retourne null si le tournoi ne peut pas rapporter de points (trop peu de paires, P500 à moins de 9 paires).
 */
export function pointsForRank(category: TournamentCategory, pairs: number, rank: number): number | null {
  const index = pairBandIndex(category, pairs);
  if (index === null || !Number.isInteger(rank) || rank < 1 || rank > pairs) return null;
  const column = BAREME_2026[category][index]!;
  return column[Math.min(rank, column.length) - 1]!;
}

/**
 * Points d'un groupe d'équipes classées au même rang (guide § I.3) : par exemple les 4 perdants de quarts,
 * qui occupent les places 5 à 8. Le guide attribue les points « du rang minimum constaté pour le groupe » :
 * on retient la place la plus basse du groupe (8 dans l'exemple), lecture confirmée par le classement de
 * novembre 2026. Réglage modifiable via `tiePolicy` si l'ASPS précise l'inverse.
 */
export function pointsForTiedGroup(
  category: TournamentCategory,
  pairs: number,
  fromRank: number,
  toRank: number,
  tiePolicy: "lowest-place" | "highest-place" = "lowest-place",
): number | null {
  if (toRank < fromRank) return null;
  return pointsForRank(category, pairs, tiePolicy === "lowest-place" ? toRank : fromRank);
}

/** Rang final partagé et points de chaque équipe à partir de ses places (from..to). */
export type FinalPlacing = { teamId: string; fromRank: number; toRank: number };
export type TeamPoints = FinalPlacing & { points: number };

export function pointsForPlacings(
  category: TournamentCategory,
  placings: readonly FinalPlacing[],
  tiePolicy: "lowest-place" | "highest-place" = "lowest-place",
): TeamPoints[] {
  const pairs = placings.length;
  return placings.map((placing) => ({
    ...placing,
    points: pointsForTiedGroup(category, pairs, placing.fromRank, placing.toRank, tiePolicy) ?? 0,
  }));
}
