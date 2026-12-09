/**
 * Validation (zod) des formulaires du tournoi, partagée par le web et le mobile.
 * Les messages sont des clés traduisibles (`msg`), affichées sous les champs avec `translateMessage`.
 */
import { z } from "zod";
import { daysBetween, isIsoDate, isTime, timeToMinutes } from "./dates";
import {
  DRAW_KINDS,
  DRAW_LIMITS,
  DRAW_PHASES,
  drawKindsFor,
  drawPhases,
  maxPools,
  parseSeed,
  type DrawKind,
  type DrawPhase,
} from "./draws";
import { CONSOLATION_MODES, consolationPhases, type ConsolationMode } from "./generation";
import { msg, type CoreI18n } from "./i18n";
import { formatMatchesSport, scoreFormatSchema, type ScoreFormat } from "./score-formats";
import { SPORT_IDS, SPORTS, type SportId } from "./sports";
import { storedStandingRulesSchema, type StoredStandingRules } from "./standing-rules";
import { intField, maxChars, minChars } from "./zod-messages";

export const VISIBILITIES = ["public", "private"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const TOURNAMENT_STATUSES = ["draft", "published"] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];
export const MEMBER_ROLES = ["organizer", "co_organizer", "referee"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** « Organisateur », « Co-organisateur », « Arbitre ». */
export function memberRoleLabel(i18n: CoreI18n, role: MemberRole): string {
  return i18n.t(`core.roles.${role}`);
}

export const MAX_COURTS = 50;

const isoDate = (message: string) =>
  z.string().refine(isIsoDate, { message });

const time = (message: string) =>
  z.string().refine(isTime, { message });

/** Étape 1 : nom, sport, organisateur. */
export const tournamentInfoSchema = z.object({
  name: z.string().trim().min(3, minChars(3)).max(80, maxChars(80)),
  sport: z.enum(SPORT_IDS as [SportId, ...SportId[]], { error: msg("errors.validation.chooseSport") }),
  organizerName: z.string().trim().max(80, maxChars(80)).optional().default(""),
});

const courtName = z.string().trim().min(1, msg("errors.validation.courtName")).max(40, msg("errors.validation.courtNameMax", { max: 40 }));

function uniqueNames(names: string[]) {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.trim().toLocaleLowerCase("fr-FR");
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

const datesAndTimes = {
  startsOn: isoDate(msg("errors.validation.startDateInvalid")),
  endsOn: isoDate(msg("errors.validation.endDateInvalid")),
  venue: z.string().trim().min(2, msg("errors.validation.venueRequired")).max(120, maxChars(120)),
  city: z.string().trim().min(2, msg("errors.validation.cityRequired")).max(80, maxChars(80)),
  firstMatch: time(msg("errors.validation.timeInvalid")),
  lastMatch: time(msg("errors.validation.timeInvalid")),
};

type PlaceShape = { startsOn: string; endsOn: string; firstMatch: string; lastMatch: string };

function checkPlace(data: PlaceShape, ctx: z.RefinementCtx) {
  if (isIsoDate(data.startsOn) && isIsoDate(data.endsOn)) {
    const span = daysBetween(data.startsOn, data.endsOn);
    if (span < 0) ctx.addIssue({ code: "custom", path: ["endsOn"], message: msg("errors.validation.endBeforeStart") });
    else if (span > 365) ctx.addIssue({ code: "custom", path: ["endsOn"], message: msg("errors.validation.oneYearMax") });
  }
  if (isTime(data.firstMatch) && isTime(data.lastMatch) && timeToMinutes(data.lastMatch) <= timeToMinutes(data.firstMatch)) {
    ctx.addIssue({ code: "custom", path: ["lastMatch"], message: msg("errors.validation.lastMatchBeforeFirst") });
  }
}

/** Étape 2 : dates, lieu, terrains (au moins 1, noms uniques), plage horaire. */
export const tournamentPlaceSchema = z
  .object({
    ...datesAndTimes,
    courts: z
      .array(courtName)
      .min(1, msg("errors.validation.courtsRequired"))
      .max(MAX_COURTS, msg("errors.validation.courtsMax", { max: MAX_COURTS }))
      .refine(uniqueNames, msg("errors.validation.courtsDuplicate")),
  })
  .superRefine(checkPlace);

/** Étape 3 : visibilité. */
export const tournamentVisibilitySchema = z.object({
  visibility: z.enum(VISIBILITIES, { error: msg("errors.validation.chooseVisibility") }),
});

/** Assistant complet (récapitulatif → création). */
export const createTournamentSchema = z
  .object({
    ...tournamentInfoSchema.shape,
    ...datesAndTimes,
    courts: z
      .array(courtName)
      .min(1, msg("errors.validation.courtsRequired"))
      .max(MAX_COURTS, msg("errors.validation.courtsMax", { max: MAX_COURTS }))
      .refine(uniqueNames, msg("errors.validation.courtsDuplicate")),
    visibility: z.enum(VISIBILITIES),
  })
  .superRefine(checkPlace);

export type CreateTournamentInput = z.infer<typeof createTournamentSchema>;

/** Paramètres du tournoi (après création) : infos, terrains (avec id s'ils existent), plage horaire par jour. */
export const tournamentSettingsSchema = z
  .object({
    name: tournamentInfoSchema.shape.name,
    organizerName: tournamentInfoSchema.shape.organizerName,
    startsOn: datesAndTimes.startsOn,
    endsOn: datesAndTimes.endsOn,
    venue: datesAndTimes.venue,
    city: datesAndTimes.city,
    visibility: z.enum(VISIBILITIES),
    courts: z
      .array(z.object({ id: z.string().optional(), name: courtName }))
      .min(1, msg("errors.validation.courtsKeepOne"))
      .max(MAX_COURTS, msg("errors.validation.courtsMax", { max: MAX_COURTS }))
      .refine((courts) => uniqueNames(courts.map((c) => c.name)), msg("errors.validation.courtsDuplicate")),
    days: z.array(
      z
        .object({ day: isoDate(msg("errors.validation.dayInvalid")), firstMatch: time(msg("errors.validation.timeInvalid")), lastMatch: time(msg("errors.validation.timeInvalid")) })
        .refine((d) => !isTime(d.firstMatch) || !isTime(d.lastMatch) || timeToMinutes(d.lastMatch) > timeToMinutes(d.firstMatch), {
          message: msg("errors.validation.lastMatchBeforeFirst"),
          path: ["lastMatch"],
        }),
    ),
  })
  .superRefine((data, ctx) => {
    if (isIsoDate(data.startsOn) && isIsoDate(data.endsOn)) {
      const span = daysBetween(data.startsOn, data.endsOn);
      if (span < 0) ctx.addIssue({ code: "custom", path: ["endsOn"], message: msg("errors.validation.endBeforeStart") });
      else if (span > 365) ctx.addIssue({ code: "custom", path: ["endsOn"], message: msg("errors.validation.oneYearMax") });
    }
  });

export type TournamentSettingsInput = z.infer<typeof tournamentSettingsSchema>;

/* ---------- Tableaux ---------- */

const count = (field: string, min: number, max: number) => intField(min, max, `core.fields.${field}`);

/** Contexte d'un tableau : sport et période du tournoi. */
export type DrawContext = { sport: SportId; startsOn: string; endsOn: string };

/**
 * Formulaire « Nouveau tableau / Modifier » : le type, les points, les formats de score et la période
 * dépendent du sport et des dates du tournoi.
 */
export function drawSchema(context: DrawContext) {
  const sheet = SPORTS[context.sport];
  return z
    .object({
      name: z.string().trim().min(1, msg("errors.validation.drawName")).max(60, maxChars(60)),
      kind: z.enum(DRAW_KINDS),
      startsOn: isoDate(msg("errors.validation.startDateInvalid")),
      endsOn: isoDate(msg("errors.validation.endDateInvalid")),
      teamCount: count("teams", DRAW_LIMITS.teams.min, DRAW_LIMITS.teams.max),
      poolCount: count("pools", 1, DRAW_LIMITS.teams.max),
      qualifiedCount: count("qualified", DRAW_LIMITS.qualified.min, DRAW_LIMITS.teams.max),
      pointsWin: count("pointsWin", 1, DRAW_LIMITS.points.max),
      pointsDraw: count("pointsDraw", 0, DRAW_LIMITS.points.max),
      pointsLoss: count("pointsLoss", 0, DRAW_LIMITS.points.max),
      matchMinutes: count("matchMinutes", DRAW_LIMITS.matchMinutes.min, DRAW_LIMITS.matchMinutes.max),
      marginMinutes: count("marginMinutes", 0, 60),
      goldenPoint: z.boolean(),
      standing: storedStandingRulesSchema.nullable().optional(),
      registrationLink: z.boolean().default(false),
      formats: z.partialRecord(z.enum(DRAW_PHASES), scoreFormatSchema),
      consolation: z.enum(CONSOLATION_MODES).default("none"),
      consolationFormats: z.partialRecord(z.enum(DRAW_PHASES), scoreFormatSchema).default({}),
    })
    .superRefine((data, ctx) => {
      if (!drawKindsFor(context.sport).includes(data.kind)) {
        ctx.addIssue({ code: "custom", path: ["kind"], message: msg("errors.validation.drawKindSport", { sport: `@core.sports.${context.sport}.inline` }) });
      }
      if (isIsoDate(data.startsOn) && isIsoDate(data.endsOn)) {
        if (daysBetween(data.startsOn, data.endsOn) < 0) {
          ctx.addIssue({ code: "custom", path: ["endsOn"], message: msg("errors.validation.endBeforeStart") });
        } else if (daysBetween(context.startsOn, data.startsOn) < 0 || daysBetween(data.endsOn, context.endsOn) < 0) {
          ctx.addIssue({ code: "custom", path: ["startsOn"], message: msg("errors.validation.drawPeriod") });
        }
      }
      if (data.poolCount > maxPools(data.teamCount)) {
        ctx.addIssue({ code: "custom", path: ["poolCount"], message: msg("errors.validation.poolsMax", { max: maxPools(data.teamCount) }) });
      }
      if (data.qualifiedCount > data.teamCount) {
        ctx.addIssue({ code: "custom", path: ["qualifiedCount"], message: msg("errors.validation.qualifiedMax") });
      }
      if (!sheet.allowsDraw && data.pointsDraw !== 0) {
        ctx.addIssue({ code: "custom", path: ["pointsDraw"], message: msg("errors.validation.noDraw") });
      }
      if (data.pointsWin <= data.pointsLoss || (sheet.allowsDraw && (data.pointsDraw > data.pointsWin || data.pointsDraw < data.pointsLoss))) {
        ctx.addIssue({ code: "custom", path: ["pointsWin"], message: msg("errors.validation.pointsOrder") });
      }
      const tight = data.standing?.tightWin ?? null;
      const tightLoss = data.standing?.tightLoss ?? null;
      if ((tight !== null && (tight > data.pointsWin || tight < data.pointsLoss)) || (tightLoss !== null && (tightLoss < data.pointsLoss || tightLoss > (tight ?? data.pointsWin)))) {
        ctx.addIssue({ code: "custom", path: ["pointsWin"], message: msg("errors.validation.pointsOrder") });
      }
      if (data.standing?.offensiveBonus || data.standing?.defensiveBonus) {
        if (context.sport !== "rugby") ctx.addIssue({ code: "custom", path: ["standing"], message: msg("errors.validation.bonusRugby") });
      }
      if (data.goldenPoint && sheet.participants !== "players") {
        ctx.addIssue({ code: "custom", path: ["goldenPoint"], message: msg("errors.validation.goldenPoint") });
      }
      if (data.consolation !== "none") {
        for (const phase of consolationPhases({ teams: data.teamCount, qualified: data.qualifiedCount }, data.consolation)) {
          const format = data.consolationFormats[phase];
          if (!format) ctx.addIssue({ code: "custom", path: ["consolationFormats", phase], message: msg("errors.validation.chooseFormat") });
          else if (!formatMatchesSport(format, context.sport)) {
            ctx.addIssue({ code: "custom", path: ["consolationFormats", phase], message: msg("errors.validation.formatSport") });
          }
        }
      }
      for (const phase of drawPhases(data.qualifiedCount)) {
        const format = data.formats[phase];
        if (!format) {
          ctx.addIssue({ code: "custom", path: ["formats", phase], message: msg("errors.validation.chooseFormat") });
        } else if (!formatMatchesSport(format, context.sport)) {
          ctx.addIssue({ code: "custom", path: ["formats", phase], message: msg("errors.validation.formatSport") });
        } else if (format.type === "timed" && phase !== "poules" && !sheet.allowsDraw && format.tiebreak === "none") {
          ctx.addIssue({ code: "custom", path: ["formats", phase], message: msg("errors.validation.tiebreakRequired") });
        }
      }
    });
}

export type DrawInput = {
  name: string;
  kind: DrawKind;
  startsOn: string;
  endsOn: string;
  teamCount: number;
  poolCount: number;
  qualifiedCount: number;
  pointsWin: number;
  pointsDraw: number;
  pointsLoss: number;
  matchMinutes: number;
  marginMinutes: number;
  goldenPoint: boolean;
  /**
   * Barème complet et départage (`draws.standing_rules`) : forfait, barème au set décisif, bonus, ordre des
   * critères. null / absent : règles d'origine (tableaux créés avant ces réglages).
   */
  standing?: StoredStandingRules | null;
  /** Lien public d'inscription activé (les équipes demandent, l'organisateur valide) */
  registrationLink: boolean;
  formats: Partial<Record<DrawPhase, ScoreFormat>>;
  /** Tableau de consolante (désactivé par défaut) et ses formats par phase */
  consolation?: ConsolationMode;
  consolationFormats?: Partial<Record<DrawPhase, ScoreFormat>>;
};

/* ---------- Équipes ---------- */

/** Seed saisi : vide → null ; « 1 250 » → 1250 ; entier ≥ 1. */
export const seedSchema = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((value) => parseSeed(value))
  .refine((value) => value === null || (Number.isInteger(value) && value >= 1 && value <= 1_000_000), {
    message: msg("errors.validation.seed"),
  });

const playerName = z.string().trim().min(2, msg("errors.validation.playerName")).max(80, maxChars(80));

/**
 * Formulaire d'équipe selon le type de tableau :
 * - simple : 1 joueur (+ seed) ; double : 2 joueurs (+ seeds) ;
 * - équipe : nom obligatoire, seed facultatif (classement), joueurs facultatifs sans seed.
 */
export function teamSchema(kind: DrawKind) {
  if (kind === "team") {
    return z.object({
      name: z.string().trim().min(2, msg("errors.validation.teamName")).max(80, maxChars(80)),
      seed: seedSchema,
      players: z
        .array(z.object({ name: z.string().trim().max(80, maxChars(80)) }))
        .max(50, msg("errors.validation.playersMax", { max: 50 }))
        .transform((players) => players.filter((p) => p.name.length > 0).map((p) => ({ name: p.name, seed: null as number | null }))),
    });
  }
  const size = kind === "single" ? 1 : 2;
  return z.object({
    // Double : nom facultatif de la paire (« Les Lions du Lac »), gardé à la modification ; simple : aucun.
    name:
      kind === "double"
        ? z
            .string()
            .trim()
            .max(80, maxChars(80))
            .optional()
            .transform((v) => (v ? v : null) as string | null)
        : z.any().optional().transform(() => null as string | null),
    seed: z.any().optional().transform(() => null as number | null),
    players: z
      .array(z.object({ name: playerName, seed: seedSchema }))
      .length(size, msg("errors.validation.playersExpected", { count: size })),
  });
}

export type TeamInput = { name: string | null; seed: number | null; players: { name: string; seed: number | null }[] };

/**
 * Valide `values` et renvoie les erreurs par chemin complet (« players.1.name », « courts », « formats.r8 »).
 * Variante de `validateForm` pour les formulaires à champs imbriqués.
 */
export function validateFields<S extends z.ZodType>(
  schema: S,
  values: unknown,
): { success: true; data: z.infer<S> } | { success: false; errors: Record<string, string> } {
  const result = schema.safeParse(values);
  if (result.success) return { success: true, data: result.data };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.map(String).join(".") || "form";
    if (!(key in errors)) errors[key] = issue.message;
    // Raccourci : la première erreur d'un tableau est aussi rangée sous la clé du tableau.
    const head = String(issue.path[0] ?? "");
    if (head && !(head in errors)) errors[head] = issue.message;
  }
  return { success: false, errors };
}
