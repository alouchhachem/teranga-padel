/**
 * Planning des matchs (lot 3) : heures locales du tournoi, conflits, placement automatique et retard.
 *
 * Logique pure, partagée par le web et le mobile. Les heures se manipulent en « minutes depuis minuit »
 * d'un jour ISO (`2026-11-14`, 17:15 → 1035), à l'heure du tournoi (Africa/Dakar). La base stocke
 * `starts_at` (timestamptz) : `isoFromLocal` / `localFromIso` font la conversion.
 */
import { addDays, daysBetween, parseIsoDate } from "./dates";
import { DRAW_PHASES, type DrawPhase } from "./draws";
import type { MatchSource } from "./generation";
import type { CoreI18n } from "./i18n";
import { TOURNAMENT_TIME_ZONE } from "./registration";

/* ---------- Heures ---------- */

export const DAY_MINUTES = 24 * 60;
/** Pas des lignes de la frise (30 min) et pas de saisie de l'heure de début (5 min). */
export const PLANNING_ROW_MINUTES = 30;
export const PLANNING_STEP_MINUTES = 5;

/** 1035 → « 17:15 » (au-delà de minuit : « 24:30 »). Voir aussi `timeToMinutes` (dates.ts). */
export function minutesToTime(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Arrondi au pas supérieur (5 min par défaut). */
export function roundUp(minutes: number, step = PLANNING_STEP_MINUTES): number {
  return Math.ceil(minutes / step) * step;
}

/** « 1 h 30 », « 45 min » (durées) : renvoie les heures et minutes pour un message ICU. */
export function durationParts(minutes: number): { hours: number; minutes: number } {
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

const zonedFormats = new Map<string, Intl.DateTimeFormat>();

/** Date, heure et minute d'un instant dans le fuseau du tournoi. */
export function zonedParts(date: Date, timeZone = TOURNAMENT_TIME_ZONE): { year: number; month: number; day: number; hour: number; minute: number } {
  let format = zonedFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    zonedFormats.set(timeZone, format);
  }
  const out: Record<string, number> = {};
  for (const p of format.formatToParts(date)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return { year: out.year, month: out.month, day: out.day, hour: out.hour === 24 ? 0 : out.hour, minute: out.minute };
}

/** Instant ISO → jour et minutes à l'heure du tournoi. */
export function localFromIso(iso: string, timeZone = TOURNAMENT_TIME_ZONE): { day: string; minutes: number } {
  const p = zonedParts(new Date(iso), timeZone);
  const day = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  return { day, minutes: p.hour * 60 + p.minute };
}

/** Jour + minutes (heure du tournoi) → instant ISO (UTC). */
export function isoFromLocal(day: string, minutes: number, timeZone = TOURNAMENT_TIME_ZONE): string {
  const base = parseIsoDate(day).getTime() + minutes * 60_000;
  // Décalage du fuseau à cet instant (deux passes : changement d'heure).
  let guess = base;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess = base - (asUtc - guess);
  }
  return new Date(guess).toISOString();
}

/** Maintenant, à l'heure du tournoi. */
export function nowLocal(now = new Date()): { day: string; minutes: number } {
  return localFromIso(now.toISOString());
}

/** Minute absolue (sans fuseau) d'un jour + minutes : sert à comparer des horaires de jours différents. */
export function absoluteMinutes(day: string, minutes: number): number {
  return Math.round(parseIsoDate(day).getTime() / 60_000) + minutes;
}

/* ---------- Données du planning ---------- */

export type Bracket = "main" | "consolation";
export type MatchStatus = "scheduled" | "in_progress" | "finished" | "cancelled";

/** Place d'un match : terrain, jour, heure de début (minutes) ; durée effective. */
export type Placement = { courtId: string; day: string; start: number };

export type PlanningMatch = {
  id: string;
  drawId: string;
  number: number;
  phase: DrawPhase;
  bracket: Bracket;
  poolId: string | null;
  round: number | null;
  slot: number;
  teamA: string | null;
  teamB: string | null;
  sourceA: MatchSource | null;
  sourceB: MatchSource | null;
  status: MatchStatus;
  /** null : non planifié */
  placement: Placement | null;
  /** Durée personnalisée (null : durée standard du tableau) */
  customDuration: number | null;
};

export type PlanningDraw = { id: string; startsOn: string; endsOn: string; matchMinutes: number };
export type PlanningDay = { day: string; first: number; last: number };
export type PlanningPool = { id: string; drawId: string; position: number };

export type PlanningContext = {
  courts: readonly { id: string }[];
  days: readonly PlanningDay[];
  draws: readonly PlanningDraw[];
  pools: readonly PlanningPool[];
  matches: readonly PlanningMatch[];
};

/** Durée effective d'un match : personnalisée, sinon la durée standard de son tableau. */
export function matchDuration(ctx: Pick<PlanningContext, "draws">, match: Pick<PlanningMatch, "drawId" | "customDuration">): number {
  if (match.customDuration) return match.customDuration;
  return ctx.draws.find((d) => d.id === match.drawId)?.matchMinutes ?? 60;
}

/**
 * Matchs dont dépend un match de phase finale (il doit commencer après leur fin) :
 * - « Vainqueur / Perdant de … » : ce match ;
 * - « 1er poule A » : les matchs de la poule A ;
 * - « Meilleur 2e », « Non qualifié n°… » : tous les matchs de poule du tableau.
 */
export function matchDependencies(ctx: Pick<PlanningContext, "matches" | "pools">, match: PlanningMatch): string[] {
  const out = new Set<string>();
  for (const source of [match.sourceA, match.sourceB]) {
    if (!source) continue;
    if (source.type === "winner" || source.type === "loser") {
      const bracket: Bracket = source.type === "loser" ? "main" : match.bracket;
      const dep = ctx.matches.find((m) => m.drawId === match.drawId && m.bracket === bracket && m.phase === source.phase && m.slot === source.slot && !m.poolId);
      if (dep) out.add(dep.id);
    } else if (source.type === "pool_rank") {
      const pool = ctx.pools.find((p) => p.drawId === match.drawId && p.position === source.pool);
      for (const m of ctx.matches) if (pool && m.poolId === pool.id) out.add(m.id);
    } else {
      for (const m of ctx.matches) if (m.drawId === match.drawId && m.poolId) out.add(m.id);
    }
  }
  return [...out];
}

/* ---------- Conflits ---------- */

/**
 * Conflit d'un match placé :
 * - `court` : le terrain est déjà occupé par `other` ;
 * - `team` : `team` joue déjà `other` au même moment ;
 * - `hours` : en dehors de la plage horaire du jour (avant le premier match ou après le dernier) ;
 * - `day` : jour en dehors du tournoi ou de la période du tableau ;
 * - `dependency` : commence avant la fin de `other`, dont il attend le résultat.
 */
export type Conflict =
  | { type: "court"; other: string }
  | { type: "team"; other: string; team: string }
  | { type: "hours" }
  | { type: "day" }
  | { type: "dependency"; other: string };

type Slot = { id: string; courtId: string; day: string; start: number; end: number; abs: number; absEnd: number; teams: string[] };

function slotOf(ctx: Pick<PlanningContext, "draws">, match: PlanningMatch, placement: Placement | null, duration?: number): Slot | null {
  if (!placement) return null;
  const d = duration ?? matchDuration(ctx, match);
  const abs = absoluteMinutes(placement.day, placement.start);
  return {
    id: match.id,
    courtId: placement.courtId,
    day: placement.day,
    start: placement.start,
    end: placement.start + d,
    abs,
    absEnd: abs + d,
    teams: [match.teamA, match.teamB].filter((t): t is string => !!t),
  };
}

const overlaps = (a: Slot, b: Slot) => a.abs < b.absEnd && b.abs < a.absEnd;

/** Conflits d'un match à une place donnée (dialogue de placement), les autres matchs restant où ils sont. */
export function placementConflicts(
  ctx: PlanningContext,
  matchId: string,
  placement: Placement,
  duration?: number,
  /** Places modifiées des autres matchs (aperçu d'un retard, d'un placement automatique). */
  overrides?: ReadonlyMap<string, Placement | null>,
): Conflict[] {
  const match = ctx.matches.find((m) => m.id === matchId);
  if (!match) return [];
  const place = (m: PlanningMatch) => (overrides?.has(m.id) ? (overrides.get(m.id) ?? null) : m.placement);
  const self = slotOf(ctx, match, placement, duration);
  if (!self) return [];
  const conflicts: Conflict[] = [];
  const day = ctx.days.find((d) => d.day === placement.day);
  const draw = ctx.draws.find((d) => d.id === match.drawId);
  if (!day || (draw && (placement.day < draw.startsOn || placement.day > draw.endsOn))) conflicts.push({ type: "day" });
  else if (placement.start < day.first || placement.start > day.last) conflicts.push({ type: "hours" });

  for (const other of ctx.matches) {
    if (other.id === match.id || other.status === "cancelled") continue;
    const slot = slotOf(ctx, other, place(other));
    if (!slot || !overlaps(self, slot)) continue;
    if (slot.courtId === self.courtId) conflicts.push({ type: "court", other: other.id });
    const shared = self.teams.find((t) => slot.teams.includes(t));
    if (shared) conflicts.push({ type: "team", other: other.id, team: shared });
  }
  if (match.phase !== "poules") {
    for (const depId of matchDependencies(ctx, match)) {
      const dep = ctx.matches.find((m) => m.id === depId);
      const slot = dep ? slotOf(ctx, dep, place(dep)) : null;
      if (slot && self.abs < slot.absEnd) conflicts.push({ type: "dependency", other: depId });
    }
  }
  return conflicts;
}

/** Conflits de tous les matchs placés (non annulés). */
export function planningConflicts(ctx: PlanningContext, overrides?: ReadonlyMap<string, Placement | null>): Map<string, Conflict[]> {
  const out = new Map<string, Conflict[]>();
  for (const m of ctx.matches) {
    const placement = overrides?.has(m.id) ? (overrides.get(m.id) ?? null) : m.placement;
    if (!placement || m.status === "cancelled") continue;
    const list = placementConflicts(ctx, m.id, placement, undefined, overrides);
    if (list.length) out.set(m.id, list);
  }
  return out;
}

const conflictKey = (matchId: string, c: Conflict) => `${matchId}|${c.type}|${"other" in c ? c.other : ""}`;

/** Conflits présents dans `after` et absents de `before` (aperçu d'un retard). */
export function newConflicts(before: Map<string, Conflict[]>, after: Map<string, Conflict[]>): Map<string, Conflict[]> {
  const known = new Set<string>();
  for (const [id, list] of before) for (const c of list) known.add(conflictKey(id, c));
  const out = new Map<string, Conflict[]>();
  for (const [id, list] of after) {
    const fresh = list.filter((c) => !known.has(conflictKey(id, c)));
    if (fresh.length) out.set(id, fresh);
  }
  return out;
}

/**
 * Libellé d'un conflit : « Court 2 est occupé de 14:00 à 15:00 », « Martin / Roux joue déjà… ».
 * `describe` donne, pour un autre match, son terrain et son horaire ; `teamName` le nom d'une équipe.
 */
export function conflictLabel(
  i18n: CoreI18n,
  conflict: Conflict,
  helpers: {
    other: (id: string) => { court: string; start: string; end: string; number: number } | null;
    teamName: (id: string) => string;
    day?: { first: string; last: string } | null;
  },
): string {
  const { t } = i18n;
  switch (conflict.type) {
    case "court": {
      const o = helpers.other(conflict.other);
      return t("core.conflicts.court", { court: o?.court ?? "", start: o?.start ?? "", end: o?.end ?? "" });
    }
    case "team": {
      const o = helpers.other(conflict.other);
      return t("core.conflicts.team", { team: helpers.teamName(conflict.team), start: o?.start ?? "", end: o?.end ?? "" });
    }
    case "hours":
      return t("core.conflicts.hours", { first: helpers.day?.first ?? "", last: helpers.day?.last ?? "" });
    case "day":
      return t("core.conflicts.day");
    case "dependency": {
      const o = helpers.other(conflict.other);
      return t("core.conflicts.dependency", { number: o?.number ?? 0, end: o?.end ?? "" });
    }
  }
}

/* ---------- Placement automatique ---------- */

export type AutoScheduleScope = { drawId?: string | null; phase?: DrawPhase | null; bracket?: Bracket | null };
export type AutoScheduleOptions = {
  scope?: AutoScheduleScope;
  /** Tout replanifier : les matchs non commencés du périmètre sont retirés puis replacés. */
  replanAll?: boolean;
  /** Ne rien placer avant ce moment (ex. maintenant, pendant le tournoi). */
  notBefore?: { day: string; minutes: number } | null;
};
export type AutoScheduleResult = {
  placements: { matchId: string; placement: Placement }[];
  /** Matchs sans place libre (plages horaires pleines) */
  unplaced: string[];
};

export function inScope(match: PlanningMatch, scope: AutoScheduleScope | undefined): boolean {
  if (!scope) return true;
  if (scope.drawId && match.drawId !== scope.drawId) return false;
  if (scope.phase && match.phase !== scope.phase) return false;
  if (scope.bracket && match.bracket !== scope.bracket) return false;
  return true;
}

/**
 * Placement automatique (V1) : remplit les terrains dans l'ordre, au plus tôt.
 * - ordre : journées de poule (journée 1 de chaque tableau, en alternant les poules dans l'ordre des numéros),
 *   puis tours de phase finale (barrages, 32es… finale ; la consolante après le tour principal de même rang) ;
 * - un match de phase finale commence après la fin prévue des matchs dont il dépend ;
 * - plage horaire du jour (premier / dernier début de match) et période du tableau respectées ;
 * - une équipe connue ne joue pas deux matchs en même temps (pas de temps de repos minimum) ;
 * - les matchs déjà placés ne bougent pas (sauf `replanAll`, qui ne touche jamais un match commencé).
 */
export function autoSchedule(ctx: PlanningContext, options: AutoScheduleOptions = {}): AutoScheduleResult {
  const movable = (m: PlanningMatch) => m.status === "scheduled" && inScope(m, options.scope) && (!m.placement || options.replanAll);
  const todo = ctx.matches.filter(movable);
  const fixed = ctx.matches.filter((m) => !todo.includes(m) && m.placement && m.status !== "cancelled");
  const drawOrder = new Map([...ctx.draws].sort((a, b) => a.startsOn.localeCompare(b.startsOn)).map((d, i) => [d.id, i]));
  const phaseIndex = (p: DrawPhase) => DRAW_PHASES.indexOf(p);
  const key = (m: PlanningMatch): number[] =>
    m.phase === "poules"
      ? [0, m.round ?? 0, drawOrder.get(m.drawId) ?? 0, m.number]
      : [1, phaseIndex(m.phase), m.bracket === "main" ? 0 : 1, drawOrder.get(m.drawId) ?? 0, m.number];
  todo.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) if ((ka[i] ?? 0) !== (kb[i] ?? 0)) return (ka[i] ?? 0) - (kb[i] ?? 0);
    return 0;
  });

  // Occupation : par terrain et par équipe (intervalles en minutes absolues).
  const busyCourt = new Map<string, { abs: number; absEnd: number }[]>();
  const busyTeam = new Map<string, { abs: number; absEnd: number }[]>();
  const ends = new Map<string, number>();
  const occupy = (slot: Slot) => {
    (busyCourt.get(slot.courtId) ?? busyCourt.set(slot.courtId, []).get(slot.courtId)!).push(slot);
    for (const t of slot.teams) (busyTeam.get(t) ?? busyTeam.set(t, []).get(t)!).push(slot);
    ends.set(slot.id, slot.absEnd);
  };
  for (const m of fixed) {
    const slot = slotOf(ctx, m, m.placement);
    if (slot) occupy(slot);
  }

  const days = [...ctx.days].sort((a, b) => a.day.localeCompare(b.day));
  const courts = ctx.courts.map((c) => c.id);
  const notBefore = options.notBefore ? absoluteMinutes(options.notBefore.day, options.notBefore.minutes) : -Infinity;
  const placements: AutoScheduleResult["placements"] = [];
  const unplaced: string[] = [];

  for (const match of todo) {
    const draw = ctx.draws.find((d) => d.id === match.drawId);
    const duration = matchDuration(ctx, match);
    const teams = [match.teamA, match.teamB].filter((t): t is string => !!t);
    let after = notBefore;
    if (match.phase !== "poules") {
      for (const dep of matchDependencies(ctx, match)) after = Math.max(after, ends.get(dep) ?? -Infinity);
    }
    let best: { placement: Placement; abs: number } | null = null;
    for (const day of days) {
      if (draw && (day.day < draw.startsOn || day.day > draw.endsOn)) continue;
      const dayAbs = absoluteMinutes(day.day, 0);
      if (dayAbs + day.last < after) continue;
      const lower = Math.max(day.first, Number.isFinite(after) ? after - dayAbs : day.first);
      for (const court of courts) {
        let start = roundUp(lower);
        while (start <= day.last) {
          const abs = dayAbs + start;
          const absEnd = abs + duration;
          const clash = [...(busyCourt.get(court) ?? []), ...teams.flatMap((t) => busyTeam.get(t) ?? [])].find((s) => abs < s.absEnd && s.abs < absEnd);
          if (!clash) break;
          start = roundUp(clash.absEnd - dayAbs);
        }
        if (start <= day.last && (!best || dayAbs + start < best.abs)) best = { placement: { courtId: court, day: day.day, start }, abs: dayAbs + start };
      }
      if (best) break;
    }
    if (!best) {
      unplaced.push(match.id);
      continue;
    }
    placements.push({ matchId: match.id, placement: best.placement });
    occupy(slotOf(ctx, match, best.placement, duration)!);
  }
  return { placements, unplaced };
}

/* ---------- Retard ---------- */

export type DelayOptions = {
  day: string;
  /** Heure à partir de laquelle les matchs sont décalés (minutes) */
  from: number;
  /** Décalage en minutes (positif : retard ; négatif : avance) */
  minutes: number;
  /** Un terrain ; null : tout le tournoi */
  courtId: string | null;
};

/**
 * Retard en un clic : décale de `minutes` les matchs non commencés du jour, à partir de `from`,
 * sur un terrain ou partout. Renvoie les nouvelles places et les conflits créés par le décalage.
 */
export function delayPlan(ctx: PlanningContext, options: DelayOptions): { moved: { matchId: string; placement: Placement }[]; created: Map<string, Conflict[]> } {
  const moved: { matchId: string; placement: Placement }[] = [];
  for (const m of ctx.matches) {
    const p = m.placement;
    if (!p || m.status !== "scheduled" || p.day !== options.day || p.start < options.from) continue;
    if (options.courtId && p.courtId !== options.courtId) continue;
    const start = p.start + options.minutes;
    // Un décalage qui passe minuit change de jour.
    const shift = Math.floor(start / DAY_MINUTES);
    moved.push({ matchId: m.id, placement: { ...p, day: shift ? addDays(p.day, shift) : p.day, start: start - shift * DAY_MINUTES } });
  }
  const overrides = new Map(moved.map((x) => [x.matchId, x.placement] as const));
  const created = newConflicts(planningConflicts(ctx), planningConflicts(ctx, overrides));
  return { moved, created };
}

/* ---------- Jours ---------- */

/**
 * Jour affiché par défaut (planning, matchs du jour) : aujourd'hui s'il fait partie du tournoi,
 * sinon le prochain jour à venir, sinon le dernier jour.
 */
export function defaultPlanningDay(days: readonly string[], today: string): string | null {
  if (!days.length) return null;
  const sorted = [...days].sort();
  if (sorted.includes(today)) return today;
  return sorted.find((d) => d > today) ?? sorted[sorted.length - 1];
}

/** Lignes de la frise d'un jour : de l'heure ronde avant le premier match à la fin du dernier. */
export function planningRows(day: PlanningDay, lastDuration: number): number[] {
  const start = Math.floor(day.first / 60) * 60;
  const end = Math.max(day.last + lastDuration, day.first + 60);
  const rows: number[] = [];
  for (let t = start; t < end; t += PLANNING_ROW_MINUTES) rows.push(t);
  return rows;
}

/**
 * Voies d'affichage des matchs d'un même terrain qui se chevauchent (conflit) : chacun reçoit une voie
 * (`lane`) parmi `lanes`, pour être dessiné côte à côte au lieu d'être superposé.
 */
export function layoutLanes(items: readonly { id: string; start: number; end: number }[]): Map<string, { lane: number; lanes: number }> {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const out = new Map<string, { lane: number; lanes: number }>();
  let group: { id: string; lane: number }[] = [];
  let groupEnd = -Infinity;
  let laneEnds: number[] = [];
  const flush = () => {
    const lanes = Math.max(1, laneEnds.length);
    for (const g of group) out.set(g.id, { lane: g.lane, lanes });
    group = [];
    laneEnds = [];
  };
  for (const item of sorted) {
    if (item.start >= groupEnd) {
      flush();
      groupEnd = -Infinity;
    }
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane < 0) lane = laneEnds.push(item.end) - 1;
    else laneEnds[lane] = item.end;
    group.push({ id: item.id, lane });
    groupEnd = Math.max(groupEnd, item.end);
  }
  flush();
  return out;
}

/** Pixels par minute de la frise : au moins `minRow` px pour 30 min et `minBlock` px pour le match le plus court. */
export function planningScale(shortest: number, minRow = 32, minBlock = 46): number {
  return Math.max(minRow / PLANNING_ROW_MINUTES, minBlock / Math.max(5, shortest));
}

/** Jours entre deux dates incluses, triés (raccourci pour les écrans). */
export function daysRange(from: string, to: string): string[] {
  const n = daysBetween(from, to);
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(from, i));
}
