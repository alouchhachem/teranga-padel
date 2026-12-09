/**
 * Libellés du LIVE scoring (lot 5), partagés par le site, l'app et l'écran TV : situation du match
 * (« Set 2 · jeu 6 · égalité », « 2e mi-temps »), nom des périodes, historique des points et fil du match.
 * Aucune phrase ici : les messages `live.*` de @tournois/i18n sont traduits par la fonction reçue.
 */
import type { BoardMatch, TournamentBoard } from "./board";
import type { CoreI18n } from "./i18n";
import {
  gamePointLabels,
  formatGoldenPoint,
  liveConfig,
  liveDisplay,
  liveState,
  type LiveEvent,
  liveGoalKind,
  liveGoalWord,
  type LiveHistoryItem,
  type LiveMinute,
  type LiveSegment,
  type LiveState,
} from "./live";
import type { ScoreFormat } from "./score-formats";
import { formatScore, type Side } from "./scores";
import type { SportId } from "./sports";

export type LiveNames = Record<Side, string>;

const capitalize = (text: string, locale: string) => (text ? text.charAt(0).toLocaleUpperCase(locale) + text.slice(1) : text);

/** Nom d'une période : « 1re mi-temps », « 3e quart-temps », « Prolongation », « Tirs au but ». */
export function livePeriodLabel(i18n: CoreI18n, segment: LiveSegment, format: ScoreFormat, sport: SportId): string {
  const periods = format.type === "timed" ? format.periods : 1;
  if (segment.kind === "regular") return i18n.t("live.periodRegular", { periods, number: segment.number });
  if (segment.kind === "extra") return i18n.t("live.periodExtra", { number: segment.number });
  return capitalize(i18n.t("core.tiebreak.shootout", { sport }), i18n.locale);
}

/** Minute d'un but : « 7' », « 45+2' ». */
export function liveMinuteLabel(i18n: CoreI18n, minute: LiveMinute): string {
  return minute.plus ? i18n.t("live.minutePlus", minute) : i18n.t("live.minute", { minute: minute.minute });
}

/** Situation du match en une ligne (sous le tableau des scores). */
export function liveStatusText(i18n: CoreI18n, state: LiveState, names: LiveNames, format: ScoreFormat, sport: SportId): string {
  const { t } = i18n;
  if (state.kind === "timed") {
    if (state.finished) return state.winner ? t("live.statusFinished", { team: names[state.winner] }) : t(state.needsChoice ? "live.statusChoice" : "live.statusDraw");
    if (state.phase === "before") return t("live.beforeStart");
    const seg = state.segments[state.segments.length - 1];
    if (state.phase === "break") return `${t("live.halfTime")} · ${livePeriodLabel(i18n, seg, format, sport)}`;
    return livePeriodLabel(i18n, seg, format, sport);
  }
  if (state.finished && state.winner) return t("live.statusFinished", { team: names[state.winner] });
  if (!state.started && !state.server) return t("live.statusServe");
  if (state.mode === "tiebreak") return t("live.statusTiebreak", { set: state.set });
  if (state.mode === "points") {
    const row = state.rows[state.sets.length];
    return row?.kind === "points" ? t("live.statusPoints", { set: state.set }) : t("live.statusSuperTiebreak");
  }
  const base = t("live.statusGame", { set: state.set, game: state.games[0] + state.games[1] + 1 });
  if (state.situation === "deuce") return `${base} · ${t("live.statusDeuce")}`;
  if (state.situation === "goldenPoint") return `${base} · ${t("live.statusGolden")}`;
  if (state.situation === "advantage") return `${base} · ${t("live.statusAdvantage", { team: names[state.points[0] > state.points[1] ? "a" : "b"] })}`;
  return base;
}

export type LiveHistoryLine = {
  id: string;
  /** « Point Sy / Diop », « Jeu Sy / Diop », « ⚽ But AS Annecy » */
  text: string;
  /** Score après l'événement : « 30-15 », « 3-2 », « 7-6 (7-4) », « 1-0 » */
  score: string;
  /** Minute (sports chronométrés) */
  minute: string;
  side: Side | null;
  /** Ligne marquante (jeu, set, but, période) */
  strong: boolean;
};

/** Historique des points ou fil du match, le plus récent en premier. */
export function liveHistoryLines(i18n: CoreI18n, state: LiveState, names: LiveNames, format: ScoreFormat, sport: SportId, limit = Infinity): LiveHistoryLine[] {
  const { t } = i18n;
  const adv = t("live.adv");
  const out: LiveHistoryLine[] = [];
  const word = liveGoalWord(sport);
  const items = state.history;
  for (let i = items.length - 1; i >= 0 && out.length < limit; i--) {
    const h: LiveHistoryItem = items[i];
    const line = (text: string, score: string, side: Side | null, strong: boolean, minute = ""): LiveHistoryLine => ({ id: `${h.id}-${h.kind}`, text, score, minute, side, strong });
    switch (h.kind) {
      case "serve":
        out.push(line(t("live.hServe", { team: names[h.side] }), "", h.side, false));
        break;
      case "point": {
        const [a, b] = h.mode === "game" ? gamePointLabels(h.points, adv) : [String(h.points[0]), String(h.points[1])];
        out.push(line(t("live.hPoint", { team: names[h.side] }), `${a}-${b}`, h.side, false));
        break;
      }
      case "game":
        out.push(line(t("live.hGame", { team: names[h.side] }), `${h.games[0]}-${h.games[1]}`, h.side, true));
        break;
      case "set":
        out.push(line(t("live.hSet", { team: names[h.side] }), `${h.games[0]}-${h.games[1]}${h.tiebreak ? ` (${h.tiebreak[0]}-${h.tiebreak[1]})` : ""}`, h.side, true));
        break;
      case "match":
        out.push(line(t("live.hMatch", { team: names[h.side] }), `${h.sets[0]}-${h.sets[1]}`, h.side, true));
        break;
      case "goal":
        out.push(line(t("live.feedGoal", { word, team: names[h.side], kind: liveGoalKind(sport, h.points, h.try), points: h.points }), `${h.score[0]}-${h.score[1]}`, h.side, true, liveMinuteLabel(i18n, h.minute)));
        break;
      case "periodStart":
        out.push(line(t("live.feedPeriodStart", { period: livePeriodLabel(i18n, h.segment, format, sport) }), "", null, false));
        break;
      case "periodEnd":
        out.push(line(t("live.feedPeriodEnd", { period: livePeriodLabel(i18n, h.segment, format, sport) }), `${h.score[0]}-${h.score[1]}`, null, false));
        break;
      case "kick":
        out.push(
          line(
            t("live.feedKick", { scored: h.scored ? "yes" : "no", shootout: t("core.tiebreak.shootout", { sport }), team: names[h.side] }),
            `${h.shootout[0]}-${h.shootout[1]}`,
            h.side,
            false,
          ),
        );
        break;
      case "end":
        out.push(line(t("live.feedEnd"), `${h.score[0]}-${h.score[1]}`, h.winner, true));
        break;
    }
  }
  return out;
}

/** Score en direct sur une ligne : « 6-4 · 3-2 · 30-15 », « 1 – 0 ». */
export function liveScoreText(i18n: CoreI18n, state: LiveState, sport: SportId): string {
  const { score, points } = liveDisplay(state, i18n.t("live.adv"));
  const base = formatScore(i18n, score, sport);
  return points ? `${base} · ${points[0]}-${points[1]}` : base;
}

/** Direct d'un match lu en base (journal et statut). */
export type LiveEntry = { events: LiveEvent[]; status: BoardMatch["status"] };

/**
 * Tournoi complété par le direct : un match ouvert en LIVE depuis la dernière lecture est « en cours »,
 * un match validé ailleurs est « terminé » (le score final arrive avec la lecture suivante).
 */
export function withLiveStatuses(board: TournamentBoard, live: Record<string, LiveEntry> | null | undefined): TournamentBoard {
  if (!live) return board;
  let changed = false;
  const matches = board.matches.map((m) => {
    const entry = live[m.id];
    if (!entry || entry.status === m.status || m.status === "finished" || m.status === "cancelled") return m;
    if (entry.status !== "in_progress" && entry.status !== "finished") return m;
    changed = true;
    return { ...m, status: entry.status };
  });
  return changed ? { ...board, matches } : board;
}

/** État en direct d'un match du tournoi (null : pas de journal, ou format inconnu). */
export function boardLiveState(board: TournamentBoard, match: BoardMatch, live: Record<string, LiveEntry> | null | undefined, goldenPoint?: boolean): LiveState | null {
  const entry = live?.[match.id];
  const config = liveConfig(board, match);
  if (!entry || !config) return null;
  // Point en or du tableau (lu avec le direct) : seulement pour un format qui ne le précise pas.
  return liveState(goldenPoint === undefined ? config : { ...config, goldenPoint: formatGoldenPoint(config.format, goldenPoint) }, entry.events);
}
