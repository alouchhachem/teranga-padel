/**
 * Formats de match (score) d'une phase de tableau, pour tous les sports.
 * Un format est un objet typé, validé par zod et stocké en jsonb (`draw_phase_formats.score_format`).
 */
import { z } from "zod";
import type { CoreI18n } from "./i18n";
import type { SportId } from "./sports";
import { intField } from "./zod-messages";

/** Départage en phase à élimination quand les équipes sont à égalité (sports chronométrés). */
export type Tiebreak = "penalties" | "extra_time" | "extra_time_penalties" | "none";
export const TIEBREAKS = ["penalties", "extra_time", "extra_time_penalties", "none"] as const;

/** Dernier set des formats en jeux : complet, super tie-break en 10 points, ou tie-break en 7 points. */
export type DecidingSet = "full" | "super_tiebreak" | "tiebreak";

export type SetsGamesFormat = {
  type: "sets_games";
  /** Sets gagnants (1 à 3) */
  setsToWin: number;
  /** Jeux pour gagner un set (4, 6, 9…) */
  gamesPerSet: number;
  /** Tie-break joué à X-X ; absent : tie-break à gamesPerSet-gamesPerSet */
  tiebreakAt?: number;
  /** Points du tie-break d'un set (et du tie-break décisif) ; absent : 7 */
  tiebreakPoints?: number;
  decidingSet: DecidingSet;
  /** Points du super tie-break décisif ; absent : 10 */
  superTiebreakPoints?: number;
  /**
   * Point décisif (point en or) à 40-40 : vrai / faux pour ce format ; absent (anciens tableaux) :
   * réglage « Point en or » du tableau.
   */
  decisivePoint?: boolean;
};

/** Super tie-break seul (match en un jeu décisif de 10 points). */
export type SuperTiebreakFormat = { type: "super_tiebreak"; points: number };

export type SetsPointsFormat = {
  type: "sets_points";
  setsToWin: number;
  pointsPerSet: number;
  /** Points du set décisif (ex. 15) */
  decidingSetPoints: number;
  /** Écart de 2 points nécessaire (vrai par défaut) */
  winByTwo?: boolean;
};

export type TimedFormat = {
  type: "timed";
  /** Nombre de périodes (mi-temps, quart-temps…) */
  periods: number;
  /** Minutes par période */
  minutes: number;
  /** Départage en phase finale (sans effet en poules quand le nul est permis) */
  tiebreak: Tiebreak;
  /** Durée d'une période de prolongation (minutes) ; absent : 10 min (sans limite si « premier à N points ») */
  extraTimeMinutes?: number;
  /** Périodes de la prolongation (2 : 2 × 15 min au football) ; absent : 1 */
  extraTimePeriods?: number;
  /**
   * Prolongations jouées au plus avant les tirs au but (`extra_time_penalties`) : 2 au handball
   * (deux prolongations de 2 × 5 min) ; absent : 1. Avec `extra_time`, la prolongation se répète.
   */
  extraTimeRounds?: number;
  /**
   * Prolongation « premier à N points » marqués dans la prolongation : 1 = mort subite (rugby à 7),
   * 2 = basket 3x3 ; absent : prolongation au temps.
   */
  extraTimeTarget?: number;
  /** Le match s'arrête dès qu'une équipe atteint ce score dans le temps réglementaire (basket 3x3 : 21) */
  targetPoints?: number;
};

export type ScoreFormat = SetsGamesFormat | SuperTiebreakFormat | SetsPointsFormat | TimedFormat;
export type ScoreFormatType = ScoreFormat["type"];

const int = (min: number, max: number, field: string) => intField(min, max, `core.fields.${field}`);

export const scoreFormatSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("sets_games"),
    setsToWin: int(1, 3, "setsToWin"),
    gamesPerSet: int(1, 12, "gamesPerSet"),
    tiebreakAt: int(1, 12, "tiebreakAt").optional(),
    tiebreakPoints: int(3, 15, "tiebreakPoints").optional(),
    decidingSet: z.enum(["full", "super_tiebreak", "tiebreak"]),
    superTiebreakPoints: int(5, 21, "superTiebreakPoints").optional(),
    decisivePoint: z.boolean().optional(),
  }),
  z.object({ type: z.literal("super_tiebreak"), points: int(5, 21, "superTiebreakPoints") }),
  z.object({
    type: z.literal("sets_points"),
    setsToWin: int(1, 3, "setsToWin"),
    pointsPerSet: int(5, 50, "pointsPerSet"),
    decidingSetPoints: int(5, 50, "decidingSetPoints"),
    winByTwo: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("timed"),
    periods: int(1, 4, "periods"),
    minutes: int(1, 60, "minutesPerPeriod"),
    tiebreak: z.enum(TIEBREAKS),
    extraTimeMinutes: int(1, 30, "extraTimeMinutes").optional(),
    extraTimePeriods: int(1, 2, "extraTimePeriods").optional(),
    extraTimeRounds: int(1, 3, "extraTimeRounds").optional(),
    extraTimeTarget: int(1, 10, "extraTimeTarget").optional(),
    targetPoints: int(5, 200, "targetPoints").optional(),
  }),
]) satisfies z.ZodType<ScoreFormat>;

/** Type de score d'un sport (famille de formats « Personnalisé »). */
export function customFormatType(sport: SportId): "sets_games" | "sets_points" | "timed" {
  if (sport === "tennis" || sport === "padel") return "sets_games";
  if (sport === "volleyball") return "sets_points";
  return "timed";
}

/** Le format appartient bien à la famille du sport. */
export function formatMatchesSport(format: ScoreFormat, sport: SportId): boolean {
  const family = customFormatType(sport);
  if (family === "sets_games") return format.type === "sets_games" || format.type === "super_tiebreak";
  return format.type === family;
}

/** Réglages de prolongation d'un format chronométré (libellés). */
export type ExtraTimeSettings = Pick<TimedFormat, "extraTimeMinutes" | "extraTimePeriods" | "extraTimeRounds" | "extraTimeTarget">;

/**
 * Libellé du départage, selon le sport (tirs au but au football, jets de 7 m au handball…).
 * `extra` : durée de la prolongation (minutes) ou réglages complets de la prolongation.
 */
export function tiebreakLabel(i18n: CoreI18n, tiebreak: Tiebreak, sport: SportId, extra?: number | ExtraTimeSettings): string {
  const { t } = i18n;
  const settings: ExtraTimeSettings = typeof extra === "number" ? { extraTimeMinutes: extra } : (extra ?? {});
  const shootout = t("core.tiebreak.shootout", { sport });
  const extraText = t("core.tiebreak.extraTimeFull", {
    target: settings.extraTimeTarget ?? 0,
    periods: settings.extraTimePeriods ?? 1,
    minutes: settings.extraTimeMinutes ?? 0,
    rounds: tiebreak === "extra_time_penalties" ? (settings.extraTimeRounds ?? 1) : 1,
  });
  return t("core.tiebreak.label", { tiebreak, shootout, extra: extraText });
}

/** Choix proposés pour le départage d'un sport chronométré (sélecteur « Personnalisé »). */
export function tiebreakOptions(sport: SportId): Tiebreak[] {
  if (sport === "basketball") return ["extra_time"];
  return ["penalties", "extra_time", "extra_time_penalties", "none"];
}

/**
 * Libellé d'un format, ex. « 2 sets gagnants + super tie-break », « 2 × 10 min · tirs au but »,
 * « 2 sets gagnants de 25, 3e en 15 ». `knockout` : afficher le départage (phase à élimination).
 */
export function scoreFormatLabel(i18n: CoreI18n, format: ScoreFormat, sport: SportId, knockout = true): string {
  const { t } = i18n;
  const parts: string[] = [];
  switch (format.type) {
    case "super_tiebreak":
      return t("core.format.superTiebreak", { points: format.points });
    case "sets_games": {
      const last = format.setsToWin * 2 - 1;
      parts.push(
        format.setsToWin === 1
          ? t("core.format.oneSetGames", { games: format.gamesPerSet })
          : t("core.format.setsGames", {
              sets: format.setsToWin,
              games: format.gamesPerSet,
              deciding: format.decidingSet,
              last,
              points: format.decidingSet === "super_tiebreak" ? (format.superTiebreakPoints ?? 10) : (format.tiebreakPoints ?? 7),
            }),
      );
      if (format.tiebreakAt && format.tiebreakAt !== format.gamesPerSet) parts.push(t("core.format.tiebreakAt", { games: format.tiebreakAt }));
      if (format.tiebreakPoints && format.tiebreakPoints !== 7) parts.push(t("core.format.tiebreakPoints", { points: format.tiebreakPoints }));
      if (format.decisivePoint !== undefined) parts.push(t("core.format.decisivePoint", { value: format.decisivePoint ? "yes" : "no" }));
      break;
    }
    case "sets_points": {
      const last = format.setsToWin * 2 - 1;
      const deciding = format.decidingSetPoints === format.pointsPerSet ? 0 : format.decidingSetPoints;
      parts.push(
        format.setsToWin === 1
          ? t("core.format.oneSetPoints", { points: format.pointsPerSet })
          : t("core.format.setsPoints", { sets: format.setsToWin, points: format.pointsPerSet, deciding, last }),
      );
      if (format.winByTwo === false) parts.push(t("core.format.noWinByTwo"));
      break;
    }
    case "timed": {
      parts.push(t("core.format.timed", { periods: format.periods, minutes: format.minutes }));
      if (format.targetPoints) parts.push(t("core.format.targetPoints", { points: format.targetPoints }));
      if (knockout || sport === "basketball") parts.push(tiebreakLabel(i18n, format.tiebreak, sport, format));
      break;
    }
  }
  return parts.join(" · ");
}

/** Deux formats identiques (comparaison des réglages, pour retrouver un préréglage). */
export function sameScoreFormat(a: ScoreFormat, b: ScoreFormat): boolean {
  return JSON.stringify(normalizeFormat(a)) === JSON.stringify(normalizeFormat(b));
}

function normalizeFormat(format: ScoreFormat): Record<string, unknown> {
  const entries = Object.entries(format)
    .filter(
      ([key, value]) =>
        value !== undefined &&
        !(key === "tiebreakAt" && format.type === "sets_games" && value === format.gamesPerSet) &&
        !(key === "winByTwo" && value === true) &&
        !(key === "tiebreakPoints" && value === 7) &&
        !(key === "superTiebreakPoints" && value === 10) &&
        !((key === "extraTimePeriods" || key === "extraTimeRounds") && value === 1),
    )
    .sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

/**
 * Adapte un format à la phase : en poules, un sport où le nul est permis n'a pas de départage ;
 * en phase finale, un format chronométré sans départage hérite du départage par défaut du sport.
 */
export function formatForPhase(format: ScoreFormat, opts: { knockout: boolean; allowsDraw: boolean; defaultTiebreak: Tiebreak }): ScoreFormat {
  if (format.type !== "timed") return format;
  if (!opts.knockout && opts.allowsDraw) {
    const { extraTimeMinutes: _m, extraTimePeriods: _p, extraTimeRounds: _r, extraTimeTarget: _t, ...rest } = format;
    return { ...rest, tiebreak: "none" };
  }
  if (opts.knockout && !opts.allowsDraw && format.tiebreak === "none") return { ...format, tiebreak: opts.defaultTiebreak };
  return format;
}

/**
 * Durée estimée d'un match (minutes), arrondie aux 5 minutes : temps de jeu (pauses comprises) + `margin`
 * (échauffement, changement de terrain). Sert à proposer la durée standard du planning, recalculée à chaque
 * changement de format des poules. Repères : padel 2 sets + super tie-break ≈ 70 min de jeu ; football
 * 2 × 45 = 90 min + 15 min de mi-temps ; basket : le chrono s'arrête souvent (temps réel ≈ 1,5 × le temps de jeu).
 */
export function estimateMatchMinutes(format: ScoreFormat, margin = 10, sport?: SportId): number {
  let play: number;
  switch (format.type) {
    case "super_tiebreak":
      play = 15;
      break;
    case "sets_games": {
      // Un set de N jeux compte en moyenne (2N − 1,5) jeux d'environ 3 minutes ; sets gagnants sûrs,
      // plus un demi-set décisif (match serré une fois sur deux).
      const setMinutes = (format.gamesPerSet * 2 - 1.5) * 3;
      const sure = format.setsToWin === 1 ? 1 : format.setsToWin * 2 - 2;
      let deciding = 0;
      if (format.setsToWin > 1) {
        deciding = format.decidingSet === "full" ? setMinutes : format.decidingSet === "super_tiebreak" ? 12 : 8;
      }
      play = sure * setMinutes + deciding * 0.5;
      break;
    }
    case "sets_points": {
      const setMinutes = format.pointsPerSet * 0.9;
      const decidingMinutes = format.decidingSetPoints * 0.9;
      const sets = format.setsToWin === 1 ? 1 : format.setsToWin * 2 - 2;
      play = sets * setMinutes + (format.setsToWin > 1 ? decidingMinutes * 0.5 : 0);
      break;
    }
    case "timed": {
      const stoppages = sport === "basketball" ? 1.5 : 1;
      const halftime = format.minutes >= 40 ? 15 : format.minutes >= 30 ? 10 : format.minutes >= 20 ? 5 : 2;
      let pauses = 0;
      if (format.periods === 2) pauses = halftime;
      else if (format.periods > 2) pauses = (format.periods - 2) * 2 + (format.minutes >= 10 ? 15 : 5);
      play = format.periods * format.minutes * stoppages + pauses;
      break;
    }
  }
  return Math.max(5, Math.round((play + margin) / 5) * 5);
}
