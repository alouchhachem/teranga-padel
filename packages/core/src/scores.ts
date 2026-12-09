/**
 * Score final d'un match (lot 4) : forme du score, saisie selon le format de la phase, validation et libellés.
 *
 * Le score est stocké tel quel en jsonb (`matches.score`) :
 * - `{ kind: "sets", sets: [[6, 4], [3, 6], [10, 8]], lastSetPoints: true }` : sets en jeux (tennis, padel)
 *   ou en points (volley) ; `lastSetPoints` : le dernier set est un super tie-break / tie-break décisif
 *   (compté 1-0 en jeux au classement) ;
 * - `{ kind: "goals", a: 2, b: 2, extraTime: true, shootout: [4, 3] }` : buts ou points d'un sport
 *   chronométré, score après prolongation éventuelle, séance de tirs au but à part.
 * La base recalcule le vainqueur avec les mêmes règles (fonction `match_score_winner`).
 */
import { z } from "zod";
import type { CoreI18n } from "./i18n";
import { msg } from "./i18n";
import type { ScoreFormat } from "./score-formats";
import { tiebreakLabel } from "./score-formats";
import type { SportId } from "./sports";

/**
 * `tiebreaks` (LIVE scoring, lot 5) : points du tie-break de chaque set (null si le set n'en a pas eu),
 * affichés « 7-6 (7-4) » ; absent d'un score saisi à la main. Le classement ne l'utilise pas.
 */
export type SetsScore = { kind: "sets"; sets: [number, number][]; lastSetPoints?: boolean; tiebreaks?: ([number, number] | null)[] };
/** `tries` (rugby) : essais de chaque équipe, pour le bonus offensif et le critère « essais marqués ». */
export type GoalsScore = { kind: "goals"; a: number; b: number; extraTime?: boolean; shootout?: [number, number]; tries?: [number, number] };
export type MatchScore = SetsScore | GoalsScore;

/** Fin du match : joué, forfait (l'équipe absente perd, sans score), abandon (score partiel). */
export type MatchFinish = "played" | "walkover" | "retired";
export const MATCH_FINISHES = ["played", "walkover", "retired"] as const;
export type Side = "a" | "b";

const scoreValue = z.number().int().min(0).max(999);
export const matchScoreSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("sets"),
    sets: z.array(z.tuple([scoreValue, scoreValue])).max(5),
    lastSetPoints: z.boolean().optional(),
    tiebreaks: z.array(z.tuple([scoreValue, scoreValue]).nullable()).max(5).optional(),
  }),
  z.object({
    kind: z.literal("goals"),
    a: scoreValue,
    b: scoreValue,
    extraTime: z.boolean().optional(),
    shootout: z.tuple([scoreValue, scoreValue]).optional(),
    tries: z.tuple([scoreValue, scoreValue]).optional(),
  }),
]) satisfies z.ZodType<MatchScore>;

/** Score lu en base (jsonb) ; null s'il est absent ou mal formé. */
export function parseMatchScore(value: unknown): MatchScore | null {
  const parsed = matchScoreSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/* ---------- Saisie ---------- */

/**
 * Ligne de saisie d'un format en sets : set en jeux, set en points (volley), super tie-break ou
 * tie-break décisif (en points). `target` : jeux ou points pour gagner la ligne.
 */
export type ScoreRow = {
  kind: "games" | "points" | "superTiebreak" | "tiebreak";
  target: number;
  tiebreakAt?: number;
  /** Points du tie-break d'un set en jeux (7 par défaut) */
  tiebreakPoints?: number;
  winByTwo: boolean;
};

/** Lignes de saisie d'un format en sets (vide pour un sport chronométré). */
export function scoreRows(format: ScoreFormat): ScoreRow[] {
  switch (format.type) {
    case "super_tiebreak":
      return [{ kind: "superTiebreak", target: format.points, winByTwo: true }];
    case "sets_games": {
      const total = format.setsToWin * 2 - 1;
      return Array.from({ length: total }, (_, i) => {
        const deciding = format.setsToWin > 1 && i === total - 1;
        if (deciding && format.decidingSet === "super_tiebreak") return { kind: "superTiebreak", target: format.superTiebreakPoints ?? 10, winByTwo: true };
        if (deciding && format.decidingSet === "tiebreak") return { kind: "tiebreak", target: format.tiebreakPoints ?? 7, winByTwo: true };
        return {
          kind: "games",
          target: format.gamesPerSet,
          tiebreakAt: format.tiebreakAt ?? format.gamesPerSet,
          tiebreakPoints: format.tiebreakPoints ?? 7,
          winByTwo: true,
        };
      });
    }
    case "sets_points": {
      const total = format.setsToWin * 2 - 1;
      return Array.from({ length: total }, (_, i) => ({
        kind: "points",
        target: format.setsToWin > 1 && i === total - 1 ? format.decidingSetPoints : format.pointsPerSet,
        winByTwo: format.winByTwo !== false,
      }));
    }
    case "timed":
      return [];
  }
}

/** Valeur maximale proposée par le sélecteur d'une ligne (« + » bloqué au-delà). */
export function rowMax(row: ScoreRow): number {
  if (row.kind === "games") return row.target + 1;
  return Math.max(row.target + 20, 30);
}

/** Saisie vide d'un format : sets à 0-0, ou 0-0 pour un sport chronométré. */
export function emptyScore(format: ScoreFormat): MatchScore {
  if (format.type === "timed") return { kind: "goals", a: 0, b: 0 };
  return { kind: "sets", sets: scoreRows(format).map(() => [0, 0]) };
}

/** Score enregistré → saisie (lignes complétées à 0-0). */
export function scoreToInput(format: ScoreFormat, score: MatchScore | null): MatchScore {
  const empty = emptyScore(format);
  if (!score || score.kind !== empty.kind) return empty;
  if (score.kind === "goals") return { ...score };
  const sets = (empty as SetsScore).sets.map((row, i) => (score.sets[i] ? [...score.sets[i]] : row) as [number, number]);
  return score.tiebreaks ? { kind: "sets", sets, tiebreaks: score.tiebreaks } : { kind: "sets", sets };
}

/** Saisie → score à enregistrer : lignes 0-0 de fin retirées, dernier set en points marqué. */
export function normalizeScore(format: ScoreFormat, input: MatchScore): MatchScore {
  if (input.kind === "goals") {
    const out: GoalsScore = { kind: "goals", a: input.a, b: input.b };
    if (input.extraTime) out.extraTime = true;
    if (input.shootout && (input.shootout[0] || input.shootout[1])) out.shootout = [input.shootout[0], input.shootout[1]];
    if (input.tries && (input.tries[0] || input.tries[1])) out.tries = [input.tries[0], input.tries[1]];
    return out;
  }
  const sets = [...input.sets];
  while (sets.length && sets[sets.length - 1][0] === 0 && sets[sets.length - 1][1] === 0) sets.pop();
  const rows = scoreRows(format);
  const last = rows[sets.length - 1];
  const out: SetsScore = { kind: "sets", sets: sets.map((s) => [s[0], s[1]]) };
  if (last && (last.kind === "superTiebreak" || last.kind === "tiebreak")) out.lastSetPoints = true;
  // Points des tie-breaks (LIVE) : gardés pour les sets encore gagnés au tie-break (7-6, 6-7…).
  if (input.tiebreaks) {
    const tiebreaks = out.sets.map(([a, b], i) => {
      const tb = input.tiebreaks?.[i];
      const row = rows[i];
      const games = row?.kind === "games" && Math.abs(a - b) === 1 && Math.max(a, b) === (row.tiebreakAt ?? row.target) + 1;
      return tb && games && (tb[0] > tb[1]) === (a > b) ? ([tb[0], tb[1]] as [number, number]) : null;
    });
    if (tiebreaks.some(Boolean)) out.tiebreaks = tiebreaks;
  }
  return out;
}

/* ---------- Validation ---------- */

export type ScoreCheck =
  | { ok: true; winner: Side | null; sets?: [number, number] }
  | { ok: false; error: string; row?: number };

/** Une ligne de set est-elle un score de fin de set valide ? Renvoie le vainqueur de la ligne. */
function checkRow(row: ScoreRow, a: number, b: number): Side | null {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  const side: Side = a > b ? "a" : "b";
  if (a === b) return null;
  if (row.kind === "games") {
    const g = row.target;
    const tb = row.tiebreakAt ?? g;
    if (hi === g && lo <= g - 2) return side;
    if (tb >= g && hi === g + 1 && lo === g - 1) return side;
    if (hi === tb + 1 && lo === tb) return side;
    return null;
  }
  if (hi < row.target) return null;
  if (!row.winByTwo) return hi === row.target ? side : null;
  if (hi - lo < 2) return null;
  if (hi > row.target && hi - lo !== 2) return null;
  return side;
}

function rowError(row: ScoreRow, index: number): string {
  const set = index + 1;
  if (row.kind === "games") {
    const g = row.target;
    const tb = row.tiebreakAt ?? g;
    return msg("errors.score.setGames", { set, games: g, a: `${g}-${Math.max(0, g - 2)}`, b: tb >= g ? `${g + 1}-${g - 1}` : `${g}-${g - 2}`, c: `${tb + 1}-${tb}` });
  }
  if (row.kind === "superTiebreak" || row.kind === "tiebreak") return msg("errors.score.setTiebreak", { set, points: row.target });
  return msg("errors.score.setPoints", { set, points: row.target });
}

/**
 * Vérifie un score final selon le format de la phase :
 * - sets : chaque set est un score de fin de set (6-4, 7-5, 7-6 ; super tie-break 10-8, 11-9…), le vainqueur
 *   atteint le nombre de sets gagnants au dernier set, sans set en trop ;
 * - chronométré : nul permis seulement en poules d'un sport qui l'autorise (`allowsDraw`) ; sinon il faut
 *   un départage selon le format (tirs au but, prolongation) ou, sans départage, l'équipe qualifiée (`chosen`).
 * `retired` (abandon) : score partiel accepté, le vainqueur est `chosen`.
 */
export function checkScore(
  format: ScoreFormat,
  score: MatchScore,
  options: { knockout: boolean; allowsDraw: boolean; finish?: MatchFinish; chosen?: Side | null; sport?: SportId },
): ScoreCheck {
  const finish = options.finish ?? "played";
  if (finish === "walkover") return options.chosen ? { ok: true, winner: options.chosen } : { ok: false, error: msg("errors.score.chooseWalkover") };
  if (finish === "retired") return options.chosen ? { ok: true, winner: options.chosen } : { ok: false, error: msg("errors.score.chooseRetired") };

  if (score.kind === "sets") {
    if (format.type === "timed") return { ok: false, error: msg("errors.score.wrongKind") };
    const rows = scoreRows(format);
    const setsToWin = format.type === "super_tiebreak" ? 1 : format.setsToWin;
    const won: [number, number] = [0, 0];
    if (!score.sets.length) return { ok: false, error: msg("errors.score.empty") };
    for (let i = 0; i < score.sets.length; i++) {
      const row = rows[i];
      if (!row) return { ok: false, error: msg("errors.score.tooManySets"), row: i };
      if (won[0] === setsToWin || won[1] === setsToWin) return { ok: false, error: msg("errors.score.tooManySets"), row: i };
      const [a, b] = score.sets[i];
      if (a === 0 && b === 0) return { ok: false, error: msg("errors.score.setEmpty", { set: i + 1 }), row: i };
      const side = checkRow(row, a, b);
      if (!side) return { ok: false, error: rowError(row, i), row: i };
      won[side === "a" ? 0 : 1]++;
    }
    if (won[0] < setsToWin && won[1] < setsToWin) return { ok: false, error: msg("errors.score.incomplete", { sets: setsToWin }) };
    return { ok: true, winner: won[0] === setsToWin ? "a" : "b", sets: won };
  }

  if (format.type !== "timed") return { ok: false, error: msg("errors.score.wrongKind") };
  // Essais (rugby) : un essai vaut au moins 5 points.
  if (score.tries && (score.tries[0] * 5 > score.a || score.tries[1] * 5 > score.b)) return { ok: false, error: msg("errors.score.tries") };
  if (score.a !== score.b) return { ok: true, winner: score.a > score.b ? "a" : "b" };
  if (!options.knockout && options.allowsDraw) return { ok: true, winner: null };
  const tiebreak = options.knockout ? format.tiebreak : format.tiebreak === "none" ? "extra_time" : format.tiebreak;
  const shootout = score.shootout && (score.shootout[0] || score.shootout[1]) ? score.shootout : null;
  if (tiebreak === "penalties" || (tiebreak === "extra_time_penalties" && score.extraTime)) {
    const sport = options.sport ?? "football";
    if (!shootout) return { ok: false, error: msg(tiebreak === "penalties" ? "errors.score.shootoutRequired" : "errors.score.shootoutAfterExtra", { sport }) };
    if (shootout[0] === shootout[1]) return { ok: false, error: msg("errors.score.shootoutTie", { sport }) };
    return { ok: true, winner: shootout[0] > shootout[1] ? "a" : "b" };
  }
  if (tiebreak === "extra_time" || tiebreak === "extra_time_penalties") return { ok: false, error: msg("errors.score.extraTimeRequired") };
  // Pas de départage prévu : l'organisateur désigne l'équipe qualifiée.
  if (options.chosen) return { ok: true, winner: options.chosen };
  return { ok: false, error: msg("errors.score.chooseQualified") };
}

/** Faut-il proposer prolongation / tirs au but pour cette saisie ? */
export function tiebreakInputs(format: ScoreFormat, score: MatchScore, options: { knockout: boolean; allowsDraw: boolean }): {
  extraTime: boolean;
  shootout: boolean;
  chooseQualified: boolean;
} {
  const none = { extraTime: false, shootout: false, chooseQualified: false };
  if (format.type !== "timed" || score.kind !== "goals" || score.a !== score.b) return none;
  if (!options.knockout && options.allowsDraw) return none;
  const tiebreak = options.knockout ? format.tiebreak : format.tiebreak === "none" ? "extra_time" : format.tiebreak;
  return {
    extraTime: tiebreak === "extra_time" || tiebreak === "extra_time_penalties",
    shootout: tiebreak === "penalties" || (tiebreak === "extra_time_penalties" && !!score.extraTime),
    chooseQualified: tiebreak === "none",
  };
}

/* ---------- Libellés et totaux ---------- */

/**
 * Score lisible : « 6-4 · 3-6 · 10-8 », « 2 – 1 », « 1 – 1 · t.a.b. 4-3 », « 3 – 2 a.p. ».
 * `flip` : vu du côté de l'équipe B.
 */
export function formatScore(i18n: CoreI18n, score: MatchScore | null, sport: SportId, flip = false): string {
  if (!score) return "";
  const pair = (x: number, y: number) => (flip ? `${y}-${x}` : `${x}-${y}`);
  if (score.kind === "sets") {
    return score.sets
      .map(([a, b], i) => {
        const tb = score.tiebreaks?.[i];
        return tb ? `${pair(a, b)} (${pair(tb[0], tb[1])})` : pair(a, b);
      })
      .join(" · ");
  }
  const main = flip ? `${score.b} – ${score.a}` : `${score.a} – ${score.b}`;
  const parts = [score.extraTime ? i18n.t("core.score.afterExtraTime", { score: main }) : main];
  if (score.shootout) parts.push(i18n.t("core.score.shootout", { shootout: tiebreakLabel(i18n, "penalties", sport), score: pair(score.shootout[0], score.shootout[1]) }));
  return parts.join(" · ");
}

/** Totaux d'un score pour le classement : sets (ou buts) et jeux (ou points marqués) de chaque équipe. */
export function scoreTotals(score: MatchScore | null): { main: [number, number]; second: [number, number] } {
  if (!score) return { main: [0, 0], second: [0, 0] };
  if (score.kind === "goals") return { main: [score.a, score.b], second: [score.a, score.b] };
  const main: [number, number] = [0, 0];
  const second: [number, number] = [0, 0];
  score.sets.forEach(([a, b], i) => {
    if (a > b) main[0]++;
    else if (b > a) main[1]++;
    if (score.lastSetPoints && i === score.sets.length - 1) {
      if (a > b) second[0]++;
      else if (b > a) second[1]++;
    } else {
      second[0] += a;
      second[1] += b;
    }
  });
  return { main, second };
}
