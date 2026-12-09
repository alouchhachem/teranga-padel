/**
 * LIVE scoring (lot 5) : moteur de comptage point par point, partagé par le site, l'app, l'écran TV
 * et les pages publiques.
 *
 * Le match en direct est un **journal d'événements** (point, but, service, chrono, fin de période, tir au
 * but). Le score est **dérivé** du journal de façon déterministe (`liveState`) : annuler = retirer le
 * dernier événement, deux appareils qui ont le même journal affichent le même score. Le journal est stocké
 * tel quel en base (`match_live.events`) ; les fonctions ici sont pures et sans phrase (les écrans
 * traduisent les situations et l'historique).
 *
 * Comptage selon le format de la phase du match :
 * - sets en jeux (tennis, padel) : 0-15-30-40, avantage ou point en or (réglage du tableau), tie-break en
 *   7 points à 2 d'écart à X-X (6-6 par défaut), super tie-break décisif en 10 points, tie-break décisif,
 *   sets à N jeux, nombre de sets gagnants ; service alterné à chaque jeu, tous les 2 points en tie-break ;
 * - super tie-break seul ;
 * - sets en points (volley) : 25 points (set décisif selon le format), 2 points d'écart ; l'équipe qui
 *   gagne l'échange sert ;
 * - chronométré (sports collectifs) : buts / points, périodes et chrono (pause / reprise), prolongation et
 *   tirs au but selon le départage du format (phase finale, ou poule d'un sport sans nul).
 */
import { z } from "zod";
import type { BoardMatch, TournamentBoard } from "./board";
import { matchFormat } from "./board";
import type { ScoreFormat, Tiebreak } from "./score-formats";
import { scoreRows, type MatchScore, type ScoreRow, type SetsScore, type Side } from "./scores";
import { SPORTS, type SportId } from "./sports";

/* ---------- Événements ---------- */

export type LiveEvent =
  /** Équipe au service (début de match, ou correction) */
  | { id: string; at: number; type: "serve"; side: Side }
  /** Point gagné (sets) */
  | { id: string; at: number; type: "point"; side: Side }
  /**
   * But / point marqué (sport chronométré). `points` : valeur (basket 1 à 3, rugby : essai 5,
   * transformation 2, pénalité ou drop 3) ; absent : 1. `try` : essai (rugby).
   */
  | { id: string; at: number; type: "goal"; side: Side; points?: number; try?: boolean }
  /** Chrono : départ / reprise (true) ou pause (false) */
  | { id: string; at: number; type: "clock"; run: boolean }
  /** Fin de la période n° `end` (index dans la suite des périodes jouées, à partir de 0) */
  | { id: string; at: number; type: "period"; end: number }
  /** Tir au but réussi ou manqué */
  | { id: string; at: number; type: "kick"; side: Side; scored: boolean };

export type LiveEventType = LiveEvent["type"];
/** Contenu d'un événement avant d'y ajouter son identifiant et son heure. */
export type LiveEventInput = DistributiveOmit<LiveEvent, "id" | "at">;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const side = z.enum(["a", "b"]);
const id = z.string().min(1).max(64);
const at = z.number().int().min(0);
export const liveEventSchema = z.discriminatedUnion("type", [
  z.object({ id, at, type: z.literal("serve"), side }),
  z.object({ id, at, type: z.literal("point"), side }),
  z.object({ id, at, type: z.literal("goal"), side, points: z.number().int().min(1).max(7).optional(), try: z.boolean().optional() }),
  z.object({ id, at, type: z.literal("clock"), run: z.boolean() }),
  z.object({ id, at, type: z.literal("period"), end: z.number().int().min(0).max(50) }),
  z.object({ id, at, type: z.literal("kick"), side, scored: z.boolean() }),
]) satisfies z.ZodType<LiveEvent>;

/** Journal lu en base : les événements mal formés sont ignorés. */
export function parseLiveEvents(value: unknown): LiveEvent[] {
  if (!Array.isArray(value)) return [];
  const out: LiveEvent[] = [];
  for (const item of value) {
    const parsed = liveEventSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** Nombre maximal d'événements d'un match (garde-fou, vérifié aussi en base). */
export const LIVE_MAX_EVENTS = 3000;

/* ---------- Configuration ---------- */

export type LiveConfig = {
  format: ScoreFormat;
  /** Point en or (format de la phase, sinon réglage du tableau) : à 40-40, le point suivant gagne le jeu. */
  goldenPoint: boolean;
  /** Phase finale (il faut un vainqueur) */
  knockout: boolean;
  /** Le sport permet le match nul en poule */
  allowsDraw: boolean;
};

/** Point en or d'un format : celui du format s'il le précise, sinon le réglage du tableau. */
export function formatGoldenPoint(format: ScoreFormat, drawGoldenPoint: boolean): boolean {
  return format.type === "sets_games" && format.decisivePoint !== undefined ? format.decisivePoint : drawGoldenPoint;
}

/** Configuration du LIVE d'un match du tournoi (format de sa phase, point en or du format ou du tableau). */
export function liveConfig(board: TournamentBoard, match: Pick<BoardMatch, "drawId" | "bracket" | "phase">): LiveConfig | null {
  const format = matchFormat(board, match);
  if (!format) return null;
  const draw = board.draws.find((d) => d.id === match.drawId);
  return {
    format,
    goldenPoint: formatGoldenPoint(format, !!draw?.goldenPoint),
    knockout: match.phase !== "poules",
    allowsDraw: SPORTS[board.tournament.sport].allowsDraw,
  };
}

/** Départage réellement appliqué (mêmes règles que `checkScore`). */
export function effectiveTiebreak(config: Pick<LiveConfig, "format" | "knockout" | "allowsDraw">): Tiebreak {
  const format = config.format;
  if (format.type !== "timed") return "none";
  if (!config.knockout && config.allowsDraw) return "none";
  return config.knockout ? format.tiebreak : format.tiebreak === "none" ? "extra_time" : format.tiebreak;
}

const other = (s: Side): Side => (s === "a" ? "b" : "a");
const idx = (s: Side) => (s === "a" ? 0 : 1);

/* ---------- État dérivé ---------- */

/** Ligne de l'historique (le plus ancien d'abord), rattachée à l'événement qui l'a produite. */
export type LiveHistoryItem =
  | { id: string; at: number; kind: "serve"; side: Side }
  /** Point dans un jeu (`mode: game`, valeurs 0..4 où 4 = avantage), en tie-break, ou en points (volley) */
  | { id: string; at: number; kind: "point"; side: Side; mode: "game" | "tiebreak" | "points"; points: [number, number]; golden?: boolean }
  /** Jeu gagné : jeux du set après le jeu */
  | { id: string; at: number; kind: "game"; side: Side; set: number; games: [number, number] }
  /** Set gagné (jeux ou points du set, points du tie-break éventuel) */
  | { id: string; at: number; kind: "set"; side: Side; set: number; games: [number, number]; tiebreak: [number, number] | null }
  /** Match gagné (sets ou score final) */
  | { id: string; at: number; kind: "match"; side: Side; sets: [number, number] }
  /** But / point (chronométré) avec la minute de jeu, sa valeur (`points`), l'essai éventuel et le score après le but */
  | { id: string; at: number; kind: "goal"; side: Side; minute: LiveMinute; score: [number, number]; points: number; try?: boolean }
  | { id: string; at: number; kind: "periodStart"; segment: LiveSegment }
  | { id: string; at: number; kind: "periodEnd"; segment: LiveSegment; score: [number, number] }
  | { id: string; at: number; kind: "kick"; side: Side; scored: boolean; shootout: [number, number] }
  | { id: string; at: number; kind: "end"; winner: Side | null; score: [number, number] };

/** Minute de jeu d'un but : « 7' », « 45+2' » (`plus`). */
export type LiveMinute = { minute: number; plus: number };

/** Situation du jeu en cours (sets en jeux). */
export type GameSituation = "normal" | "deuce" | "advantage" | "goldenPoint";

export type LiveSetsState = {
  kind: "sets";
  /** Lignes du format (set en jeux, super tie-break…) */
  rows: ScoreRow[];
  setsToWin: number;
  /** Sets terminés : jeux (ou points) et points du tie-break s'il y en a eu un */
  sets: { games: [number, number]; tiebreak: [number, number] | null }[];
  /** Set en cours (1, 2, 3…) */
  set: number;
  /** Mode du set en cours : jeux, tie-break (dans un set en jeux), set en points (super tie-break, volley) */
  mode: "game" | "tiebreak" | "points";
  /** Jeux du set en cours (mode game / tiebreak) */
  games: [number, number];
  /** Points du jeu, du tie-break ou du set en points */
  points: [number, number];
  situation: GameSituation;
  /** Équipe au service (null : pas encore choisie) */
  server: Side | null;
  setsWon: [number, number];
  winner: Side | null;
  finished: boolean;
  /** Nombre de points joués */
  pointCount: number;
  started: boolean;
  history: LiveHistoryItem[];
};

export type LiveSegment = { kind: "regular" | "extra" | "shootout"; /** n° de la période dans son type (1, 2…) */ number: number; minutes: number };

export type LiveTimedState = {
  kind: "timed";
  /** Périodes jouées ou en cours (la dernière est la période en cours) */
  segments: LiveSegment[];
  /** before : pas encore commencé ; running / paused : période en cours ; break : entre deux périodes ;
   *  shootout : séance de tirs au but ; finished : match terminé */
  phase: "before" | "running" | "paused" | "break" | "shootout" | "finished";
  /** Temps de jeu de la période en cours avant `runningSince` (ms) */
  elapsedMs: number;
  /** Début du chrono en cours (ms epoch) ; null si arrêté */
  runningSince: number | null;
  goals: [number, number];
  /** Essais (rugby) */
  tries: [number, number];
  extraTime: boolean;
  shootout: [number, number] | null;
  kicks: [number, number];
  winner: Side | null;
  finished: boolean;
  /** Égalité finale sans départage en phase finale : l'équipe qualifiée est à désigner */
  needsChoice: boolean;
  started: boolean;
  history: LiveHistoryItem[];
};

export type LiveState = LiveSetsState | LiveTimedState;

/** Score dérivé du journal (événements dans l'ordre du journal ; les événements sans effet sont ignorés). */
export function liveState(config: LiveConfig, events: readonly LiveEvent[]): LiveState {
  return config.format.type === "timed" ? timedState(config, events) : setsState(config, events);
}

/* ---------- Sets (tennis, padel, volley) ---------- */

function setsState(config: LiveConfig, events: readonly LiveEvent[]): LiveSetsState {
  const format = config.format;
  const rows = scoreRows(format);
  const setsToWin = format.type === "super_tiebreak" ? 1 : format.type === "timed" ? 1 : format.setsToWin;
  const s: LiveSetsState = {
    kind: "sets",
    rows,
    setsToWin,
    sets: [],
    set: 1,
    mode: rowMode(rows[0]),
    games: [0, 0],
    points: [0, 0],
    situation: "normal",
    server: null,
    setsWon: [0, 0],
    winner: null,
    finished: false,
    pointCount: 0,
    started: false,
    history: [],
  };
  // Premier serveur du tie-break (rotation tous les 2 points) et du set en points (volley).
  let tbFirst: Side | null = null;
  let setFirst: Side | null = null;

  const tiebreakServer = (): Side | null => {
    if (!tbFirst) return null;
    const k = s.points[0] + s.points[1];
    return Math.floor((k + 1) / 2) % 2 === 0 ? tbFirst : other(tbFirst);
  };

  const startSet = () => {
    const row = rows[s.sets.length];
    s.set = s.sets.length + 1;
    s.mode = rowMode(row);
    s.games = [0, 0];
    s.points = [0, 0];
    s.situation = "normal";
    if (s.mode === "points" && row?.kind !== "points") tbFirst = s.server;
    if (row?.kind === "points") setFirst = s.server;
  };

  for (const e of events) {
    if (s.finished) break;
    if (e.type === "serve") {
      s.started = true;
      const row = rows[s.sets.length];
      if (s.mode === "tiebreak" || (s.mode === "points" && row?.kind !== "points")) {
        if (tiebreakServer() !== e.side) tbFirst = tbFirst ? other(tbFirst) : e.side;
        if (s.points[0] + s.points[1] === 0) tbFirst = e.side;
      } else if (row?.kind === "points" && s.points[0] + s.points[1] === 0) {
        setFirst = e.side;
      }
      s.server = e.side;
      s.history.push({ id: e.id, at: e.at, kind: "serve", side: e.side });
      continue;
    }
    if (e.type !== "point") continue;
    s.started = true;
    s.pointCount++;
    const t = e.side;
    const o = other(t);
    const row = rows[s.sets.length];
    if (!row) break;

    if (s.mode === "game") {
      const golden = config.goldenPoint && s.points[0] === 3 && s.points[1] === 3;
      s.points[idx(t)]++;
      const pt = s.points[idx(t)];
      const po = s.points[idx(o)];
      const wonGame = pt >= 4 && (pt - po >= 2 || golden);
      if (!wonGame) {
        if (pt >= 4 && po >= 4) {
          // Égalité après avantage : retour à 40-40.
          s.points = [3, 3];
        }
        s.situation = gameSituation(s.points, config.goldenPoint);
        s.history.push({ id: e.id, at: e.at, kind: "point", side: t, mode: "game", points: [...s.points], golden: golden || undefined });
        continue;
      }
      s.games[idx(t)]++;
      s.points = [0, 0];
      s.situation = "normal";
      if (s.server) s.server = other(s.server);
      const g = s.games;
      const target = row.target;
      const tbAt = row.tiebreakAt ?? target;
      if (g[idx(t)] >= target && g[idx(t)] - g[idx(o)] >= 2) {
        finishSet(s, e, t, [...g], null);
        if (!s.finished) startSet();
      } else if (g[0] === tbAt && g[1] === tbAt) {
        s.history.push({ id: e.id, at: e.at, kind: "game", side: t, set: s.set, games: [...g] });
        s.mode = "tiebreak";
        tbFirst = s.server;
      } else {
        s.history.push({ id: e.id, at: e.at, kind: "game", side: t, set: s.set, games: [...g] });
      }
      continue;
    }

    // Tie-break, set en points (super tie-break, tie-break décisif, volley).
    s.points[idx(t)]++;
    const pt = s.points[idx(t)];
    const po = s.points[idx(o)];
    const target = s.mode === "tiebreak" ? (row.tiebreakPoints ?? 7) : row.target;
    const winByTwo = s.mode === "tiebreak" ? true : row.winByTwo;
    const won = pt >= target && (!winByTwo || pt - po >= 2);
    const volley = row.kind === "points";
    if (!won) {
      if (volley) s.server = t;
      else s.server = tiebreakServer();
      s.history.push({ id: e.id, at: e.at, kind: "point", side: t, mode: s.mode === "tiebreak" ? "tiebreak" : "points", points: [...s.points] });
      continue;
    }
    if (s.mode === "tiebreak") {
      const games: [number, number] = [...s.games];
      games[idx(t)]++;
      const tb: [number, number] = [...s.points];
      // Le set suivant commence par l'équipe qui a reçu en premier dans le tie-break.
      s.server = tbFirst ? other(tbFirst) : s.server;
      finishSet(s, e, t, games, tb);
    } else {
      const points: [number, number] = [...s.points];
      if (volley) s.server = setFirst ? other(setFirst) : t;
      else s.server = tbFirst ? other(tbFirst) : s.server;
      finishSet(s, e, t, points, null);
    }
    if (!s.finished) startSet();
  }
  if (!s.finished && s.mode !== "game") {
    const row = rows[s.sets.length];
    if (row && row.kind !== "points") s.server = tiebreakServer() ?? s.server;
  }
  return s;
}

function rowMode(row: ScoreRow | undefined): LiveSetsState["mode"] {
  return !row || row.kind === "games" ? "game" : "points";
}

function gameSituation(points: [number, number], golden: boolean): GameSituation {
  if (points[0] >= 3 && points[1] >= 3) {
    if (points[0] === points[1]) return golden ? "goldenPoint" : "deuce";
    return "advantage";
  }
  return "normal";
}

function finishSet(s: LiveSetsState, e: LiveEvent, t: Side, games: [number, number], tiebreak: [number, number] | null) {
  s.sets.push({ games, tiebreak });
  s.setsWon[idx(t)]++;
  s.games = [0, 0];
  s.points = [0, 0];
  s.situation = "normal";
  if (s.setsWon[idx(t)] >= s.setsToWin) {
    s.winner = t;
    s.finished = true;
    s.history.push({ id: e.id, at: e.at, kind: "match", side: t, sets: [...s.setsWon] });
  } else {
    s.history.push({ id: e.id, at: e.at, kind: "set", side: t, set: s.sets.length, games, tiebreak });
  }
}

/* ---------- Chronométré (football, handball, basket, rugby) ---------- */

const DEFAULT_EXTRA_MINUTES = 10;

function timedState(config: LiveConfig, events: readonly LiveEvent[]): LiveTimedState {
  const format = config.format as Extract<ScoreFormat, { type: "timed" }>;
  const tiebreak = effectiveTiebreak(config);
  const s: LiveTimedState = {
    kind: "timed",
    segments: [{ kind: "regular", number: 1, minutes: format.minutes }],
    phase: "before",
    elapsedMs: 0,
    runningSince: null,
    goals: [0, 0],
    tries: [0, 0],
    extraTime: false,
    shootout: null,
    kicks: [0, 0],
    winner: null,
    finished: false,
    needsChoice: false,
    started: false,
    history: [],
  };
  const current = () => s.segments[s.segments.length - 1];
  const perRound = format.extraTimePeriods ?? 1;
  const extraMinutes = format.extraTimeMinutes ?? (format.extraTimeTarget ? 0 : DEFAULT_EXTRA_MINUTES);
  // Score au début de la prolongation (« premier à N points » dans la prolongation).
  let extraStart: [number, number] = [0, 0];
  const elapsedAt = (at: number) => s.elapsedMs + (s.runningSince !== null ? Math.max(0, at - s.runningSince) : 0);
  const finish = (e: LiveEvent) => {
    s.phase = "finished";
    s.finished = true;
    s.runningSince = null;
    const [a, b] = s.goals;
    if (s.shootout && s.shootout[0] !== s.shootout[1]) s.winner = s.shootout[0] > s.shootout[1] ? "a" : "b";
    else if (a !== b) s.winner = a > b ? "a" : "b";
    else s.needsChoice = tiebreak !== "none" || config.knockout;
    s.history.push({ id: e.id, at: e.at, kind: "end", winner: s.winner, score: [...s.goals] });
  };

  for (const e of events) {
    if (s.finished) break;
    switch (e.type) {
      case "clock": {
        if (s.phase === "shootout") break;
        if (e.run) {
          if (s.phase === "running") break;
          if (s.phase === "before" || s.phase === "break") {
            s.elapsedMs = 0;
            s.history.push({ id: e.id, at: e.at, kind: "periodStart", segment: current() });
          }
          s.started = true;
          s.phase = "running";
          s.runningSince = e.at;
        } else if (s.phase === "running") {
          s.elapsedMs = elapsedAt(e.at);
          s.runningSince = null;
          s.phase = "paused";
        }
        break;
      }
      case "goal": {
        if (s.phase === "shootout") break;
        s.started = true;
        const value = e.points ?? 1;
        s.goals[idx(e.side)] += value;
        if (e.try) s.tries[idx(e.side)]++;
        s.history.push({
          id: e.id,
          at: e.at,
          kind: "goal",
          side: e.side,
          minute: minuteOf(s, elapsedAt(e.at)),
          score: [...s.goals],
          points: value,
          try: e.try || undefined,
        });
        const seg = current();
        // Basket 3x3 : premier à 21 points dans le temps réglementaire.
        if (seg.kind === "regular" && format.targetPoints && s.goals[idx(e.side)] >= format.targetPoints) finish(e);
        // Mort subite / premier à N points marqués dans la prolongation.
        else if (seg.kind === "extra" && format.extraTimeTarget && s.goals[idx(e.side)] - extraStart[idx(e.side)] >= format.extraTimeTarget) finish(e);
        break;
      }
      case "period": {
        if (e.end !== s.segments.length - 1 || s.phase === "shootout") break;
        s.started = true;
        const seg = current();
        s.elapsedMs = elapsedAt(e.at);
        s.runningSince = null;
        s.history.push({ id: e.id, at: e.at, kind: "periodEnd", segment: seg, score: [...s.goals] });
        const tied = s.goals[0] === s.goals[1];
        const roundsPlayed = seg.kind === "extra" ? Math.ceil(seg.number / perRound) : 0;
        const moreExtra = tiebreak === "extra_time" || (tiebreak === "extra_time_penalties" && roundsPlayed < (format.extraTimeRounds ?? 1));
        if (seg.kind === "regular" && seg.number < format.periods) {
          s.segments.push({ kind: "regular", number: seg.number + 1, minutes: format.minutes });
          s.phase = "break";
        } else if (seg.kind === "extra" && seg.number % perRound !== 0 && !format.extraTimeTarget) {
          // 2e période de la même prolongation (2 × 15 min), quel que soit le score.
          s.segments.push({ kind: "extra", number: seg.number + 1, minutes: extraMinutes });
          s.phase = "break";
        } else if (tied && seg.kind !== "shootout" && moreExtra) {
          if (seg.kind === "regular") extraStart = [...s.goals];
          s.segments.push({ kind: "extra", number: seg.kind === "extra" ? seg.number + 1 : 1, minutes: extraMinutes });
          s.extraTime = true;
          s.phase = "break";
        } else if (tied && (tiebreak === "penalties" || tiebreak === "extra_time_penalties")) {
          s.segments.push({ kind: "shootout", number: 1, minutes: 0 });
          s.shootout = [0, 0];
          s.phase = "shootout";
        } else {
          finish(e);
        }
        s.elapsedMs = s.finished ? s.elapsedMs : 0;
        break;
      }
      case "kick": {
        if (s.phase !== "shootout" || !s.shootout) break;
        s.kicks[idx(e.side)]++;
        if (e.scored) s.shootout[idx(e.side)]++;
        s.history.push({ id: e.id, at: e.at, kind: "kick", side: e.side, scored: e.scored, shootout: [...s.shootout] });
        if (shootoutDecided(s.shootout, s.kicks)) finish(e);
        break;
      }
      default:
        break;
    }
  }
  return s;
}

/** Séance de tirs au but décidée : 5 tirs chacun puis mort subite. */
export function shootoutDecided(goals: [number, number], kicks: [number, number]): boolean {
  const left = (k: number) => Math.max(0, 5 - k);
  if (goals[0] > goals[1] + left(kicks[1])) return true;
  if (goals[1] > goals[0] + left(kicks[0])) return true;
  return kicks[0] >= 5 && kicks[0] === kicks[1] && goals[0] !== goals[1];
}

function minuteOf(s: LiveTimedState, elapsedMs: number): LiveMinute {
  const seg = s.segments[s.segments.length - 1];
  const offset = s.segments.slice(0, -1).reduce((sum, x) => sum + x.minutes, 0);
  const inPeriod = Math.floor(elapsedMs / 60_000) + 1;
  if (inPeriod > seg.minutes) return { minute: offset + seg.minutes, plus: inPeriod - seg.minutes };
  return { minute: offset + inPeriod, plus: 0 };
}

/** Chrono de la période en cours à l'instant `now` (ms) : temps écoulé et dépassement du temps réglementaire. */
export function liveClock(state: LiveTimedState, now: number): { ms: number; text: string; over: boolean; running: boolean } {
  const seg = state.segments[state.segments.length - 1];
  const ms = state.phase === "break" ? 0 : state.elapsedMs + (state.runningSince !== null ? Math.max(0, now - state.runningSince) : 0);
  const total = Math.floor(ms / 1000);
  const text = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return { ms, text, over: seg.minutes > 0 && ms >= seg.minutes * 60_000, running: state.runningSince !== null };
}

/* ---------- Affichage ---------- */

const TENNIS_POINTS = ["0", "15", "30", "40"] as const;

/** Libellés des points du jeu en cours : « 30 » / « 15 », « 40 » / `adv` ; points du tie-break ou du set. */
export function livePointLabels(state: LiveSetsState, adv: string): [string, string] {
  const [a, b] = state.points;
  if (state.mode !== "game") return [String(a), String(b)];
  return gamePointLabels([a, b], adv);
}

/** Libellés d'un score de jeu (valeurs 0..4, 4 = avantage). */
export function gamePointLabels([a, b]: [number, number], adv: string): [string, string] {
  if (a >= 3 && b >= 3) {
    if (a === b) return ["40", "40"];
    return a > b ? [adv, "40"] : ["40", adv];
  }
  return [TENNIS_POINTS[Math.min(a, 3)], TENNIS_POINTS[Math.min(b, 3)]];
}

/**
 * Score en direct sous la forme du score final (sets terminés + set en cours, ou buts), avec les points
 * du jeu en cours : alimente `scoreColumns` (écran TV, cartes « En direct ») et les listes de matchs.
 */
export function liveDisplay(state: LiveState, adv: string): { score: MatchScore; points: [string, string] | null; server: Side | null } {
  if (state.kind === "timed") {
    const score: MatchScore = { kind: "goals", a: state.goals[0], b: state.goals[1] };
    if (state.extraTime) score.extraTime = true;
    if (state.shootout) score.shootout = [...state.shootout];
    if (state.tries[0] || state.tries[1]) score.tries = [...state.tries];
    return { score, points: null, server: null };
  }
  const sets: [number, number][] = state.sets.map((x) => [...x.games]);
  if (!state.finished && (state.mode === "game" || state.mode === "tiebreak")) sets.push([...state.games]);
  if (!state.finished && state.mode === "points") sets.push([...state.points]);
  const points = !state.finished && state.mode !== "points" ? livePointLabels(state, adv) : null;
  return { score: { kind: "sets", sets }, points, server: state.finished ? null : state.server };
}

/**
 * Score final à enregistrer (`save_match_result`) une fois le match terminé ; null s'il ne l'est pas.
 * Sets : jeux de chaque set, points des tie-breaks (« 7-6 (7-4) ») et dernier set en points marqué.
 */
export function liveFinalScore(state: LiveState): MatchScore | null {
  if (!state.finished) return null;
  if (state.kind === "timed") return liveDisplay(state, "").score;
  const out: SetsScore = { kind: "sets", sets: state.sets.map((x) => [...x.games]) };
  const last = state.rows[state.sets.length - 1];
  if (last && (last.kind === "superTiebreak" || last.kind === "tiebreak")) out.lastSetPoints = true;
  if (state.sets.some((x) => x.tiebreak)) out.tiebreaks = state.sets.map((x) => (x.tiebreak ? [...x.tiebreak] : null));
  return out;
}

/** Score courant (match pas forcément terminé), pour pré-remplir la saisie du score final (abandon…). */
export function liveCurrentScore(state: LiveState): MatchScore {
  if (state.kind === "timed") return liveDisplay(state, "").score;
  const sets: [number, number][] = state.sets.map((x) => [...x.games]);
  if (state.mode === "points" && (state.points[0] || state.points[1])) sets.push([...state.points]);
  else if (state.games[0] || state.games[1]) sets.push([...state.games]);
  return { kind: "sets", sets };
}

/** Événement à retirer pour « Annuler » : le dernier, sauf les départs / pauses du chrono. */
export function liveUndoTarget(events: readonly LiveEvent[]): LiveEvent | null {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].type !== "clock") return events[i];
  return null;
}

/* ---------- Journal partagé : opérations et synchronisation ---------- */

/**
 * Opération envoyée au serveur. `add` est idempotent (identifiant d'événement généré par l'appareil) ;
 * `remove` retire un événement (annulation). La base applique les opérations dans l'ordre d'arrivée
 * (`live_push`) : la dernière opération reçue fait foi.
 */
export type LiveOp = { op: "add"; event: LiveEvent } | { op: "remove"; id: string };

export const liveOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), event: liveEventSchema }),
  z.object({ op: z.literal("remove"), id }),
]) satisfies z.ZodType<LiveOp>;

/**
 * Applique des opérations à un journal (mêmes règles que la base) : un `add` déjà présent ou déjà retiré
 * (`removed`) est ignoré, un `remove` d'un événement inconnu aussi.
 */
export function applyLiveOps(
  events: readonly LiveEvent[],
  ops: readonly LiveOp[],
  removed: readonly string[] = [],
): { events: LiveEvent[]; removed: string[] } {
  const list = [...events];
  const gone = new Set(removed);
  for (const op of ops) {
    if (op.op === "add") {
      if (gone.has(op.event.id) || list.some((e) => e.id === op.event.id)) continue;
      list.push(op.event);
    } else {
      const i = list.findIndex((e) => e.id === op.id);
      if (i >= 0) list.splice(i, 1);
      gone.add(op.id);
    }
  }
  return { events: list, removed: [...gone] };
}

/** Identifiant aléatoire (événements, appareil) : 20 caractères [a-z0-9]. */
export function randomId(random: () => number = Math.random): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 20; i++) out += chars[Math.floor(random() * chars.length)];
  return out;
}

/* ---------- Réactions ---------- */

/** Réactions proposées sur la page publique du match (compteurs visibles par tous, pas sur l'écran TV). */
export const LIVE_REACTIONS = ["👏", "🔥", "💪", "😮", "😂", "❤️"] as const;
export type LiveReaction = (typeof LIVE_REACTIONS)[number];
/** Délai entre deux réactions identiques d'un même appareil (ou compte) sur un match (secondes, vérifié en base). */
export const REACTION_COOLDOWN_SECONDS = 10;

export function emptyReactions(): Record<LiveReaction, number> {
  return Object.fromEntries(LIVE_REACTIONS.map((r) => [r, 0])) as Record<LiveReaction, number>;
}

/* ---------- Divers ---------- */

/** Relecture de secours quand le temps réel n'est pas disponible (secondes). */
export const LIVE_POLL_SECONDS = 5;

/** Le match se compte-t-il en sets (bouton « +1 POINT ») ou au chrono (« +1 BUT ») ? */
export function liveKind(format: ScoreFormat): "sets" | "timed" {
  return format.type === "timed" ? "timed" : "sets";
}

/** Sport compté en buts (football, handball) ou en points (basket, rugby) : libellé des boutons. */
export function liveGoalWord(sport: SportId): "goal" | "point" {
  return SPORTS[sport].scoring === "goals" ? "goal" : "point";
}

/** Nature d'un point marqué (libellés) : essai, transformation, pénalité / drop (rugby), ou point simple. */
export type LiveGoalKind = "try" | "conversion" | "kick" | "plain";

export function liveGoalKind(sport: SportId, points: number, isTry?: boolean): LiveGoalKind {
  if (sport !== "rugby") return "plain";
  if (isTry) return "try";
  if (points === 2) return "conversion";
  if (points === 3) return "kick";
  return "plain";
}

/** Boutons de score d'un sport chronométré : +1 (football, handball), +1 / +2 / +3 (basket ; 3x3 : +1 / +2), essai / transformation / pénalité (rugby). */
export type LiveScoreButton = { points: number; try?: boolean; kind: LiveGoalKind };

export function liveScoreButtons(sport: SportId, format: ScoreFormat): LiveScoreButton[] {
  if (sport === "basketball") {
    // 3x3 (premier à 21 points) : tirs à 1 et 2 points.
    const values = format.type === "timed" && format.targetPoints ? [1, 2] : [1, 2, 3];
    return values.map((points) => ({ points, kind: "plain" }));
  }
  if (sport === "rugby") {
    return [
      { points: 5, try: true, kind: "try" },
      { points: 2, kind: "conversion" },
      { points: 3, kind: "kick" },
    ];
  }
  return [{ points: 1, kind: "plain" }];
}
