/**
 * Vue d'ensemble d'un tournoi pour le back-office (planning, matchs et scores, tableau de bord) :
 * tous les matchs de tous les tableaux, avec leurs places, scores et propositions des joueurs.
 * `@tournois/supabase` (getTournamentBoard) charge ces données ; ce module en tire les écrans.
 */
import { daysBetween } from "./dates";
import { DRAW_PHASES, type DrawKind, type DrawPhase } from "./draws";
import { knockoutMatchLabel, poolLabel, shortTeamName, sourceLabel, type ConsolationMode, type MatchSource } from "./generation";
import type { CoreI18n } from "./i18n";
import {
  absoluteMinutes,
  matchDuration,
  minutesToTime,
  planningConflicts,
  type Bracket,
  type Conflict,
  type MatchStatus,
  type PlanningContext,
  type PlanningDay,
} from "./planning";
import type { ScoreFormat } from "./score-formats";
import type { MatchFinish, MatchScore } from "./scores";
import type { SportId } from "./sports";
import { standingRulesOf, type StandingRules } from "./standing-rules";
import { consolationChampion, drawChampion, drawStandings, type ResultMatch } from "./standings";

export type BoardTeam = {
  id: string;
  drawId: string;
  name: string | null;
  players: { fullName: string }[];
  /** Tête de série (1 = la plus forte) */
  ts: number;
  registeredBy: string | null;
};

export type ScoreReport = {
  teamId: string;
  status: "pending" | "disputed";
  score: MatchScore | null;
  finish: MatchFinish;
  winner: string | null;
};

export type BoardMatch = ResultMatch & {
  drawId: string;
  number: number;
  round: number | null;
  courtId: string | null;
  /** Jour et heure de début (heure du tournoi) ; null si non planifié */
  day: string | null;
  start: number | null;
  customDuration: number | null;
  startedAt: string | null;
  /** Enregistrement du score (durée du match avec `startedAt`, visuels à partager) ; absent de l'écran public */
  scoredAt?: string | null;
  report: ScoreReport | null;
};

export type BoardDraw = {
  id: string;
  name: string;
  kind: DrawKind;
  startsOn: string;
  endsOn: string;
  matchMinutes: number;
  poolCount: number;
  qualifiedCount: number;
  /** Barème et départage du classement des poules */
  points: StandingRules;
  consolation: ConsolationMode;
  formats: Partial<Record<DrawPhase, ScoreFormat>>;
  consolationFormats: Partial<Record<DrawPhase, ScoreFormat>>;
  /** Point en or (tennis, padel) : à 40-40, le point suivant gagne le jeu (LIVE scoring) */
  goldenPoint?: boolean;
};

export type TournamentBoard = {
  tournament: {
    id: string;
    name: string;
    sport: SportId;
    startsOn: string;
    endsOn: string;
    playerScoreEntry: boolean;
  };
  courts: { id: string; name: string }[];
  days: PlanningDay[];
  draws: BoardDraw[];
  pools: { id: string; drawId: string; position: number; teamIds: string[] }[];
  teams: BoardTeam[];
  matches: BoardMatch[];
};

/** Couleurs des tableaux dans le planning (texte clair posé dessus), dans l'ordre des tableaux. */
export const DRAW_COLORS = ["#0F6B3A", "#8A3B12", "#1F4E8C", "#6B3FA0", "#9C2F5B", "#2F6F73", "#7A5A00", "#3B4A5A"] as const;

export function drawColor(board: Pick<TournamentBoard, "draws">, drawId: string): string {
  const i = board.draws.findIndex((d) => d.id === drawId);
  return DRAW_COLORS[(i < 0 ? 0 : i) % DRAW_COLORS.length];
}

/** Contexte du planning (conflits, placement automatique, retard). */
export function boardPlanning(board: TournamentBoard): PlanningContext {
  return {
    courts: board.courts,
    days: board.days,
    draws: board.draws.map((d) => ({ id: d.id, startsOn: d.startsOn, endsOn: d.endsOn, matchMinutes: d.matchMinutes })),
    pools: board.pools,
    matches: board.matches.map((m) => ({
      ...m,
      placement: m.courtId && m.day !== null && m.start !== null ? { courtId: m.courtId, day: m.day, start: m.start } : null,
    })),
  };
}

/** Format de score du match (celui de sa phase, dans son tableau). */
export function matchFormat(board: TournamentBoard, match: Pick<BoardMatch, "drawId" | "bracket" | "phase">): ScoreFormat | null {
  const draw = board.draws.find((d) => d.id === match.drawId);
  if (!draw) return null;
  return (match.bracket === "consolation" ? draw.consolationFormats[match.phase] : draw.formats[match.phase]) ?? draw.formats[match.phase] ?? null;
}

/** Nom court d'une équipe (« Martin / Roux », nom de l'équipe). */
export function boardTeamName(i18n: CoreI18n, board: TournamentBoard, teamId: string | null): string {
  const team = teamId ? board.teams.find((t) => t.id === teamId) : null;
  return team ? shortTeamName(i18n, team) : i18n.t("core.team.unnamed");
}

/** Les deux côtés d'un match : équipe connue, ou place à remplir (« 1er poule A »). */
export function matchSides(i18n: CoreI18n, board: TournamentBoard, match: Pick<BoardMatch, "teamA" | "teamB" | "sourceA" | "sourceB">): {
  a: { text: string; place: boolean };
  b: { text: string; place: boolean };
} {
  const side = (team: string | null, source: MatchSource | null) =>
    team ? { text: boardTeamName(i18n, board, team), place: false } : { text: source ? sourceLabel(i18n, source) : i18n.t("core.team.toBeDetermined"), place: true };
  return { a: side(match.teamA, match.sourceA), b: side(match.teamB, match.sourceB) };
}

/** Phase du match : « Poule B », « Quart de finale 2 », « Consolante · Finale ». */
export function matchStage(i18n: CoreI18n, board: TournamentBoard, match: Pick<BoardMatch, "poolId" | "phase" | "slot" | "bracket">): string {
  if (match.poolId) {
    const pool = board.pools.find((p) => p.id === match.poolId);
    return pool ? poolLabel(i18n, pool.position) : i18n.t("core.phases.poules");
  }
  return knockoutMatchLabel(i18n, match.phase, match.slot, match.bracket);
}

/** Horaire « 14:00 – 15:20 » d'un match planifié. */
export function matchTimeRange(board: TournamentBoard, match: BoardMatch): { start: string; end: string } | null {
  if (match.start === null) return null;
  const duration = matchDuration(boardPlanning(board), match);
  return { start: minutesToTime(match.start), end: minutesToTime(match.start + duration) };
}

/** Fin prévue (minute absolue) d'un match planifié. */
export function matchEndAbsolute(board: TournamentBoard, match: BoardMatch): number | null {
  if (match.day === null || match.start === null) return null;
  const draw = board.draws.find((d) => d.id === match.drawId);
  return absoluteMinutes(match.day, match.start) + (match.customDuration ?? draw?.matchMinutes ?? 60);
}

/* ---------- Matchs du jour ---------- */

export type MatchFilter = "all" | "live" | "upcoming" | "finished";

export function matchFilterOf(match: Pick<BoardMatch, "status">): Exclude<MatchFilter, "all"> {
  if (match.status === "in_progress") return "live";
  if (match.status === "finished" || match.status === "cancelled") return "finished";
  return "upcoming";
}

/**
 * Matchs d'un jour, dans l'ordre d'affichage : en cours d'abord, puis par heure et par terrain.
 * Avec les compteurs des filtres (Tous / En cours / À venir / Terminés).
 */
export function dayMatches(board: TournamentBoard, day: string): { matches: BoardMatch[]; counts: Record<MatchFilter, number> } {
  const courtIndex = new Map(board.courts.map((c, i) => [c.id, i]));
  const list = board.matches
    .filter((m) => m.day === day && m.status !== "cancelled")
    .sort(
      (a, b) =>
        (a.status === "in_progress" ? 0 : 1) - (b.status === "in_progress" ? 0 : 1) ||
        (a.start ?? 0) - (b.start ?? 0) ||
        (courtIndex.get(a.courtId ?? "") ?? 0) - (courtIndex.get(b.courtId ?? "") ?? 0),
    );
  const counts: Record<MatchFilter, number> = { all: list.length, live: 0, upcoming: 0, finished: 0 };
  for (const m of list) counts[matchFilterOf(m)]++;
  return { matches: list, counts };
}

/** Matchs joués et total d'un jour (puces des jours : « 3/14 »). */
export function dayProgress(board: TournamentBoard, day: string): { done: number; total: number } {
  const list = board.matches.filter((m) => m.day === day && m.status !== "cancelled");
  return { done: list.filter((m) => m.status === "finished").length, total: list.length };
}

/** Matchs non planifiés, dans l'ordre des tableaux puis des numéros. */
export function unscheduledMatches(board: TournamentBoard): BoardMatch[] {
  const drawIndex = new Map(board.draws.map((d, i) => [d.id, i]));
  return board.matches
    .filter((m) => (m.day === null || !m.courtId) && m.status !== "cancelled")
    .sort((a, b) => (drawIndex.get(a.drawId) ?? 0) - (drawIndex.get(b.drawId) ?? 0) || a.number - b.number);
}

/** Phases présentes parmi des matchs (filtre « phase » de la liste à placer). */
export function phasesOf(matches: readonly Pick<BoardMatch, "phase">[]): DrawPhase[] {
  const set = new Set(matches.map((m) => m.phase));
  return DRAW_PHASES.filter((p) => set.has(p));
}

/** Recherche « joueur » : nom de l'équipe ou d'un joueur (sans accents ni casse). */
export function matchMatchesQuery(board: TournamentBoard, match: Pick<BoardMatch, "teamA" | "teamB">, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  return [match.teamA, match.teamB].some((id) => {
    const team = id ? board.teams.find((t) => t.id === id) : null;
    if (!team) return false;
    return [team.name ?? "", ...team.players.map((p) => p.fullName)].some((text) => normalize(text).includes(q));
  });
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/* ---------- À traiter ---------- */

export type TodoItem =
  | { type: "conflict"; match: BoardMatch; conflicts: Conflict[] }
  | { type: "missingScore"; match: BoardMatch }
  | { type: "report"; match: BoardMatch; report: ScoreReport };

/**
 * « À traiter » : matchs en conflit (placés malgré tout), scores manquants des matchs dont l'heure de fin
 * est passée, scores proposés par les joueurs non confirmés ou contestés.
 */
export function boardTodo(board: TournamentBoard, now: { day: string; minutes: number }): TodoItem[] {
  const items: TodoItem[] = [];
  const conflicts = planningConflicts(boardPlanning(board));
  const byId = new Map(board.matches.map((m) => [m.id, m]));
  for (const [id, list] of conflicts) {
    const match = byId.get(id);
    if (match && match.status !== "finished") items.push({ type: "conflict", match, conflicts: list });
  }
  const nowAbs = absoluteMinutes(now.day, now.minutes);
  for (const m of board.matches) {
    if (m.report) items.push({ type: "report", match: m, report: m.report });
    const end = matchEndAbsolute(board, m);
    if (end !== null && end <= nowAbs && m.teamA && m.teamB && m.status !== "finished" && m.status !== "cancelled" && !m.report) items.push({ type: "missingScore", match: m });
  }
  return items;
}

/* ---------- Terrains et vainqueurs ---------- */

/** Match en cours (ou prévu maintenant) sur chaque terrain, et le suivant. */
export function courtNow(board: TournamentBoard, now: { day: string; minutes: number }): Map<string, { current: BoardMatch | null; next: BoardMatch | null }> {
  const out = new Map<string, { current: BoardMatch | null; next: BoardMatch | null }>();
  const nowAbs = absoluteMinutes(now.day, now.minutes);
  for (const court of board.courts) {
    const list = board.matches
      .filter((m) => m.courtId === court.id && m.day !== null && m.start !== null && m.status !== "cancelled")
      .sort((a, b) => absoluteMinutes(a.day!, a.start!) - absoluteMinutes(b.day!, b.start!));
    const current =
      list.find((m) => m.status === "in_progress") ??
      list.find((m) => m.status === "scheduled" && absoluteMinutes(m.day!, m.start!) <= nowAbs && (matchEndAbsolute(board, m) ?? 0) > nowAbs) ??
      null;
    const next = list.find((m) => m !== current && m.status === "scheduled" && absoluteMinutes(m.day!, m.start!) > nowAbs) ?? null;
    out.set(court.id, { current, next });
  }
  return out;
}

/** Vainqueur de chaque tableau (finale jouée) et de sa consolante. */
export function boardChampions(board: TournamentBoard): Map<string, { champion: string | null; consolation: string | null }> {
  const out = new Map<string, { champion: string | null; consolation: string | null }>();
  for (const d of board.draws) {
    const list = board.matches.filter((m) => m.drawId === d.id);
    out.set(d.id, { champion: drawChampion(list), consolation: consolationChampion(list) });
  }
  return out;
}

/** Classements des poules d'un tableau. */
export function boardStandings(board: TournamentBoard, drawId: string) {
  const draw = board.draws.find((d) => d.id === drawId);
  const seeds = new Map(board.teams.filter((t) => t.drawId === drawId).map((t) => [t.id, t.ts]));
  return drawStandings(
    board.pools.filter((p) => p.drawId === drawId),
    board.matches.filter((m) => m.drawId === drawId),
    draw?.points ?? standingRulesOf(board.tournament.sport, { win: 3, draw: 1, loss: 0 }, null),
    seeds,
  );
}

/** Le match peut recevoir un score : ses deux équipes sont connues. */
export function canScore(match: Pick<BoardMatch, "teamA" | "teamB">): boolean {
  return !!match.teamA && !!match.teamB;
}

/** Jours du tournoi (ISO), triés. */
export function boardDays(board: TournamentBoard): string[] {
  return [...board.days].map((d) => d.day).sort((a, b) => daysBetween(b, a));
}

