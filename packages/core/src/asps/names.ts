/**
 * Rapprochement automatique compte ↔ fiche du classement : prénom + nom identiques,
 * sans tenir compte des accents, majuscules, tirets, apostrophes ni espaces multiples.
 */
export function normalizePlayerName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[-'’.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type LinkOutcome<T> =
  | { status: "linked"; player: T }
  | { status: "ambiguous"; candidates: T[] }
  | { status: "already_linked"; player: T }
  | { status: "not_found" };

export function matchPlayerByName<T extends { fullName: string; linked: boolean }>(fullName: string, players: readonly T[]): LinkOutcome<T> {
  const key = normalizePlayerName(fullName);
  const candidates = players.filter((p) => normalizePlayerName(p.fullName) === key);
  const free = candidates.filter((p) => !p.linked);
  if (candidates.length === 1 && free.length === 1) return { status: "linked", player: free[0]! };
  if (candidates.length === 1) return { status: "already_linked", player: candidates[0]! };
  if (candidates.length > 1) return { status: "ambiguous", candidates };
  return { status: "not_found" };
}
