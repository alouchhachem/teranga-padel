/**
 * Barème et départage du classement des poules d'un tableau.
 *
 * Victoire / nul / défaite sont stockés dans les colonnes `draws.points_per_*` ; le reste dans
 * `draws.standing_rules` (jsonb) : points de l'équipe forfait, barème FIVB (victoire et défaite au set
 * décisif), bonus offensif et défensif (rugby), ordre des critères de départage.
 * `standing_rules` vide (tableaux créés avant ces réglages) = règles d'origine : forfait 0, ni barème au
 * set ni bonus, ordre « points › confrontation directe › différence de sets / buts › jeux / buts marqués ».
 * Mêmes règles en SQL (`pool_standings`).
 */
import { z } from "zod";
import type { CoreI18n } from "./i18n";
import type { SportId } from "./sports";

/** Critères de départage disponibles (le classement se fait dans l'ordre choisi). */
export const STANDING_CRITERIA = [
  "points",
  "wins",
  "head_to_head",
  "main_diff",
  "main_ratio",
  "second_diff",
  "second_ratio",
  "scored",
  "tries",
] as const;
export type StandingCriterion = (typeof STANDING_CRITERIA)[number];

/** Bonus offensif : écart d'essais (FFR : 3 essais de plus) ou nombre d'essais (World Rugby : 4). */
export type OffensiveBonus = { kind: "try_margin" | "tries"; value: number };
/** Bonus défensif : défaite de `margin` points ou moins. */
export type DefensiveBonus = { margin: number };

export type StandingRules = {
  win: number;
  draw: number;
  loss: number;
  /** Points de l'équipe qui perd par forfait (0 ; −1 au football FFF) */
  forfeit: number;
  /** Barème au set décisif (FIVB) : victoire 3-2 / 2-1 ; null : `win` */
  tightWin: number | null;
  /** Défaite au set décisif (2-3 / 1-2) ; null : `loss` */
  tightLoss: number | null;
  offensiveBonus: OffensiveBonus | null;
  defensiveBonus: DefensiveBonus | null;
  order: StandingCriterion[];
};

/** Partie jsonb (`draws.standing_rules`) : tout sauf victoire / nul / défaite. */
export type StoredStandingRules = Omit<StandingRules, "win" | "draw" | "loss">;

export const STANDING_LIMITS = { points: { min: 0, max: 10 }, forfeit: { min: -5, max: 10 }, tries: { min: 1, max: 10 }, margin: { min: 1, max: 30 } };

const criterion = z.enum(STANDING_CRITERIA);
export const storedStandingRulesSchema = z.object({
  forfeit: z.number().int().min(STANDING_LIMITS.forfeit.min).max(STANDING_LIMITS.forfeit.max),
  tightWin: z.number().int().min(0).max(10).nullable(),
  tightLoss: z.number().int().min(0).max(10).nullable(),
  offensiveBonus: z.object({ kind: z.enum(["try_margin", "tries"]), value: z.number().int().min(1).max(10) }).nullable(),
  defensiveBonus: z.object({ margin: z.number().int().min(1).max(30) }).nullable(),
  order: z
    .array(criterion)
    .min(1)
    .max(STANDING_CRITERIA.length)
    .refine((list) => new Set(list).size === list.length),
}) satisfies z.ZodType<StoredStandingRules>;

/** Famille de score d'un sport pour les critères (sets en jeux, sets en points, chronométré). */
export function standingFamily(sport: SportId): "games" | "points" | "timed" {
  if (sport === "tennis" || sport === "padel") return "games";
  if (sport === "volleyball") return "points";
  return "timed";
}

/** Ordre d'origine (tableaux sans `standing_rules`). */
export function legacyOrder(sport: SportId): StandingCriterion[] {
  return standingFamily(sport) === "timed" ? ["points", "head_to_head", "main_diff", "scored"] : ["points", "head_to_head", "main_diff", "second_diff"];
}

/** Règles complètes d'un tableau : colonnes de points + `standing_rules` (null : règles d'origine). */
export function standingRulesOf(sport: SportId, points: { win: number; draw: number; loss: number }, stored: unknown): StandingRules {
  const parsed = stored == null ? null : storedStandingRulesSchema.safeParse(stored);
  const base = { win: points.win, draw: points.draw, loss: points.loss };
  if (!parsed || !parsed.success) {
    return { ...base, forfeit: 0, tightWin: null, tightLoss: null, offensiveBonus: null, defensiveBonus: null, order: legacyOrder(sport) };
  }
  return { ...base, ...parsed.data, order: parsed.data.order.filter((c) => criterionAvailable(sport, c)) };
}

/** Partie à enregistrer dans `standing_rules`. */
export function storedStandingRules(rules: StandingRules): StoredStandingRules {
  const { win: _w, draw: _d, loss: _l, ...stored } = rules;
  return stored;
}

/** Critères proposés pour un sport (les essais : rugby ; les ratios et jeux : sports en sets). */
export function availableCriteria(sport: SportId): StandingCriterion[] {
  return STANDING_CRITERIA.filter((c) => criterionAvailable(sport, c));
}

function criterionAvailable(sport: SportId, c: StandingCriterion): boolean {
  const family = standingFamily(sport);
  if (c === "tries") return sport === "rugby";
  if (family === "timed") return c !== "second_diff" && c !== "second_ratio" && c !== "main_ratio";
  return true;
}

/** Le score final doit-il compter les essais (bonus offensif, critère « essais marqués ») ? */
export function rulesNeedTries(rules: Pick<StandingRules, "offensiveBonus" | "order">): boolean {
  return !!rules.offensiveBonus || rules.order.includes("tries");
}

/** Libellé d'un critère selon le sport (« Différence de buts », « Ratio de sets »…). */
export function criterionLabel(i18n: CoreI18n, criterion: StandingCriterion, sport: SportId): string {
  const family = standingFamily(sport);
  const word = family === "timed" ? (sport === "football" || sport === "handball" ? "goals" : "points") : family === "points" ? "rally" : "games";
  return i18n.t("core.standing.criteria", { criterion, word });
}

/** Ordre de départage en une ligne : « Points › confrontation directe › différence de buts ». */
export function criteriaSummary(i18n: CoreI18n, order: readonly StandingCriterion[], sport: SportId): string {
  return order.map((c, i) => (i === 0 ? criterionLabel(i18n, c, sport) : lowerFirst(criterionLabel(i18n, c, sport), i18n.locale))).join(" › ");
}

function lowerFirst(text: string, locale: string): string {
  // Allemand : les noms gardent leur majuscule.
  if (locale.startsWith("de")) return text;
  return text ? text.charAt(0).toLocaleLowerCase(locale) + text.slice(1) : text;
}

/** Barème en une ligne : « Victoire 3 · Nul 1 · Défaite 0 · Forfait −1 », avec FIVB et bonus. */
export function rulesSummary(i18n: CoreI18n, rules: StandingRules, allowsDraw: boolean): string {
  const { t } = i18n;
  const parts: string[] = [];
  if (rules.tightWin !== null || rules.tightLoss !== null) {
    parts.push(
      t("core.standing.summary.tight", {
        win: rules.win,
        tightWin: rules.tightWin ?? rules.win,
        tightLoss: rules.tightLoss ?? rules.loss,
        loss: rules.loss,
      }),
    );
  } else {
    parts.push(t("core.standing.summary.win", { points: rules.win }));
    if (allowsDraw) parts.push(t("core.standing.summary.draw", { points: rules.draw }));
    parts.push(t("core.standing.summary.loss", { points: rules.loss }));
  }
  parts.push(t("core.standing.summary.forfeit", { points: rules.forfeit }));
  if (rules.offensiveBonus) parts.push(t("core.standing.summary.offensive", rules.offensiveBonus));
  if (rules.defensiveBonus) parts.push(t("core.standing.summary.defensive", rules.defensiveBonus));
  return parts.join(" · ");
}

/** Deux barèmes identiques. */
export function sameRules(a: StandingRules, b: StandingRules): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
