/**
 * Logique pure des tableaux (catégories) d'un tournoi : poules, qualifiés, phases finales,
 * estimation du nombre de matchs, poids des équipes et têtes de série (TS).
 * Utilisée à l'identique par le web, le mobile et (pour le poids/TS) la fonction SQL `draw_teams_ranked`.
 */
import { intlTag, type CoreI18n } from "./i18n";
import { formatForPhase, type ScoreFormat } from "./score-formats";
import { SPORTS, type SportId } from "./sports";

/** Type de tableau : simple (1 joueur), double (2 joueurs), ou équipe nommée (sports collectifs). */
export type DrawKind = "single" | "double" | "team";
export const DRAW_KINDS = ["single", "double", "team"] as const;

/** « Simple », « Double (paires) », « Équipes » ; `short` : « Double ». */
export function drawKindLabel(i18n: CoreI18n, kind: DrawKind, variant: "long" | "short" = "long"): string {
  return i18n.t(variant === "long" ? "core.drawKind.long" : "core.drawKind.short", { kind });
}

/** Types de tableau autorisés pour un sport. */
export function drawKindsFor(sport: SportId): DrawKind[] {
  return SPORTS[sport].participants === "players" ? ["single", "double"] : ["team"];
}

/** Type de tableau proposé par défaut. */
export function defaultDrawKind(sport: SportId): DrawKind {
  return SPORTS[sport].participants === "players" ? "double" : "team";
}

/** Nombre de joueurs saisis par équipe : 1 (simple), 2 (double), liste libre (équipe). */
export function playersPerTeam(kind: DrawKind): 1 | 2 | null {
  return kind === "single" ? 1 : kind === "double" ? 2 : null;
}

/** Nom des inscrits selon le type : « joueurs », « paires » ou « équipes » (accordé au nombre). */
export function participantNoun(i18n: CoreI18n, kind: DrawKind, count = 2): string {
  return i18n.t("core.participants.noun", { kind, count });
}

/** « 16 équipes », « 1 joueur ». */
export function participantCount(i18n: CoreI18n, kind: DrawKind, count: number): string {
  return i18n.t("core.participants.count", { kind, count });
}

/** Phases d'un tableau : poules, barrages, puis tours à élimination (r64 = 32es de finale … r2 = finale). */
export type DrawPhase = "poules" | "barrages" | "r64" | "r32" | "r16" | "r8" | "r4" | "r2";
export const DRAW_PHASES = ["poules", "barrages", "r64", "r32", "r16", "r8", "r4", "r2"] as const;

/** « Poules », « Quarts de finale »… */
export function phaseLabel(i18n: CoreI18n, phase: DrawPhase): string {
  return i18n.t(`core.phases.${phase}`);
}

export const DRAW_LIMITS = {
  teams: { min: 4, max: 128 },
  /** Au moins 3 équipes par poule */
  minPerPool: 3,
  qualified: { min: 2 },
  matchMinutes: { min: 5, max: 240 },
  points: { min: 0, max: 10 },
} as const;

export type DrawShape = { teams: number; pools: number; qualified: number };

/** Nombre maximum de poules pour un nombre d'équipes (au moins 3 équipes par poule). */
export function maxPools(teams: number): number {
  return Math.max(1, Math.floor(teams / DRAW_LIMITS.minPerPool));
}

/** Plus grande puissance de 2 inférieure ou égale à n (taille du tableau final). */
export function bracketSize(qualified: number): number {
  let size = 1;
  while (size * 2 <= qualified) size *= 2;
  return size;
}

/** Taille des poules : `base` équipes, et `extra` poules qui en ont une de plus. */
export function poolSizes(teams: number, pools: number): { base: number; extra: number; sizes: number[] } {
  const p = Math.max(1, pools);
  const base = Math.floor(teams / p);
  const extra = teams % p;
  const sizes = Array.from({ length: p }, (_, i) => (i < extra ? base + 1 : base));
  return { base, extra, sizes };
}

/** « 16 équipes · 4 poules de 4 » / « 18 équipes · 2 poules de 4 et 2 de 5 ». */
export function poolSummary(i18n: CoreI18n, shape: DrawShape, kind: DrawKind = "team"): string {
  const { base, extra } = poolSizes(shape.teams, shape.pools);
  const pools =
    extra === 0
      ? i18n.t("core.draw.poolsEven", { pools: shape.pools, size: base })
      : i18n.t("core.draw.poolsUneven", { pools: shape.pools - extra, size: base, extra, bigger: base + 1 });
  return `${participantCount(i18n, kind, shape.teams)} · ${pools}`;
}

/**
 * Règle de qualification pour un nombre TOTAL de qualifiés : les `perPool` premiers de chaque poule,
 * plus les `best` meilleurs de rang `bestRank` (« Les 2 premiers de chaque poule + les 2 meilleurs 3es »).
 */
export function qualificationRule(shape: DrawShape): {
  perPool: number;
  /** Qualifiés supplémentaires parmi les meilleurs suivants */
  best: number;
  /** Rang de ces meilleurs suivants (3 = meilleurs 3es) */
  bestRank: number;
} {
  const pools = Math.max(1, shape.pools);
  const qualified = Math.max(0, shape.qualified);
  const perPool = Math.floor(qualified / pools);
  const best = qualified - perPool * pools;
  return { perPool, best, bestRank: perPool + 1 };
}

/** « Les 2 premiers de chaque poule + les 2 meilleurs 3es » */
export function qualificationText(i18n: CoreI18n, shape: DrawShape): string {
  const { perPool, best, bestRank } = qualificationRule(shape);
  const pools = Math.max(1, shape.pools);
  if (perPool === 0) return i18n.t("core.qualification.bestFirsts", { count: Math.max(0, shape.qualified) });
  const rule = i18n.t("core.qualification.perPool", { pools, perPool });
  return best > 0 ? i18n.t("core.qualification.plusBest", { rule, best, rank: bestRank }) : rule;
}

/** Phrase de la phase finale : « Les 2 premiers de chaque poule, puis des quarts de finale. » */
export function knockoutSummary(i18n: CoreI18n, shape: DrawShape): string {
  const rule = qualificationText(i18n, shape);
  const size = shape.qualified;
  return [2, 4, 8, 16, 32, 64].includes(size)
    ? i18n.t("core.qualification.thenKnockout", { rule, size: String(size) })
    : i18n.t("core.qualification.withPlayoffs", { rule });
}

/** Phases du tableau pour un nombre de qualifiés : poules, barrages éventuels, puis les tours. */
export function drawPhases(qualified: number): DrawPhase[] {
  const phases: DrawPhase[] = ["poules"];
  if (qualified < 2) return phases;
  // 64 places au plus au premier tour (32es de finale) : au-delà, des barrages.
  const bracket = Math.min(bracketSize(qualified), 64);
  if (qualified > bracket) phases.push("barrages");
  for (let n = bracket; n >= 2; n /= 2) phases.push(`r${n}` as DrawPhase);
  return phases;
}

/** La phase se joue à élimination directe (tout sauf les poules). */
export function isKnockoutPhase(phase: DrawPhase): boolean {
  return phase !== "poules";
}

/** Nombre de matchs de chaque phase et total. */
export function estimateMatches(shape: DrawShape): {
  pools: number;
  playoffs: number;
  knockout: number;
  total: number;
  byPhase: Partial<Record<DrawPhase, number>>;
} {
  const { sizes } = poolSizes(shape.teams, shape.pools);
  const pools = sizes.reduce((sum, n) => sum + (n * (n - 1)) / 2, 0);
  const qualified = shape.qualified >= 2 ? shape.qualified : 0;
  const bracket = qualified ? Math.min(bracketSize(qualified), 64) : 0;
  const playoffs = qualified ? qualified - bracket : 0;
  const byPhase: Partial<Record<DrawPhase, number>> = { poules: pools };
  if (playoffs) byPhase.barrages = playoffs;
  for (let n = bracket; n >= 2; n /= 2) byPhase[`r${n}` as DrawPhase] = n / 2;
  const knockout = qualified ? qualified - 1 : 0;
  return { pools, playoffs, knockout, total: pools + knockout, byPhase };
}

/** Formats par défaut des phases d'un tableau : le format officiel du sport (ou l'option `optionIndex`). */
export function defaultPhaseFormats(sport: SportId, phases: DrawPhase[], optionIndex = 0): Partial<Record<DrawPhase, ScoreFormat>> {
  const sheet = SPORTS[sport];
  const option = sheet.options[optionIndex] ?? sheet.options[0];
  const formats: Partial<Record<DrawPhase, ScoreFormat>> = {};
  for (const phase of phases) {
    const knockout = isKnockoutPhase(phase);
    formats[phase] = formatForPhase(knockout ? option.knockout : option.pools, {
      knockout,
      allowsDraw: sheet.allowsDraw,
      defaultTiebreak: sheet.defaultTiebreak,
    });
  }
  return formats;
}

/* ---------- Poids et têtes de série ---------- */

/**
 * Poids d'une équipe (plus petit = plus forte) :
 * - tennis/padel : somme des seeds des joueurs, ou le seul seed renseigné ; aucun seed → pas de poids ;
 * - sports collectifs : le seed de l'équipe (classement), facultatif.
 */
export function teamWeight(
  kind: DrawKind,
  team: { seed?: number | null; playerSeeds?: readonly (number | null | undefined)[] },
): number | null {
  if (kind === "team") return team.seed ?? null;
  const seeds = (team.playerSeeds ?? []).filter((s): s is number => typeof s === "number");
  return seeds.length ? seeds.reduce((a, b) => a + b, 0) : null;
}

/**
 * Classe les équipes par poids croissant et leur attribue TS1…TSn.
 * Les équipes sans poids viennent en fin de liste, dans l'ordre d'ajout (`position`).
 * Même règle que la fonction SQL `draw_teams_ranked`.
 */
export function rankTeams<T extends { position: number; weight: number | null }>(teams: readonly T[]): (T & { ts: number })[] {
  return [...teams]
    .sort((a, b) => {
      if (a.weight === null && b.weight === null) return a.position - b.position;
      if (a.weight === null) return 1;
      if (b.weight === null) return -1;
      return a.weight - b.weight || a.position - b.position;
    })
    .map((team, index) => ({ ...team, ts: index + 1 }));
}

/**
 * Nom d'une équipe sans traduction : son nom, sinon les joueurs « Martin / Roux », sinon « — »
 * (cas impossible pour une équipe valide). Utilisé par les requêtes, qui ne connaissent pas la langue.
 */
export function playersTeamName(team: { name?: string | null; players: readonly { full_name: string }[] }): string {
  if (team.name && team.name.trim()) return team.name.trim();
  return team.players.map((p) => p.full_name).join(" / ") || "—";
}

/** Nom affiché d'une équipe : son nom, sinon les joueurs « Martin / Roux », sinon « Équipe sans nom ». */
export function teamDisplayName(i18n: CoreI18n, team: { name?: string | null; players: readonly { full_name: string }[] }): string {
  const name = playersTeamName(team);
  return name === "—" ? i18n.t("core.team.unnamed") : name;
}

/** Nombre avec séparateur des milliers de la langue : 1250 → « 1 250 », « 1,250 », « 1.250 ». */
export function formatNumber(locale: string, n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat(intlTag(locale), { useGrouping: true }).format(n);
}

/** Saisie d'un seed : « 1 250 », « 1,250 » ou « 1.250 » → 1250 ; vide → null ; invalide → NaN. */
export function parseSeed(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  // Séparateurs des milliers de toutes les langues : espaces (dont insécables), points, virgules, apostrophes.
  const cleaned = value.replace(/[\s.,'’]/g, "");
  if (!cleaned) return null;
  return /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}
