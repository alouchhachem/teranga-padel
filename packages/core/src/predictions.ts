/**
 * Pronostics sur la phase finale d'un tableau (page publique, onglet « Pronostics ») : réglages de
 * l'organisateur, structure des choix (vainqueur de chaque match, tour par tour, à partir de ses propres
 * choix), ouverture et clôture, barème, statut de chaque choix et classement.
 *
 * Fonctions pures, partagées par le site et l'app. La base applique les mêmes règles (fonctions SQL
 * `prediction_state`, `check_prediction_picks`, `prediction_leaderboard`, `save_prediction`) : un
 * pronostic ne peut être enregistré que complet, cohérent et avant la clôture.
 *
 * Réglages stockés dans `tournaments.predictions` (jsonb, `{}` = désactivés).
 */
import { z } from "zod";
import { DRAW_PHASES, type DrawPhase } from "./draws";
import type { MatchSource } from "./generation";
import type { MatchStatus } from "./planning";
import { maxChars } from "./zod-messages";

/* ---------- Réglages ---------- */

export const PREDICTION_PRIZE_MAX = 160;
/** Lignes du classement affichées avant « Voir tout ». */
export const PREDICTION_TOP = 7;
/** Lignes de l'écran TV « Top 5 des pronostiqueurs ». */
export const PREDICTION_DISPLAY_TOP = 5;

export type PredictionSettings = {
  /** Option du tournoi (désactivée par défaut) */
  enabled: boolean;
  /** Tableaux ouverts aux pronostics */
  drawIds: string[];
  /** Lot pour le meilleur pronostiqueur (facultatif) */
  prize: string;
};

export const DEFAULT_PREDICTION_SETTINGS: PredictionSettings = { enabled: false, drawIds: [], prize: "" };

/** Schéma d'enregistrement (formulaires web et mobile ; la base vérifie aussi la forme). */
export const predictionSettingsSchema = z.object({
  enabled: z.boolean(),
  drawIds: z.array(z.uuid()).max(50),
  prize: z.string().trim().max(PREDICTION_PRIZE_MAX, maxChars(PREDICTION_PRIZE_MAX)),
}) satisfies z.ZodType<PredictionSettings>;

/** Réglages lus en base : chaque valeur absente ou invalide prend sa valeur par défaut. */
export function parsePredictionSettings(value: unknown): PredictionSettings {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const ids = predictionSettingsSchema.shape.drawIds.safeParse(raw.drawIds);
  return {
    enabled: raw.enabled === true,
    drawIds: ids.success ? ids.data : [],
    prize: typeof raw.prize === "string" && raw.prize.length <= PREDICTION_PRIZE_MAX ? raw.prize.trim() : "",
  };
}

/* ---------- Barème ---------- */

/** Points d'un bon vainqueur : barrage, 32e, 16e, 8e, quart 1 pt ; demi 2 pts ; finale 4 pts. */
export const PREDICTION_POINTS: Record<Exclude<DrawPhase, "poules">, number> = {
  barrages: 1,
  r64: 1,
  r32: 1,
  r16: 1,
  r8: 1,
  r4: 2,
  r2: 4,
};

export function predictionPoints(phase: DrawPhase): number {
  return phase === "poules" ? 0 : PREDICTION_POINTS[phase];
}

/* ---------- Structure des choix ---------- */

/** Match tel que le lisent les pronostics (même forme que `BoardMatch`). */
export type PredictionInputMatch = {
  id: string;
  drawId: string;
  poolId: string | null;
  phase: DrawPhase;
  bracket: "main" | "consolation";
  slot: number;
  teamA: string | null;
  teamB: string | null;
  sourceA: MatchSource | null;
  sourceB: MatchSource | null;
  status: MatchStatus;
  winner: string | null;
  /** Jour et heure de début (heure du tournoi) ; null si non planifié */
  day: string | null;
  start: number | null;
};

/**
 * Place d'un match : équipe réelle (qualifié d'une poule, connu ou non), ou vainqueur choisi par le
 * pronostiqueur pour un match précédent (barrage, tour précédent).
 */
export type PredictionSide = { kind: "team"; teamId: string | null } | { kind: "pick"; matchId: string };

export type PredictionMatch<M extends PredictionInputMatch = PredictionInputMatch> = { match: M; a: PredictionSide; b: PredictionSide };

/** Choix d'un pronostiqueur : id du match → id de l'équipe choisie comme vainqueur. */
export type Picks = Record<string, string>;

/**
 * Matchs du tableau principal de la phase finale (barrages compris, consolante exclue), dans l'ordre de
 * jeu des tours, avec l'origine de leurs places.
 */
export function predictionBracket<M extends PredictionInputMatch>(matches: readonly M[], drawId: string): PredictionMatch<M>[] {
  const ko = matches
    .filter((m) => m.drawId === drawId && m.poolId === null && m.bracket === "main" && m.status !== "cancelled")
    .sort((x, y) => DRAW_PHASES.indexOf(x.phase) - DRAW_PHASES.indexOf(y.phase) || x.slot - y.slot);
  const side = (team: string | null, source: MatchSource | null): PredictionSide => {
    if (source?.type === "winner") {
      const from = ko.find((m) => m.phase === source.phase && m.slot === source.slot);
      if (from) return { kind: "pick", matchId: from.id };
    }
    return { kind: "team", teamId: team };
  };
  return ko.map((match) => ({ match, a: side(match.teamA, match.sourceA), b: side(match.teamB, match.sourceB) }));
}

/** Tours de la phase finale (barrages d'abord), avec leurs matchs. */
export function predictionRounds<M extends PredictionInputMatch>(bracket: readonly PredictionMatch<M>[]): { phase: DrawPhase; matches: PredictionMatch<M>[] }[] {
  const rounds: { phase: DrawPhase; matches: PredictionMatch<M>[] }[] = [];
  for (const m of bracket) {
    const last = rounds[rounds.length - 1];
    if (last && last.phase === m.match.phase) last.matches.push(m);
    else rounds.push({ phase: m.match.phase, matches: [m] });
  }
  return rounds;
}

/* ---------- Ouverture et clôture ---------- */

/**
 * - `waiting` : places du premier tour pas encore toutes connues (poules en cours) ;
 * - `open` : toutes les équipes réelles sont connues, aucun match de la phase finale n'a commencé ;
 * - `closed` : un match de la phase finale a démarré, a un score, ou son heure prévue est passée.
 */
export type PredictionState = "waiting" | "open" | "closed";

const scheduledBefore = (m: Pick<PredictionInputMatch, "day" | "start">, now: { day: string; minutes: number }) =>
  m.day !== null && m.start !== null && (m.day < now.day || (m.day === now.day && m.start <= now.minutes));

/** État des pronostics à l'instant `now` (heure du tournoi). */
export function predictionState(bracket: readonly PredictionMatch[], now: { day: string; minutes: number }): PredictionState {
  if (!bracket.length) return "waiting";
  if (bracket.some((p) => p.match.status === "in_progress" || p.match.status === "finished" || scheduledBefore(p.match, now))) return "closed";
  const known = (s: PredictionSide) => s.kind === "pick" || s.teamId !== null;
  return bracket.every((p) => known(p.a) && known(p.b)) ? "open" : "waiting";
}

/** Clôture prévue : heure du premier match planifié de la phase finale (null si rien n'est planifié). */
export function predictionClosesAt(bracket: readonly PredictionMatch[]): { day: string; start: number; phase: DrawPhase } | null {
  let first: { day: string; start: number; phase: DrawPhase } | null = null;
  for (const { match: m } of bracket) {
    if (m.day === null || m.start === null) continue;
    if (!first || m.day < first.day || (m.day === first.day && m.start < first.start)) first = { day: m.day, start: m.start, phase: m.phase };
  }
  return first;
}

/* ---------- Choix ---------- */

function sideTeam(side: PredictionSide, picks: Picks): string | null {
  return side.kind === "team" ? side.teamId : (picks[side.matchId] ?? null);
}

/** Les deux équipes proposées pour un match, d'après les équipes réelles et ses propres choix. */
export function predictionOptions(bracket: readonly PredictionMatch[], picks: Picks, matchId: string): [string | null, string | null] {
  const p = bracket.find((x) => x.match.id === matchId);
  if (!p) return [null, null];
  return [sideTeam(p.a, picks), sideTeam(p.b, picks)];
}

/** Garde les choix encore possibles (dans l'ordre des tours) : un choix dont l'équipe n'est plus proposée est vidé. */
export function cleanPicks(bracket: readonly PredictionMatch[], picks: Picks): Picks {
  const next: Picks = {};
  for (const p of bracket) {
    const pick = picks[p.match.id];
    if (!pick) continue;
    const a = sideTeam(p.a, next);
    const b = sideTeam(p.b, next);
    if (pick === a || pick === b) next[p.match.id] = pick;
  }
  return next;
}

/** Choisit le vainqueur d'un match ; les choix des tours suivants qui en dépendaient et ne tiennent plus sont vidés. */
export function setPick(bracket: readonly PredictionMatch[], picks: Picks, matchId: string, teamId: string): Picks {
  const [a, b] = predictionOptions(bracket, picks, matchId);
  if (!teamId || (teamId !== a && teamId !== b)) return picks;
  return cleanPicks(bracket, { ...picks, [matchId]: teamId });
}

/** Nombre de choix faits (valides). */
export function pickCount(bracket: readonly PredictionMatch[], picks: Picks): number {
  return Object.keys(cleanPicks(bracket, picks)).length;
}

/**
 * Pronostic complet et cohérent : un vainqueur pour chaque match, pris parmi les deux équipes proposées,
 * et aucun choix en trop (même règle que `check_prediction_picks` en base).
 */
export function isPredictionComplete(bracket: readonly PredictionMatch[], picks: Picks): boolean {
  if (!bracket.length) return false;
  const clean = cleanPicks(bracket, picks);
  return bracket.every((p) => !!clean[p.match.id]) && Object.keys(picks).length === bracket.length && Object.keys(picks).every((k) => clean[k] === picks[k]);
}

/** Vainqueur final choisi (choix de la finale). */
export function predictedChampion(bracket: readonly PredictionMatch[], picks: Picks): string | null {
  const final = bracket[bracket.length - 1];
  return final ? (picks[final.match.id] ?? null) : null;
}

/* ---------- Résultats ---------- */

/** `won` : bon vainqueur (points gagnés) ; `lost` : mauvais choix, ou équipe déjà éliminée ; `live` : match en cours. */
export type PickStatus = "won" | "lost" | "live" | "upcoming";

/** Équipe éliminée de la phase finale (a perdu un match terminé du tableau principal). */
function eliminated(bracket: readonly PredictionMatch[], teamId: string): boolean {
  return bracket.some(
    ({ match: m }) => m.status === "finished" && m.winner !== null && m.winner !== teamId && (m.teamA === teamId || m.teamB === teamId),
  );
}

/** Statut d'un choix et points gagnés (un point n'est gagné que si le choix est le vainqueur réel de CE match). */
export function pickOutcome(bracket: readonly PredictionMatch[], picks: Picks, matchId: string): { status: PickStatus; points: number } {
  const p = bracket.find((x) => x.match.id === matchId);
  const pick = picks[matchId];
  if (!p || !pick) return { status: "upcoming", points: 0 };
  const m = p.match;
  if (m.status === "finished" && m.winner) {
    return m.winner === pick ? { status: "won", points: predictionPoints(m.phase) } : { status: "lost", points: 0 };
  }
  if (eliminated(bracket, pick)) return { status: "lost", points: 0 };
  return { status: m.status === "in_progress" ? "live" : "upcoming", points: 0 };
}

export type PredictionScore = {
  points: number;
  /** Bons vainqueurs */
  won: number;
  /** Matchs joués (choix décidés) */
  decided: number;
  /** Bon vainqueur final (finale jouée) */
  championOk: boolean;
  /** Vainqueur choisi encore en lice (null si la finale est jouée) */
  championAlive: boolean | null;
};

/** Points d'un pronostic (même calcul que `prediction_leaderboard` en base). */
export function scorePrediction(bracket: readonly PredictionMatch[], picks: Picks): PredictionScore {
  let points = 0;
  let won = 0;
  let decided = 0;
  for (const { match: m } of bracket) {
    if (m.status !== "finished" || !m.winner) continue;
    decided++;
    if (picks[m.id] === m.winner) {
      won++;
      points += predictionPoints(m.phase);
    }
  }
  const final = bracket[bracket.length - 1]?.match;
  const champion = predictedChampion(bracket, picks);
  const finalPlayed = !!final && final.status === "finished" && !!final.winner;
  return {
    points,
    won,
    decided,
    championOk: finalPlayed && champion === final.winner,
    championAlive: finalPlayed || !champion ? null : !eliminated(bracket, champion),
  };
}

/* ---------- Classement ---------- */

export type RankableEntry = { points: number; championOk: boolean; submittedAt: string };

/**
 * Classement : points, puis bon vainqueur final, puis pronostic validé le plus tôt (même ordre que
 * `prediction_leaderboard` en base). Rang 1, 2, 3… sans ex æquo.
 */
export function rankPredictions<T extends RankableEntry>(entries: readonly T[]): (T & { rank: number })[] {
  return [...entries]
    .sort((a, b) => b.points - a.points || Number(b.championOk) - Number(a.championOk) || Date.parse(a.submittedAt) - Date.parse(b.submittedAt))
    .map((e, i) => ({ ...e, rank: i + 1 }));
}

/** Lignes du classement à montrer : les premiers, plus sa propre ligne si elle est plus bas. */
export function leaderboardPreview<T extends { rank: number; me: boolean }>(rows: readonly T[], top = PREDICTION_TOP): T[] {
  const head = rows.slice(0, top);
  const mine = rows.find((r) => r.me && r.rank > top);
  return mine ? [...head, mine] : head;
}

/** Nom public d'un pronostiqueur : prénom + initiale du nom (« Léa Martin » → « Léa M. »), d'après le nom affiché. */
export function shortPersonName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0];
  const last = parts[parts.length - 1];
  return `${parts[0]} ${last.charAt(0).toLocaleUpperCase("fr")}.`;
}

/** Tableaux qui peuvent ouvrir des pronostics : équipes publiques (noms affichés aux visiteurs). */
export function predictionEligibleDraws<D extends { id: string; teamsPublic: boolean }>(draws: readonly D[]): D[] {
  return draws.filter((d) => d.teamsPublic);
}
