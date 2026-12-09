/**
 * Catalogue des sports supportés : fiche de chaque sport (participants, score, classement,
 * formats de match proposés). Source unique de vérité partagée par le web, le mobile et
 * (via l'enum SQL `public.sport`) la base.
 *
 * Par défaut, un nouveau tableau reçoit le format et le barème OFFICIELS du sport (fédération française
 * quand elle existe : FFT, FFF, FFHB ; sinon FIBA, FIVB), sauf au rugby où le rugby à 7 (World Rugby Sevens),
 * le plus joué en tournoi, est proposé par défaut (le rugby à XV reste une option). Les formats courts de
 * tournoi sont proposés en options ; « Personnalisé » permet tout le reste. Sources et simplifications :
 * `docs/formats-par-sport.md`.
 */
import type { CoreI18n } from "./i18n";
import type { ScoreFormat, SetsGamesFormat, Tiebreak, TimedFormat } from "./score-formats";
import type { StandingCriterion, StandingRules } from "./standing-rules";

/**
 * Qui s'inscrit dans un tableau :
 * - `players` : des joueurs (tennis, padel), tableaux simple (1 joueur) ou double (2 joueurs),
 *   seed par joueur ;
 * - `team` : une équipe nommée (sports collectifs), seed = classement de l'équipe,
 *   liste de joueurs facultative et sans seed.
 */
export type ParticipantMode = "players" | "team";

/**
 * Comment se compte un match :
 * - `sets_games` : sets en jeux (tennis, padel) ;
 * - `sets_points` : sets en points (volley) ;
 * - `goals` : buts sur un temps de jeu (football, handball) ;
 * - `points` : points sur un temps de jeu (basket, rugby).
 */
export type ScoringKind = "sets_games" | "sets_points" | "goals" | "points";

/** Points de classement des poules (victoire / nul / défaite). */
export type StandingPoints = { win: number; draw: number; loss: number };

/**
 * Format nommé proposé dans la liste des formats d'une phase : le format par défaut en tête, marqué
 * « (recommandé) » (« Officiel FFF », « Rugby à 7 »), puis les options (« Format court FFT », « 3x3 FIBA »…).
 * Un format pour les poules et un pour la phase finale (départage compris). `rules` : barème proposé avec ce
 * format (rugby à 7, rugby à XV, 3x3, beach-volley) ; sans `rules`, le barème par défaut (`rulesPresets[0]`).
 */
export type SportFormatOption = { id: string; pools: ScoreFormat; knockout: ScoreFormat; rules?: string };

/** Barème nommé (« Officiel FFHB », « International IHF »…). Le premier est celui par défaut. */
export type StandingRulesPreset = { id: string; rules: StandingRules };

export type SportSheet = {
  icon: string;
  participants: ParticipantMode;
  scoring: ScoringKind;
  /** Match nul possible en poules (jamais en phase finale : il faut un vainqueur). */
  allowsDraw: boolean;
  /** Points du barème par défaut (= `rulesPresets[0]`). */
  standingPoints: StandingPoints;
  /**
   * Formats nommés, celui par défaut en premier (l'officiel, ou le rugby à 7 au rugby) ; l'option
   * « Personnalisé » s'y ajoute. Le barème proposé avec `options[0]` est `rulesPresets[0]`.
   */
  options: readonly SportFormatOption[];
  /** Barèmes nommés, celui par défaut en premier (barème de `options[0]`). */
  rulesPresets: readonly StandingRulesPreset[];
  /** Départage par défaut en phase finale (sports chronométrés) ; `none` sinon. */
  defaultTiebreak: Tiebreak;
};

/* ---------- Formats ---------- */

type GamesExtra = Partial<Pick<SetsGamesFormat, "tiebreakAt" | "decisivePoint" | "tiebreakPoints">>;
const sets = (setsToWin: number, gamesPerSet: number, decidingSet: SetsGamesFormat["decidingSet"], extra: GamesExtra = {}): ScoreFormat => ({
  type: "sets_games",
  setsToWin,
  gamesPerSet,
  decidingSet,
  ...extra,
});

/** Temps de jeu « périodes × minutes » ; le départage ne compte qu'en phase finale (ou sans nul). */
const timed = (periods: number, minutes: number, tiebreak: Tiebreak = "none", extra: Partial<TimedFormat> = {}): ScoreFormat => ({
  type: "timed",
  periods,
  minutes,
  tiebreak,
  ...extra,
});

const volley = (setsToWin: number, pointsPerSet: number, decidingSetPoints: number): ScoreFormat => ({
  type: "sets_points",
  setsToWin,
  pointsPerSet,
  decidingSetPoints,
});

/** Même format en poules et en phase finale. */
const same = (id: string, format: ScoreFormat, rules?: string): SportFormatOption => ({ id, pools: format, knockout: format, rules });

/* ---------- Barèmes ---------- */

const rules = (
  win: number,
  draw: number,
  loss: number,
  order: StandingCriterion[],
  extra: Partial<Omit<StandingRules, "win" | "draw" | "loss" | "order">> = {},
): StandingRules => ({ win, draw, loss, forfeit: 0, tightWin: null, tightLoss: null, offensiveBonus: null, defensiveBonus: null, order, ...extra });

const RACKET_ORDER: StandingCriterion[] = ["wins", "head_to_head", "main_diff", "second_diff"];
const RACKET_RULES: StandingRulesPreset[] = [{ id: "wins", rules: rules(3, 0, 0, RACKET_ORDER) }];

/** Formats FFT (règlements sportifs : formats 1, 2, formats courts à 4 jeux). */
const tennisOptions = (decisive: boolean): SportFormatOption[] => [
  same("fft_short", sets(2, 4, "super_tiebreak", { tiebreakAt: 4, decisivePoint: true })),
  same("one_set_9", sets(1, 9, "full", { tiebreakAt: 8, decisivePoint: decisive })),
  same("one_set_6", sets(1, 6, "full", { decisivePoint: decisive })),
  same("plain", { type: "super_tiebreak", points: 10 }),
];

export const SPORTS = {
  football: {
    icon: "⚽",
    participants: "team",
    scoring: "goals",
    allowsDraw: true,
    standingPoints: { win: 3, draw: 1, loss: 0 },
    // FFF / IFAB : 2 × 45 ; phase finale : prolongation 2 × 15 puis tirs au but.
    options: [
      { id: "official", pools: timed(2, 45), knockout: timed(2, 45, "extra_time_penalties", { extraTimeMinutes: 15, extraTimePeriods: 2 }) },
      { id: "five", pools: timed(1, 10), knockout: timed(1, 10, "penalties") },
      { id: "tournament", pools: timed(1, 15), knockout: timed(1, 15, "penalties") },
      { id: "plain", pools: timed(2, 10), knockout: timed(2, 10, "penalties") },
      { id: "plain", pools: timed(2, 15), knockout: timed(2, 15, "penalties") },
      { id: "seven", pools: timed(2, 20), knockout: timed(2, 20, "penalties") },
    ],
    // FFF : victoire 3, nul 1, défaite 0, forfait 0 (aucun point retiré) ; égalité : confrontation directe,
    // puis différence de buts, buts marqués.
    rulesPresets: [
      { id: "fff", rules: rules(3, 1, 0, ["points", "head_to_head", "main_diff", "scored"]) },
      { id: "fifa", rules: rules(3, 1, 0, ["points", "main_diff", "scored", "head_to_head"]) },
    ],
    defaultTiebreak: "penalties",
  },
  basketball: {
    icon: "🏀",
    participants: "team",
    scoring: "points",
    allowsDraw: false,
    // FIBA : 2 points la victoire, 1 point la défaite, 0 en cas de forfait.
    standingPoints: { win: 2, draw: 0, loss: 1 },
    options: [
      same("official", timed(4, 10, "extra_time", { extraTimeMinutes: 5 })),
      same("fiba_3x3", timed(1, 10, "extra_time", { targetPoints: 21, extraTimeTarget: 2 }), "fiba_3x3"),
      same("plain", timed(2, 10, "extra_time", { extraTimeMinutes: 5 })),
      same("plain", timed(1, 10, "extra_time", { extraTimeMinutes: 5 })),
      same("youth", timed(4, 8, "extra_time", { extraTimeMinutes: 5 })),
    ],
    rulesPresets: [
      { id: "fiba", rules: rules(2, 0, 1, ["points", "head_to_head", "main_diff", "scored"]) },
      // FIBA 3x3 : victoires, confrontation directe, points marqués.
      { id: "fiba_3x3", rules: rules(1, 0, 0, ["wins", "head_to_head", "scored"]) },
    ],
    defaultTiebreak: "extra_time",
  },
  handball: {
    icon: "🤾",
    participants: "team",
    scoring: "goals",
    allowsDraw: true,
    standingPoints: { win: 3, draw: 2, loss: 1 },
    // FFHB / IHF : 2 × 30 ; phase finale : jusqu'à deux prolongations de 2 × 5 min, puis jets de 7 m.
    options: [
      { id: "official", pools: timed(2, 30), knockout: timed(2, 30, "extra_time_penalties", { extraTimeMinutes: 5, extraTimePeriods: 2, extraTimeRounds: 2 }) },
      { id: "plain", pools: timed(2, 20), knockout: timed(2, 20, "extra_time_penalties", { extraTimeMinutes: 5, extraTimePeriods: 2 }) },
      { id: "plain", pools: timed(2, 15), knockout: timed(2, 15, "extra_time_penalties", { extraTimeMinutes: 5, extraTimePeriods: 2 }) },
      { id: "plain", pools: timed(2, 10), knockout: timed(2, 10, "penalties") },
      { id: "plain", pools: timed(1, 15), knockout: timed(1, 15, "penalties") },
    ],
    // FFHB : victoire 3, nul 2, défaite 1, forfait 0 ; option internationale IHF : 2 / 1 / 0.
    rulesPresets: [
      { id: "ffhb", rules: rules(3, 2, 1, ["points", "head_to_head", "main_diff", "scored"]) },
      { id: "ihf", rules: rules(2, 1, 0, ["points", "head_to_head", "main_diff", "scored"]) },
    ],
    defaultTiebreak: "penalties",
  },
  volleyball: {
    icon: "🏐",
    participants: "team",
    scoring: "sets_points",
    allowsDraw: false,
    standingPoints: { win: 3, draw: 0, loss: 0 },
    // FIVB : 3 sets gagnants de 25, 5e set en 15, 2 points d'écart.
    options: [
      same("official", volley(3, 25, 15)),
      same("plain", volley(2, 25, 15)),
      same("plain", volley(1, 25, 25)),
      same("beach", volley(2, 21, 15), "beach"),
      same("plain", volley(2, 15, 15)),
    ],
    rulesPresets: [
      // FIVB : 3-0 / 3-1 : 3 pts ; 3-2 : 2 pts ; 2-3 : 1 pt ; défaite nette : 0. Victoires, points, ratios.
      { id: "fivb", rules: rules(3, 0, 0, ["wins", "points", "main_ratio", "second_ratio", "head_to_head"], { tightWin: 2, tightLoss: 1 }) },
      { id: "simple", rules: rules(3, 0, 0, ["points", "head_to_head", "main_diff", "second_diff"]) },
      // Beach-volley FIVB : victoire 2, défaite 1, forfait 0.
      { id: "beach", rules: rules(2, 0, 1, ["points", "head_to_head", "second_ratio"]) },
    ],
    defaultTiebreak: "none",
  },
  tennis: {
    icon: "🎾",
    participants: "players",
    scoring: "sets_games",
    allowsDraw: false,
    standingPoints: { win: 3, draw: 0, loss: 0 },
    // FFT format n°1 : 2 sets gagnants à 6 jeux, tie-break à 6-6 dans chaque set ; n°2 : super tie-break.
    options: [
      same("official", sets(2, 6, "full", { decisivePoint: false })),
      same("fft_2", sets(2, 6, "super_tiebreak", { decisivePoint: false })),
      ...tennisOptions(false),
    ],
    rulesPresets: RACKET_RULES,
    defaultTiebreak: "none",
  },
  padel: {
    icon: "🎾",
    participants: "players",
    scoring: "sets_games",
    allowsDraw: false,
    standingPoints: { win: 3, draw: 0, loss: 0 },
    // FFT padel : 2 sets à 6 jeux, point décisif, 3e set en super tie-break à 10.
    options: [
      same("official", sets(2, 6, "super_tiebreak", { decisivePoint: true })),
      same("advantage", sets(2, 6, "super_tiebreak", { decisivePoint: false })),
      ...tennisOptions(true),
    ],
    rulesPresets: RACKET_RULES,
    defaultTiebreak: "none",
  },
  rugby: {
    icon: "🏉",
    participants: "team",
    scoring: "points",
    allowsDraw: true,
    // Barème par défaut : celui du rugby à 7 (3 / 2 / 1).
    standingPoints: { win: 3, draw: 2, loss: 1 },
    // Par défaut, rugby à 7 (World Rugby Sevens) : 2 × 7 ; phase finale : prolongation en mort subite par
    // périodes de 5 min (de même à 10 et chez les jeunes). Rugby à XV (World Rugby) : 2 × 40 ; phase finale :
    // prolongation 2 × 10 puis coups de pied au but ; barème World Rugby proposé d'abord, FFR en option.
    options: [
      { id: "sevens", pools: timed(2, 7), knockout: timed(2, 7, "extra_time", { extraTimeMinutes: 5, extraTimeTarget: 1 }), rules: "sevens" },
      {
        id: "fifteens",
        pools: timed(2, 40),
        knockout: timed(2, 40, "extra_time_penalties", { extraTimeMinutes: 10, extraTimePeriods: 2 }),
        rules: "world_rugby",
      },
      { id: "tens", pools: timed(2, 10), knockout: timed(2, 10, "extra_time", { extraTimeMinutes: 5, extraTimeTarget: 1 }), rules: "sevens" },
      { id: "youth", pools: timed(2, 5), knockout: timed(2, 5, "extra_time", { extraTimeMinutes: 5, extraTimeTarget: 1 }), rules: "sevens" },
      { id: "plain", pools: timed(2, 15), knockout: timed(2, 15, "extra_time_penalties", { extraTimeMinutes: 5, extraTimePeriods: 2 }), rules: "world_rugby" },
      { id: "plain", pools: timed(2, 20), knockout: timed(2, 20, "extra_time_penalties", { extraTimeMinutes: 5, extraTimePeriods: 2 }), rules: "world_rugby" },
    ],
    rulesPresets: [
      // Rugby à 7 (World Rugby Sevens), par défaut : victoire 3, nul 2, défaite 1.
      { id: "sevens", rules: rules(3, 2, 1, ["points", "head_to_head", "main_diff", "tries"]) },
      // Rugby à XV, World Rugby (Coupe du monde, Six Nations), proposé d'abord pour le XV : 4 / 2 / 0,
      // bonus offensif à 4 essais, bonus défensif pour une défaite de 7 points ou moins.
      {
        id: "world_rugby",
        rules: rules(4, 2, 0, ["points", "head_to_head", "main_diff", "tries"], { offensiveBonus: { kind: "tries", value: 4 }, defensiveBonus: { margin: 7 } }),
      },
      // Rugby à XV, FFR (championnats) : 4 / 2 / 0, bonus offensif à 3 essais de plus, bonus défensif à 5 points ou moins.
      {
        id: "ffr",
        rules: rules(4, 2, 0, ["points", "head_to_head", "main_diff", "tries"], { offensiveBonus: { kind: "try_margin", value: 3 }, defensiveBonus: { margin: 5 } }),
      },
      { id: "no_bonus", rules: rules(4, 2, 0, ["points", "head_to_head", "main_diff", "tries"]) },
    ],
    defaultTiebreak: "extra_time_penalties",
  },
} as const satisfies Record<string, SportSheet>;

export type SportId = keyof typeof SPORTS;
/** Sports proposés dans l'application : Teranga Padel ne gère que le padel (les autres fiches restent pour le typage). */
export const SPORT_IDS: SportId[] = ["padel"];

export function isSportId(value: unknown): value is SportId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SPORTS, value);
}

/** Fiche d'un sport, typée de façon générale (pratique pour les écrans). */
export function sportSheet(sport: SportId): SportSheet {
  return SPORTS[sport];
}

/** Sport de raquette (tennis, padel) : simple/double, seed par joueur, point décisif. */
export function isPlayersSport(sport: SportId): boolean {
  return SPORTS[sport].participants === "players";
}

/** Nom du sport (« Football », « Fußball »). */
export function sportLabel(i18n: CoreI18n, sport: SportId): string {
  return i18n.t(`core.sports.${sport}.name`);
}

/** Nom du sport dans une phrase (« en padel » ; en allemand, les noms gardent leur majuscule). */
export function sportName(i18n: CoreI18n, sport: SportId): string {
  return i18n.t(`core.sports.${sport}.inline`);
}

/** Phrase d'aide de l'assistant de création. */
export function sportHint(i18n: CoreI18n, sport: SportId): string {
  return i18n.t(`core.sports.${sport}.hint`);
}

/** Sports en sets et jeux : le classement de poule affiche la différence de sets et la différence de jeux. */
export function showsSetAndGameDiff(sport: SportId): boolean {
  return sport === "tennis" || sport === "padel";
}

/** Écart affiché avec son signe : « +2 », « 0 », « -1 ». */
export function signedDiff(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/** Format par défaut du sport (poules et phase finale) : l'officiel, ou le rugby à 7 au rugby. */
export function officialOption(sport: SportId): SportFormatOption {
  return SPORTS[sport].options[0];
}

/** Barème par défaut du sport (nouveaux tableaux) : l'officiel, ou celui du rugby à 7 au rugby. */
export function officialRules(sport: SportId): StandingRules {
  return SPORTS[sport].rulesPresets[0].rules;
}

/** Nom d'un format nommé (« Officiel FFF », « Rugby à 7 », « 3x3 FIBA »…) ; null pour une option sans nom. */
export function formatOptionName(i18n: CoreI18n, sport: SportId, option: Pick<SportFormatOption, "id">): string | null {
  if (option.id === "plain") return null;
  return i18n.t("core.formatOption.name", { id: option.id, sport });
}

/** Nom d'un barème nommé (« Officiel FFHB », « International IHF »…). */
export function rulesPresetName(i18n: CoreI18n, preset: Pick<StandingRulesPreset, "id">): string {
  return i18n.t("core.rulesPreset.name", { id: preset.id });
}
