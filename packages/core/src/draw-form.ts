/**
 * État du formulaire « Nouveau tableau / Modifier » partagé par le web et le mobile :
 * valeurs initiales, règles de cohérence (poules, qualifiés, phases), aperçu et préréglages de format.
 */
import { formatDateRange, tournamentWeeks, weekLabel } from "./dates";
import {
  DRAW_LIMITS,
  defaultDrawKind,
  defaultPhaseFormats,
  drawPhases,
  estimateMatches,
  isKnockoutPhase,
  knockoutSummary,
  maxPools,
  phaseLabel,
  poolSummary,
  type DrawPhase,
} from "./draws";
import { consolationPhases } from "./generation";
import { capitalize, type CoreI18n } from "./i18n";
import {
  customFormatType,
  tiebreakLabel,
  tiebreakOptions,
  estimateMatchMinutes,
  formatForPhase,
  sameScoreFormat,
  scoreFormatLabel,
  type ScoreFormat,
} from "./score-formats";
import {
  STANDING_LIMITS,
  availableCriteria,
  criteriaSummary,
  criterionLabel,
  legacyOrder,
  rulesSummary,
  sameRules,
  standingFamily,
  storedStandingRules,
  type StandingCriterion,
  type StandingRules,
} from "./standing-rules";
import { SPORTS, formatOptionName, officialRules, rulesPresetName, sportSheet, type SportId } from "./sports";
import type { DrawContext, DrawInput } from "./tournament-schemas";

export type DrawFormValues = DrawInput & {
  /** L'organisateur a modifié la durée à la main : on ne la recalcule plus depuis le format. */
  matchMinutesTouched: boolean;
};

/** Valeurs d'un nouveau tableau (16 équipes, 4 poules, 8 qualifiés, formats par défaut du sport). */
export function initialDrawValues(context: DrawContext): DrawFormValues {
  const sheet = SPORTS[context.sport];
  const weeks = tournamentWeeks(context.startsOn, context.endsOn);
  const period = weeks.length > 1 ? weeks[0] : { start: context.startsOn, end: context.endsOn };
  const qualified = 8;
  const values: DrawFormValues = {
    name: "",
    kind: defaultDrawKind(context.sport),
    startsOn: period.start,
    endsOn: period.end,
    teamCount: 16,
    poolCount: 4,
    qualifiedCount: qualified,
    pointsWin: officialRules(context.sport).win,
    pointsDraw: sheet.allowsDraw ? officialRules(context.sport).draw : 0,
    pointsLoss: officialRules(context.sport).loss,
    standing: storedStandingRules(officialRules(context.sport)),
    matchMinutes: 60,
    marginMinutes: 10,
    goldenPoint: sheet.participants === "players",
    registrationLink: false,
    formats: defaultPhaseFormats(context.sport, drawPhases(qualified)),
    consolation: "none",
    consolationFormats: {},
    matchMinutesTouched: false,
  };
  return normalizeDrawValues(values, context.sport);
}

/** Reprend un tableau existant dans le formulaire. */
export function drawValuesFrom(draw: Omit<DrawInput, "formats"> & { formats: Partial<Record<DrawPhase, ScoreFormat>> }, sport: SportId): DrawFormValues {
  return normalizeDrawValues({ ...draw, matchMinutesTouched: true }, sport);
}

/**
 * Remet le formulaire en cohérence après une modification :
 * poules ≤ équipes / 3, qualifiés ≤ équipes, un format pour chaque phase (défaut du sport pour
 * une phase nouvelle), durée d'un match recalculée depuis le format des poules tant qu'elle n'a pas été modifiée.
 */
export function normalizeDrawValues(values: DrawFormValues, sport: SportId): DrawFormValues {
  const sheet = SPORTS[sport];
  const teamCount = clamp(values.teamCount, DRAW_LIMITS.teams.min, DRAW_LIMITS.teams.max);
  const poolCount = clamp(values.poolCount, 1, maxPools(teamCount));
  const qualifiedCount = clamp(values.qualifiedCount, DRAW_LIMITS.qualified.min, teamCount);
  const phases = drawPhases(qualifiedCount);
  const defaults = defaultPhaseFormats(sport, phases);
  const formats: Partial<Record<DrawPhase, ScoreFormat>> = {};
  for (const phase of phases) {
    const current = values.formats[phase];
    formats[phase] = current
      ? formatForPhase(current, { knockout: isKnockoutPhase(phase), allowsDraw: sheet.allowsDraw, defaultTiebreak: sheet.defaultTiebreak })
      : defaults[phase];
  }
  // Consolante : un format pour chacune de ses phases (défaut : celui de la phase finale du sport).
  const consolation = values.consolation ?? "none";
  const consolationFormats: Partial<Record<DrawPhase, ScoreFormat>> = {};
  if (consolation !== "none") {
    for (const phase of consolationPhases({ teams: teamCount, qualified: qualifiedCount }, consolation)) {
      const current = values.consolationFormats?.[phase];
      consolationFormats[phase] = current
        ? formatForPhase(current, { knockout: true, allowsDraw: sheet.allowsDraw, defaultTiebreak: sheet.defaultTiebreak })
        : (formats[phase] ?? defaultPhaseFormats(sport, [phase])[phase]);
    }
  }
  const poolFormat = formats.poules;
  const matchMinutes =
    values.matchMinutesTouched || !poolFormat
      ? values.matchMinutes
      : clamp(estimateMatchMinutes(poolFormat, values.marginMinutes, sport), DRAW_LIMITS.matchMinutes.min, DRAW_LIMITS.matchMinutes.max);
  // Point en or du tableau (anciens formats sans réglage propre, LIVE) : celui du format des poules s'il le précise.
  const poolDecisive = poolFormat?.type === "sets_games" ? poolFormat.decisivePoint : undefined;
  return {
    ...values,
    teamCount,
    poolCount,
    qualifiedCount,
    pointsDraw: sheet.allowsDraw ? values.pointsDraw : 0,
    goldenPoint: sheet.participants === "players" ? (poolDecisive ?? values.goldenPoint) : false,
    standing: values.standing ?? null,
    formats,
    consolation,
    consolationFormats,
    matchMinutes,
  };
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Number.isFinite(n) ? Math.round(n) : min));
}

/** Les valeurs envoyées au serveur (sans l'état d'interface). */
export function drawInputFrom(values: DrawFormValues): DrawInput {
  const { matchMinutesTouched: _touched, ...input } = values;
  return input;
}

/** Ligne de réglage « − valeur + » du formulaire. */
export type DrawStepperRow = {
  key: "teamCount" | "poolCount" | "qualifiedCount" | "matchMinutes" | "marginMinutes" | "pointsWin" | "pointsDraw" | "pointsLoss";
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
};

type StepperKey = DrawStepperRow["key"];
type StepperLimits = Omit<DrawStepperRow, "label" | "hint">;

/** Bornes des réglages chiffrés, adaptées au sport (points de nul seulement si le nul existe). */
function stepperLimits(values: DrawFormValues, sport: SportId): { format: StepperLimits[]; points: StepperLimits[]; timing: StepperLimits[] } {
  const sheet = SPORTS[sport];
  const format: StepperLimits[] = [
    { key: "teamCount", value: values.teamCount, min: DRAW_LIMITS.teams.min, max: DRAW_LIMITS.teams.max, step: 1 },
    { key: "poolCount", value: values.poolCount, min: 1, max: maxPools(values.teamCount), step: 1 },
    { key: "qualifiedCount", value: values.qualifiedCount, min: DRAW_LIMITS.qualified.min, max: values.teamCount, step: 1 },
  ];
  const points: StepperLimits[] = [{ key: "pointsWin", value: values.pointsWin, min: 1, max: DRAW_LIMITS.points.max, step: 1 }];
  if (sheet.allowsDraw) points.push({ key: "pointsDraw", value: values.pointsDraw, min: 0, max: DRAW_LIMITS.points.max, step: 1 });
  points.push({ key: "pointsLoss", value: values.pointsLoss, min: 0, max: DRAW_LIMITS.points.max, step: 1 });
  const timing: StepperLimits[] = [
    { key: "matchMinutes", value: values.matchMinutes, min: DRAW_LIMITS.matchMinutes.min, max: DRAW_LIMITS.matchMinutes.max, step: 5 },
    { key: "marginMinutes", value: values.marginMinutes, min: 0, max: 60, step: 5 },
  ];
  return { format, points, timing };
}

/** Réglages chiffrés du tableau avec leurs libellés (« Équipes », « Au moins 3 équipes par poule »…). */
export function drawStepperRows(i18n: CoreI18n, values: DrawFormValues, sport: SportId): { format: DrawStepperRow[]; points: DrawStepperRow[]; timing: DrawStepperRow[] } {
  const kind = values.kind;
  const label = (row: StepperLimits): DrawStepperRow => ({
    ...row,
    label: i18n.t(`core.drawForm.steppers.${row.key}.label`, { kind }),
    hint: i18n.t(`core.drawForm.steppers.${row.key}.hint`, { kind }),
  });
  const rows = stepperLimits(values, sport);
  return { format: rows.format.map(label), points: rows.points.map(label), timing: rows.timing.map(label) };
}

/** Applique un « − / + » sur une ligne. */
export function stepDrawValue(values: DrawFormValues, sport: SportId, key: StepperKey, direction: 1 | -1): DrawFormValues {
  const rows = stepperLimits(values, sport);
  const row = [...rows.format, ...rows.points, ...rows.timing].find((r) => r.key === key);
  if (!row) return values;
  const next = clamp(row.value + direction * row.step, row.min, row.max);
  const touched = key === "matchMinutes" ? true : values.matchMinutesTouched;
  return normalizeDrawValues({ ...values, [key]: next, matchMinutesTouched: touched }, sport);
}

/** Carte « CE TABLEAU » : résumé des poules, phase finale et estimation. */
export function drawPreview(i18n: CoreI18n, values: DrawFormValues, sport: SportId, courtCount: number): {
  summary: string;
  knockout: string;
  estimate: string;
  phases: { phase: DrawPhase; label: string; matches: string; knockout: boolean }[];
  consolationPhases: { phase: DrawPhase; label: string }[];
} {
  const shape = { teams: values.teamCount, pools: values.poolCount, qualified: values.qualifiedCount };
  const matches = estimateMatches(shape);
  const hours = Math.round((matches.total * values.matchMinutes) / 60);
  const period = formatDateRange(i18n, values.startsOn, values.endsOn, false, true);
  const estimate = i18n.t("core.drawForm.estimate", { matches: matches.total, hours, period, courts: courtCount });
  const phases = drawPhases(values.qualifiedCount).map((phase) => {
    const n = matches.byPhase[phase] ?? 0;
    return { phase, label: phaseLabel(i18n, phase), matches: i18n.t("core.drawForm.matchCount", { count: n }), knockout: isKnockoutPhase(phase) };
  });
  const consolation = values.consolation ?? "none";
  return {
    summary: poolSummary(i18n, shape, values.kind),
    knockout: knockoutSummary(i18n, shape),
    estimate,
    phases,
    consolationPhases:
      consolation === "none"
        ? []
        : consolationPhases({ teams: shape.teams, qualified: shape.qualified }, consolation).map((phase) => ({ phase, label: phaseLabel(i18n, phase) })),
  };
}

/** Période d'un tableau en clair : « Semaine 2 », « Tout le tournoi » ou « Du lun. 9 au mar. 10 novembre ». */
export function drawPeriodLabel(i18n: CoreI18n, draw: { startsOn: string; endsOn: string }, tournament: { startsOn: string; endsOn: string }): string {
  const weeks = tournamentWeeks(tournament.startsOn, tournament.endsOn);
  const week = weeks.find((w) => w.start === draw.startsOn && w.end === draw.endsOn);
  if (week && weeks.length > 1) return weekLabel(i18n, week.index);
  if (draw.startsOn === tournament.startsOn && draw.endsOn === tournament.endsOn) return i18n.t("core.dates.wholeTournament");
  return formatDateRange(i18n, draw.startsOn, draw.endsOn, false);
}

/** Raccourcis de période : tout le tournoi, chaque semaine (si plusieurs). */
export function drawPeriodOptions(i18n: CoreI18n, context: DrawContext): { label: string; start: string; end: string }[] {
  const weeks = tournamentWeeks(context.startsOn, context.endsOn).map((w) => ({ label: weekLabel(i18n, w.index), start: w.start, end: w.end }));
  const all = { label: i18n.t("core.dates.wholeTournament"), start: context.startsOn, end: context.endsOn };
  return weeks.length > 1 ? [...weeks, all] : [all];
}

/* ---------- Formats nommés (officiel, options) ---------- */

export type FormatPreset = { index: number; id: string; format: ScoreFormat };
/** `official` : format par défaut du sport (le premier), marqué « (recommandé) ». */
export type FormatOption = FormatPreset & { label: string; official: boolean };

/** Formats nommés d'une phase, celui par défaut en premier (format des poules ou de la phase finale, départage compris). */
export function formatPresets(sport: SportId, phase: DrawPhase): FormatPreset[] {
  const sheet = SPORTS[sport];
  const knockout = isKnockoutPhase(phase);
  return sheet.options.map((option, index) => ({
    index,
    id: option.id,
    format: formatForPhase(knockout ? option.knockout : option.pools, { knockout, allowsDraw: sheet.allowsDraw, defaultTiebreak: sheet.defaultTiebreak }),
  }));
}

/**
 * Liste des formats d'une phase : « Officiel FFF (recommandé) · 2 × 45 min » (au rugby : « Rugby à 7
 * (recommandé) · 2 × 7 min »), « 3x3 FIBA · 1 × 10 min… », puis les autres options (le départage, réglé à part en phase finale, n'est pas répété).
 */
export function formatOptions(i18n: CoreI18n, sport: SportId, phase: DrawPhase): FormatOption[] {
  return formatPresets(sport, phase).map((option) => {
    const label = scoreFormatLabel(i18n, option.format, sport, false);
    const official = option.index === 0;
    const plain = formatOptionName(i18n, sport, option);
    const name = plain && official ? i18n.t("core.formatOption.recommended", { name: plain }) : plain;
    return { ...option, official, label: name ? i18n.t("core.formatOption.label", { name, format: label }) : label };
  });
}

/** Clé de comparaison d'un format : sans le départage pour un format chronométré (réglé à part). */
function presetKey(format: ScoreFormat): ScoreFormat {
  if (format.type !== "timed") return format;
  return { type: "timed", periods: format.periods, minutes: format.minutes, tiebreak: "none", targetPoints: format.targetPoints };
}

/** Format nommé correspondant au format d'une phase, ou -1 (« Personnalisé »). */
export function matchingPreset(sport: SportId, phase: DrawPhase, format: ScoreFormat | undefined): number {
  if (!format) return -1;
  return formatPresets(sport, phase).findIndex((option) => sameScoreFormat(presetKey(option.format), presetKey(format)));
}

/** Choisit un format nommé pour une phase (départage de ce format compris). */
export function applyPreset(sport: SportId, phase: DrawPhase, index: number, current: ScoreFormat | undefined): ScoreFormat {
  const option = formatPresets(sport, phase)[index];
  if (!option) return current ?? SPORTS[sport].options[0].pools;
  return option.format;
}

/**
 * Change le format d'une phase : la durée standard d'un match est de nouveau proposée d'après le format des
 * poules. En choisissant un format nommé pour les poules, le barème associé (rugby à 7, rugby à XV, 3x3,
 * beach-volley ; sinon celui par défaut) est proposé si le barème actuel est un barème nommé.
 */
export function setPhaseFormat(values: DrawFormValues, sport: SportId, phase: DrawPhase, format: ScoreFormat, presetIndex?: number): DrawFormValues {
  let next: DrawFormValues = { ...values, formats: { ...values.formats, [phase]: format } };
  if (phase === "poules") {
    next.matchMinutesTouched = false;
    if (presetIndex !== undefined && presetIndex >= 0 && values.standing !== null && matchingRulesPreset(values, sport) >= 0) {
      const option = sportSheet(sport).options[presetIndex];
      const target = option?.rules ? SPORTS[sport].rulesPresets.findIndex((r) => r.id === option.rules) : 0;
      next = applyRulesPreset(next, sport, Math.max(0, target));
    }
  }
  return normalizeDrawValues(next, sport);
}

/** Format de départ de l'option « Personnalisé » (le format actuel s'il est de la bonne famille). */
export function customFormatStart(sport: SportId, current: ScoreFormat | undefined): ScoreFormat {
  const family = customFormatType(sport);
  if (current && current.type === family) return current;
  if (family === "sets_games") return { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak", decisivePoint: sport === "padel" };
  return SPORTS[sport].options[0].pools;
}

/** Le point en or du tableau reste à régler à part : un format (ancien tableau) ne le précise pas. */
export function needsDrawGoldenPoint(values: Pick<DrawFormValues, "formats" | "consolationFormats">, sport: SportId): boolean {
  if (SPORTS[sport].participants !== "players") return false;
  const all = [...Object.values(values.formats), ...Object.values(values.consolationFormats ?? {})];
  return all.some((f) => f?.type === "sets_games" && f.decisivePoint === undefined);
}

/* ---------- Réglages « Personnalisé » ---------- */

export type CustomFormatField =
  | { key: string; kind: "stepper"; label: string; value: number; min: number; max: number; step: number; suffix?: string }
  | { key: string; kind: "select"; label: string; value: string; options: { value: string; label: string }[] }
  | { key: string; kind: "toggle"; label: string; value: boolean };

/** Prolongation au temps, en mort subite (premier à marquer) ou « premier à N points ». */
export type ExtraTimeMode = "timed" | "sudden_death" | "first_to";

function extraTimeMode(format: Extract<ScoreFormat, { type: "timed" }>): ExtraTimeMode {
  if (!format.extraTimeTarget) return "timed";
  return format.extraTimeTarget === 1 ? "sudden_death" : "first_to";
}

/** Champs du réglage personnalisé d'un format, selon sa famille et la phase. */
export function customFormatFields(i18n: CoreI18n, format: ScoreFormat, sport: SportId, knockout: boolean): CustomFormatField[] {
  const { t } = i18n;
  const field = (key: string) => t(`core.fields.${key}`);
  const minutes = t("core.drawForm.minutesSuffix");
  switch (format.type) {
    case "super_tiebreak":
      return [{ key: "points", kind: "stepper", label: field("superTiebreakPoints"), value: format.points, min: 5, max: 21, step: 1 }];
    case "sets_games": {
      const fields: CustomFormatField[] = [
        { key: "setsToWin", kind: "stepper", label: field("setsToWin"), value: format.setsToWin, min: 1, max: 3, step: 1 },
        { key: "gamesPerSet", kind: "stepper", label: field("gamesPerSet"), value: format.gamesPerSet, min: 1, max: 12, step: 1 },
        { key: "tiebreakAt", kind: "stepper", label: t("core.drawForm.tiebreakAtGames"), value: format.tiebreakAt ?? format.gamesPerSet, min: 1, max: format.gamesPerSet, step: 1 },
        { key: "tiebreakPoints", kind: "stepper", label: field("tiebreakPoints"), value: format.tiebreakPoints ?? 7, min: 3, max: 15, step: 1 },
      ];
      if (format.setsToWin > 1) {
        fields.push({
          key: "decidingSet",
          kind: "select",
          label: t("core.drawForm.decidingSet"),
          value: format.decidingSet,
          options: (["full", "super_tiebreak", "tiebreak"] as const).map((value) => ({ value, label: t(`core.drawForm.decidingSetOptions.${value}`) })),
        });
        if (format.decidingSet === "super_tiebreak") {
          fields.push({ key: "superTiebreakPoints", kind: "stepper", label: field("superTiebreakPoints"), value: format.superTiebreakPoints ?? 10, min: 5, max: 21, step: 1 });
        }
      }
      fields.push({ key: "decisivePoint", kind: "toggle", label: t("core.drawForm.decisivePoint"), value: !!format.decisivePoint });
      return fields;
    }
    case "sets_points": {
      const fields: CustomFormatField[] = [
        { key: "setsToWin", kind: "stepper", label: field("setsToWin"), value: format.setsToWin, min: 1, max: 3, step: 1 },
        { key: "pointsPerSet", kind: "stepper", label: field("pointsPerSet"), value: format.pointsPerSet, min: 5, max: 50, step: 1 },
      ];
      if (format.setsToWin > 1) {
        fields.push({ key: "decidingSetPoints", kind: "stepper", label: field("decidingSetPoints"), value: format.decidingSetPoints, min: 5, max: 50, step: 1 });
      }
      fields.push({ key: "winByTwo", kind: "toggle", label: t("core.drawForm.winByTwo"), value: format.winByTwo !== false });
      return fields;
    }
    case "timed": {
      const fields: CustomFormatField[] = [
        { key: "periods", kind: "stepper", label: field("periods"), value: format.periods, min: 1, max: 4, step: 1 },
        { key: "minutes", kind: "stepper", label: field("minutesPerPeriod"), value: format.minutes, min: 1, max: 60, step: 1, suffix: minutes },
      ];
      if (sport === "basketball") {
        fields.push({ key: "targetPoints", kind: "stepper", label: t("core.drawForm.targetPoints"), value: format.targetPoints ?? 0, min: 0, max: 200, step: 1 });
      }
      const decided = knockout || !SPORTS[sport].allowsDraw;
      if (decided && (format.tiebreak === "extra_time" || format.tiebreak === "extra_time_penalties")) {
        const mode = extraTimeMode(format);
        fields.push({
          key: "extraTimeMode",
          kind: "select",
          label: t("core.drawForm.extraTimeMode"),
          value: mode,
          options: (["timed", "sudden_death", "first_to"] as const).map((value) => ({ value, label: t("core.drawForm.extraTimeModes", { mode: value }) })),
        });
        if (mode === "first_to") {
          fields.push({ key: "extraTimeTarget", kind: "stepper", label: t("core.drawForm.extraTimeTarget"), value: format.extraTimeTarget ?? 2, min: 2, max: 10, step: 1 });
        }
        if (mode !== "first_to") {
          fields.push({ key: "extraTimeMinutes", kind: "stepper", label: t("core.drawForm.extraTimeDuration"), value: format.extraTimeMinutes ?? 5, min: 1, max: 30, step: 1, suffix: minutes });
        }
        if (mode === "timed") {
          fields.push({ key: "extraTimePeriods", kind: "stepper", label: field("extraTimePeriods"), value: format.extraTimePeriods ?? 1, min: 1, max: 2, step: 1 });
        }
        if (format.tiebreak === "extra_time_penalties") {
          fields.push({ key: "extraTimeRounds", kind: "stepper", label: field("extraTimeRounds"), value: format.extraTimeRounds ?? 1, min: 1, max: 3, step: 1 });
        }
      }
      return fields;
    }
  }
}

/**
 * Sélecteur « Si égalité » d'une phase à élimination chronométrée (affiché sous le format) ;
 * null si sans objet (poules, sports en sets, basket où la prolongation est imposée).
 */
export function tiebreakField(i18n: CoreI18n, format: ScoreFormat | undefined, sport: SportId, knockout: boolean): CustomFormatField | null {
  if (!format || format.type !== "timed" || !knockout || sport === "basketball") return null;
  return {
    key: "tiebreak",
    kind: "select",
    label: i18n.t("core.drawForm.ifTied"),
    value: format.tiebreak,
    options: tiebreakOptions(sport).map((t) => ({ value: t, label: capitalize(tiebreakLabel(i18n, t, sport), i18n.locale) })),
  };
}

/** Met à jour un champ du réglage personnalisé (ou le départage). */
export function updateCustomFormat(format: ScoreFormat, key: string, value: number | string | boolean): ScoreFormat {
  if (format.type === "timed" && key === "extraTimeMode") {
    const next = { ...format };
    if (value === "sudden_death") {
      next.extraTimeTarget = 1;
      next.extraTimeMinutes = next.extraTimeMinutes ?? 5;
      delete next.extraTimePeriods;
    } else if (value === "first_to") {
      next.extraTimeTarget = Math.max(2, next.extraTimeTarget ?? 2);
      delete next.extraTimeMinutes;
      delete next.extraTimePeriods;
    } else {
      delete next.extraTimeTarget;
      next.extraTimeMinutes = next.extraTimeMinutes ?? 5;
    }
    return next;
  }
  const next = { ...format, [key]: value } as ScoreFormat;
  if (next.type === "sets_games") {
    if (key === "gamesPerSet" || next.tiebreakAt === next.gamesPerSet) delete next.tiebreakAt;
    if (next.tiebreakPoints === 7) delete next.tiebreakPoints;
    if (next.superTiebreakPoints === 10 || next.decidingSet !== "super_tiebreak") delete next.superTiebreakPoints;
  }
  if (next.type === "sets_points" && key === "winByTwo" && value === true) delete next.winByTwo;
  if (next.type === "timed") {
    if (key === "targetPoints" && !value) delete next.targetPoints;
    if (next.extraTimePeriods === 1) delete next.extraTimePeriods;
    if (next.extraTimeRounds === 1) delete next.extraTimeRounds;
    if (key === "tiebreak") {
      if (value === "penalties" || value === "none") {
        delete next.extraTimeMinutes;
        delete next.extraTimePeriods;
        delete next.extraTimeRounds;
        delete next.extraTimeTarget;
      } else {
        if (!next.extraTimeMinutes && !next.extraTimeTarget) next.extraTimeMinutes = 5;
        if (value === "extra_time") delete next.extraTimeRounds;
      }
    }
  }
  return next;
}

/* ---------- Classement : barème et départage ---------- */

/** Barème et départage du tableau (règles d'origine si le tableau n'en a pas encore). */
export function drawRules(values: Pick<DrawFormValues, "pointsWin" | "pointsDraw" | "pointsLoss" | "standing">, sport: SportId): StandingRules {
  const base = { win: values.pointsWin, draw: values.pointsDraw, loss: values.pointsLoss };
  if (!values.standing) return { ...base, forfeit: 0, tightWin: null, tightLoss: null, offensiveBonus: null, defensiveBonus: null, order: legacyOrder(sport) };
  return { ...base, ...values.standing };
}

function withRules(values: DrawFormValues, sport: SportId, rules: StandingRules): DrawFormValues {
  return normalizeDrawValues({ ...values, pointsWin: rules.win, pointsDraw: rules.draw, pointsLoss: rules.loss, standing: storedStandingRules(rules) }, sport);
}

/** Barème nommé correspondant aux réglages du tableau, ou -1 (personnalisé). */
export function matchingRulesPreset(values: Pick<DrawFormValues, "pointsWin" | "pointsDraw" | "pointsLoss" | "standing">, sport: SportId): number {
  const current = drawRules(values, sport);
  return SPORTS[sport].rulesPresets.findIndex((p) => sameRules({ ...p.rules, draw: SPORTS[sport].allowsDraw ? p.rules.draw : 0 }, current));
}

/** Barèmes proposés : « Officiel FFHB (recommandé) — Victoire 3 · Nul 2 · Défaite 1 · Forfait 0 »… */
export function rulesPresetOptions(i18n: CoreI18n, sport: SportId): { index: number; label: string; official: boolean }[] {
  const sheet = SPORTS[sport];
  return sheet.rulesPresets.map((p, index) => ({
    index,
    official: index === 0,
    label: i18n.t("core.rulesPreset.label", { name: rulesPresetName(i18n, p), official: index === 0 ? "yes" : "no", rules: rulesSummary(i18n, p.rules, sheet.allowsDraw) }),
  }));
}

/** Applique un barème nommé (points et ordre de départage). */
export function applyRulesPreset(values: DrawFormValues, sport: SportId, index: number): DrawFormValues {
  const preset = SPORTS[sport].rulesPresets[index] ?? SPORTS[sport].rulesPresets[0];
  return withRules(values, sport, { ...preset.rules, draw: SPORTS[sport].allowsDraw ? preset.rules.draw : 0 });
}

/** Rappel du barème officiel : « Barème officiel (FFHB) : Victoire 3 · Nul 2 · … — Départage : … ». */
export function officialRulesReminder(i18n: CoreI18n, sport: SportId): string {
  const preset = SPORTS[sport].rulesPresets[0];
  return i18n.t("core.standing.reminder", {
    name: rulesPresetName(i18n, preset),
    rules: rulesSummary(i18n, preset.rules, SPORTS[sport].allowsDraw),
    order: criteriaSummary(i18n, preset.rules.order, sport),
  });
}

/** Champs du barème personnalisé (points, forfait, barème au set décisif, bonus rugby). */
export function rulesFields(i18n: CoreI18n, values: DrawFormValues, sport: SportId): CustomFormatField[] {
  const { t } = i18n;
  const sheet = SPORTS[sport];
  const rules = drawRules(values, sport);
  const pts = (key: string, label: string, value: number, min: number = STANDING_LIMITS.points.min, max: number = STANDING_LIMITS.points.max): CustomFormatField => ({
    key,
    kind: "stepper",
    label,
    value,
    min,
    max,
    step: 1,
  });
  const fields: CustomFormatField[] = [pts("win", t("core.standing.fields.win"), rules.win, 1)];
  if (sheet.allowsDraw) fields.push(pts("draw", t("core.standing.fields.draw"), rules.draw));
  fields.push(pts("loss", t("core.standing.fields.loss"), rules.loss));
  fields.push(pts("forfeit", t("core.standing.fields.forfeit"), rules.forfeit, STANDING_LIMITS.forfeit.min, STANDING_LIMITS.forfeit.max));
  if (standingFamily(sport) !== "timed") {
    const tight = rules.tightWin !== null;
    fields.push({ key: "tight", kind: "toggle", label: t("core.standing.fields.tight"), value: tight });
    if (tight) {
      fields.push(pts("tightWin", t("core.standing.fields.tightWin"), rules.tightWin ?? rules.win));
      fields.push(pts("tightLoss", t("core.standing.fields.tightLoss"), rules.tightLoss ?? rules.loss));
    }
  }
  if (sport === "rugby") {
    const off = rules.offensiveBonus;
    fields.push({
      key: "offensiveKind",
      kind: "select",
      label: t("core.standing.fields.offensive"),
      value: off?.kind ?? "none",
      options: (["none", "try_margin", "tries"] as const).map((value) => ({ value, label: t("core.standing.offensiveKinds", { kind: value }) })),
    });
    if (off) fields.push(pts("offensiveValue", t("core.standing.fields.offensiveValue", { kind: off.kind }), off.value, STANDING_LIMITS.tries.min, STANDING_LIMITS.tries.max));
    fields.push({ key: "defensive", kind: "toggle", label: t("core.standing.fields.defensive"), value: !!rules.defensiveBonus });
    if (rules.defensiveBonus) {
      fields.push(pts("defensiveMargin", t("core.standing.fields.defensiveMargin"), rules.defensiveBonus.margin, STANDING_LIMITS.margin.min, STANDING_LIMITS.margin.max));
    }
  }
  return fields;
}

/** Met à jour un champ du barème. */
export function updateRules(values: DrawFormValues, sport: SportId, key: string, value: number | string | boolean): DrawFormValues {
  const r = { ...drawRules(values, sport) };
  switch (key) {
    case "win":
    case "draw":
    case "loss":
    case "forfeit":
    case "tightWin":
    case "tightLoss":
      r[key] = Number(value);
      break;
    case "tight":
      r.tightWin = value ? Math.max(r.loss, r.win - 1) : null;
      r.tightLoss = value ? Math.min(r.loss + 1, r.win) : null;
      break;
    case "offensiveKind":
      r.offensiveBonus = value === "try_margin" ? { kind: "try_margin", value: 3 } : value === "tries" ? { kind: "tries", value: 4 } : null;
      break;
    case "offensiveValue":
      if (r.offensiveBonus) r.offensiveBonus = { ...r.offensiveBonus, value: Number(value) };
      break;
    case "defensive":
      // Défaite de 7 points ou moins (World Rugby) ; la FFR (5 points) reste un barème nommé.
      r.defensiveBonus = value ? { margin: 7 } : null;
      break;
    case "defensiveMargin":
      r.defensiveBonus = { margin: Number(value) };
      break;
    default:
      return values;
  }
  return withRules(values, sport, r);
}

export type CriterionRow = { criterion: StandingCriterion; label: string; active: boolean; position: number };

/** Critères de départage : ceux retenus dans l'ordre (position 1, 2…), puis ceux non retenus. */
export function criteriaRows(i18n: CoreI18n, values: DrawFormValues, sport: SportId): CriterionRow[] {
  const order = drawRules(values, sport).order;
  const rest = availableCriteria(sport).filter((c) => !order.includes(c));
  return [
    ...order.map((criterion, i) => ({ criterion, label: criterionLabel(i18n, criterion, sport), active: true, position: i + 1 })),
    ...rest.map((criterion) => ({ criterion, label: criterionLabel(i18n, criterion, sport), active: false, position: 0 })),
  ];
}

/** Monte (-1) ou descend (+1) un critère retenu. */
export function moveCriterion(values: DrawFormValues, sport: SportId, criterion: StandingCriterion, direction: -1 | 1): DrawFormValues {
  const r = drawRules(values, sport);
  const order = [...r.order];
  const i = order.indexOf(criterion);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= order.length) return values;
  [order[i], order[j]] = [order[j], order[i]];
  return withRules(values, sport, { ...r, order });
}

/** Retient (à la fin) ou retire un critère (au moins un critère reste). */
export function toggleCriterion(values: DrawFormValues, sport: SportId, criterion: StandingCriterion): DrawFormValues {
  const r = drawRules(values, sport);
  const order = r.order.includes(criterion) ? r.order.filter((c) => c !== criterion) : [...r.order, criterion];
  if (!order.length) return values;
  return withRules(values, sport, { ...r, order });
}
