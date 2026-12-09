/**
 * Affichage sur écran (TV) — lot 7 : réglages de l'affichage et logique pure de l'écran public
 * `/t/<slug>/ecran` (rotation des écrans, état des terrains, prochains matchs, derniers résultats,
 * bandeau, QR code). Partagé par le site (écran et réglages) et l'app (réglages).
 *
 * Un tournoi a pour l'instant un seul affichage : ses réglages sont stockés dans
 * `tournaments.display_settings` (jsonb). Le type `DisplaySettings` décrit UN affichage : plusieurs
 * affichages par tournoi (entrée, buvette…) pourront être rangés dans une table dédiée avec le même jsonb.
 */
import qrcode from "qrcode-generator";
import { z } from "zod";
import { boardDays, type BoardMatch, type TournamentBoard } from "./board";
import { isThemeId, type ThemeId } from "./brand";
import type { CoreI18n } from "./i18n";
import { absoluteMinutes, defaultPlanningDay } from "./planning";
import { formatScore, type MatchFinish, type MatchScore } from "./scores";
import { maxChars } from "./zod-messages";

/* ---------- Réglages ---------- */

/** Écrans de la rotation, dans leur ordre d'affichage (fixe). */
/** « partners » : écran « Partenaires » (sponsors du tournoi), seulement s'il y a au moins un sponsor. */
export const DISPLAY_SCREENS = ["courts", "standings", "schedule", "results", "predictions", "partners", "poster"] as const;
export type DisplayScreenKind = (typeof DISPLAY_SCREENS)[number];

/** Vitesse de défilement de la bande des terrains (rem par seconde, 1 rem = 16 px en 1920×1080). */
export const SCROLL_SPEEDS = ["slow", "normal", "fast"] as const;
export type ScrollSpeed = (typeof SCROLL_SPEEDS)[number];
export const SCROLL_SPEED_REM: Record<ScrollSpeed, number> = { slow: 3, normal: 5, fast: 8 };

/** Durée de chaque écran (secondes) : bornes, pas du sélecteur et valeur par défaut. */
export const SCREEN_SECONDS = { min: 5, max: 120, step: 5, default: 20 } as const;
export const ANNOUNCEMENT_MAX = 280;
/** Thème par défaut de l'écran : un thème sombre se lit mieux de loin. */
export const DISPLAY_DEFAULT_THEME: ThemeId = "stade";
/** Au-delà de ce nombre de terrains, la bande défile ; sinon, grille fixe. */
export const COURT_GRID_MAX = 4;
/** Rafraîchissement des données de l'écran (secondes). */
export const DISPLAY_REFRESH_SECONDS = 20;

export type DisplaySettings = {
  /** Écrans activés (l'ordre reste celui de DISPLAY_SCREENS). */
  screens: Record<DisplayScreenKind, boolean>;
  /** Tableaux de l'écran « Classements » ; null : tous les tableaux avec des poules. */
  standingsDrawIds: string[] | null;
  screenSeconds: number;
  scrollSpeed: ScrollSpeed;
  /** Texte d'annonce du bandeau (vide : pas d'annonce). */
  announcement: string;
  /** Ajouter au bandeau les scores en direct et les derniers résultats. */
  tickerResults: boolean;
  theme: ThemeId;
};

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  screens: { courts: true, standings: true, schedule: false, results: false, predictions: false, partners: true, poster: false },
  standingsDrawIds: null,
  screenSeconds: SCREEN_SECONDS.default,
  scrollSpeed: "normal",
  announcement: "",
  tickerResults: true,
  theme: DISPLAY_DEFAULT_THEME,
};

const themeSchema = z.string().refine(isThemeId) as unknown as z.ZodType<ThemeId>;

/** Schéma d'enregistrement (formulaires web et mobile ; la base vérifie aussi la forme). */
export const displaySettingsSchema = z.object({
  screens: z.object({
    courts: z.boolean(),
    standings: z.boolean(),
    schedule: z.boolean(),
    results: z.boolean(),
    predictions: z.boolean(),
    partners: z.boolean(),
    poster: z.boolean(),
  }),
  standingsDrawIds: z.array(z.uuid()).max(50).nullable(),
  screenSeconds: z.number().int().min(SCREEN_SECONDS.min).max(SCREEN_SECONDS.max),
  scrollSpeed: z.enum(SCROLL_SPEEDS),
  announcement: z.string().trim().max(ANNOUNCEMENT_MAX, maxChars(ANNOUNCEMENT_MAX)),
  tickerResults: z.boolean(),
  theme: themeSchema,
}) satisfies z.ZodType<DisplaySettings>;

/**
 * Réglages lus en base : chaque valeur absente ou invalide prend sa valeur par défaut
 * (jsonb vide `{}` = réglages par défaut).
 */
export function parseDisplaySettings(value: unknown): DisplaySettings {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const d = DEFAULT_DISPLAY_SETTINGS;
  const pick = <T>(schema: z.ZodType<T>, v: unknown, fallback: T): T => {
    const r = schema.safeParse(v);
    return r.success ? r.data : fallback;
  };
  const screensRaw = raw.screens && typeof raw.screens === "object" ? (raw.screens as Record<string, unknown>) : {};
  const screens = Object.fromEntries(DISPLAY_SCREENS.map((k) => [k, typeof screensRaw[k] === "boolean" ? screensRaw[k] : d.screens[k]])) as DisplaySettings["screens"];
  return {
    screens,
    standingsDrawIds: pick(displaySettingsSchema.shape.standingsDrawIds, raw.standingsDrawIds, d.standingsDrawIds),
    screenSeconds: pick(displaySettingsSchema.shape.screenSeconds, raw.screenSeconds, d.screenSeconds),
    scrollSpeed: pick(displaySettingsSchema.shape.scrollSpeed, raw.scrollSpeed, d.scrollSpeed),
    announcement: pick(z.string().max(ANNOUNCEMENT_MAX), raw.announcement, d.announcement).trim(),
    tickerResults: pick(z.boolean(), raw.tickerResults, d.tickerResults),
    theme: pick(themeSchema, raw.theme, d.theme),
  };
}

/** Durée suivante du sélecteur « − / + » (pas de 5 s, bornée). */
export function stepScreenSeconds(value: number, direction: 1 | -1): number {
  const next = Math.round(value / SCREEN_SECONDS.step) * SCREEN_SECONDS.step + direction * SCREEN_SECONDS.step;
  return Math.min(SCREEN_SECONDS.max, Math.max(SCREEN_SECONDS.min, next));
}

/* ---------- Rotation ---------- */

export type DisplayScreen =
  | { kind: "courts" }
  | { kind: "standings"; drawId: string }
  | { kind: "schedule" }
  | { kind: "results" }
  | { kind: "predictions"; drawId: string }
  | { kind: "partners" }
  | { kind: "poster" };

/** Tableaux affichés dans « Classements » : ceux choisis (tous si aucun choix) qui ont des poules. */
export function standingsDraws(board: Pick<TournamentBoard, "draws" | "pools">, settings: Pick<DisplaySettings, "standingsDrawIds">): string[] {
  const withPools = board.draws.filter((d) => board.pools.some((p) => p.drawId === d.id)).map((d) => d.id);
  if (!settings.standingsDrawIds) return withPools;
  const chosen = new Set(settings.standingsDrawIds);
  return withPools.filter((id) => chosen.has(id));
}

/**
 * Écrans de la rotation, dans l'ordre fixe : Terrains, Classements (un écran par tableau), Programme,
 * Résultats, Top 5 des pronostiqueurs (un écran par tableau ouvert aux pronostics qui a des participants,
 * `predictionDrawIds`), Partenaires (s'il y a des sponsors, `sponsorCount`), Affiche. Aucun écran utilisable →
 * l'écran Terrains seul.
 */
export function displayScreens(
  settings: DisplaySettings,
  board: Pick<TournamentBoard, "draws" | "pools">,
  predictionDrawIds: readonly string[] = [],
  sponsorCount = 0,
): DisplayScreen[] {
  const out: DisplayScreen[] = [];
  for (const kind of DISPLAY_SCREENS) {
    if (!settings.screens[kind]) continue;
    if (kind === "standings") for (const drawId of standingsDraws(board, settings)) out.push({ kind, drawId });
    else if (kind === "predictions") for (const drawId of predictionDrawIds) out.push({ kind, drawId });
    else if (kind === "partners") {
      if (sponsorCount > 0) out.push({ kind });
    }
    else out.push({ kind });
  }
  return out.length ? out : [{ kind: "courts" }];
}

/**
 * Écran affiché à un instant : la rotation suit l'horloge (même écran sur toutes les télés d'un
 * tournoi, aucun état à garder), avec le délai avant le prochain changement. Un seul écran : pas de rotation.
 */
export function rotationAt(count: number, seconds: number, epochMs: number): { index: number; nextInMs: number | null } {
  if (count <= 1) return { index: 0, nextInMs: null };
  const period = Math.max(1, seconds) * 1000;
  const slot = Math.floor(epochMs / period);
  return { index: ((slot % count) + count) % count, nextInMs: (slot + 1) * period - epochMs };
}

/** Durée d'un tour complet de la rotation (secondes). */
export function rotationCycleSeconds(count: number, seconds: number): number {
  return Math.max(1, count) * seconds;
}

/* ---------- Jour affiché ---------- */

/** Jour dont l'écran montre les terrains : aujourd'hui pendant le tournoi, sinon le prochain jour, sinon le dernier. */
export function displayDay(board: Pick<TournamentBoard, "days">, today: string): string | null {
  return defaultPlanningDay(boardDays(board as TournamentBoard), today);
}

/* ---------- Terrains ---------- */

export type CourtCard = {
  courtId: string;
  name: string;
  /** `live` : match en cours ; `next` : prochain match prévu ; `free` : plus de match ce jour-là. */
  state: "live" | "next" | "free";
  match: BoardMatch | null;
};

const placedAt = (m: BoardMatch) => (m.day !== null && m.start !== null ? absoluteMinutes(m.day, m.start) : Number.MAX_SAFE_INTEGER);

/**
 * Bande des terrains : pour chaque terrain, le match en cours (statut `in_progress`, démarré à la main),
 * sinon le prochain match prévu le jour affiché (même en retard), sinon « libre ».
 * Terrains en direct d'abord, puis les autres, dans l'ordre des terrains.
 */
export function displayCourts(board: TournamentBoard, day: string | null): CourtCard[] {
  const cards = board.courts.map<CourtCard>((court) => {
    const list = board.matches.filter((m) => m.courtId === court.id && m.status !== "cancelled").sort((a, b) => placedAt(a) - placedAt(b));
    const live = list.find((m) => m.status === "in_progress");
    if (live) return { courtId: court.id, name: court.name, state: "live", match: live };
    const next = day ? list.find((m) => m.status === "scheduled" && m.day === day && m.start !== null) : undefined;
    return { courtId: court.id, name: court.name, state: next ? "next" : "free", match: next ?? null };
  });
  return [...cards.filter((c) => c.state === "live"), ...cards.filter((c) => c.state !== "live")];
}

/** La bande des terrains défile au-delà de 4 terrains ; sinon, grille fixe. */
export function courtsScroll(count: number): boolean {
  return count > COURT_GRID_MAX;
}

/** Durée d'un tour de la bande (secondes) : largeur d'une carte (marge comprise, en rem) × nombre / vitesse. */
export function bandDurationSeconds(count: number, cardRem: number, speed: ScrollSpeed): number {
  return Math.max(10, Math.round((count * cardRem) / SCROLL_SPEED_REM[speed]));
}

/* ---------- Programme et résultats ---------- */

/**
 * Prochains matchs, tous terrains : matchs planifiés pas encore commencés du jour affiché et des jours
 * suivants, par heure puis par terrain.
 */
export function upcomingMatches(board: TournamentBoard, day: string | null): BoardMatch[] {
  if (!day) return [];
  const courtIndex = new Map(board.courts.map((c, i) => [c.id, i]));
  return board.matches
    .filter((m) => m.status === "scheduled" && m.courtId && m.day !== null && m.start !== null && m.day >= day)
    .sort((a, b) => placedAt(a) - placedAt(b) || (courtIndex.get(a.courtId ?? "") ?? 0) - (courtIndex.get(b.courtId ?? "") ?? 0));
}

/**
 * Derniers résultats : matchs terminés, du plus récent au plus ancien (heure prévue ; il n'y a pas
 * d'heure de fin enregistrée). Les matchs terminés non planifiés viennent en dernier.
 */
export function recentResults(board: TournamentBoard): BoardMatch[] {
  return board.matches
    .filter((m) => m.status === "finished" && m.teamA && m.teamB)
    .sort((a, b) => {
      const pa = placedAt(a);
      const pb = placedAt(b);
      if (pa !== pb) return pa === Number.MAX_SAFE_INTEGER ? 1 : pb === Number.MAX_SAFE_INTEGER ? -1 : pb - pa;
      return b.number - a.number;
    });
}

/** Résultat lisible : vainqueur, perdant et score vu du vainqueur (nul : équipe A puis B). */
export function resultView(
  i18n: CoreI18n,
  board: TournamentBoard,
  match: BoardMatch,
  teamName: (id: string | null) => string,
): { winner: string; loser: string; score: string; drawn: boolean; finish: MatchFinish } {
  const finish = match.finish ?? "played";
  const drawn = !match.winner;
  const flip = !drawn && match.winner === match.teamB;
  const [w, l] = flip ? [match.teamB, match.teamA] : [match.teamA, match.teamB];
  return {
    winner: teamName(w),
    loser: teamName(l),
    score: finish === "walkover" ? "" : formatScore(i18n, match.score, board.tournament.sport, flip),
    drawn,
    finish,
  };
}

/**
 * Colonnes du score d'un match (carte d'un terrain) : jeux de chaque set (sets), ou buts / points.
 * Aujourd'hui un match en cours n'a pas encore de score : les colonnes sont vides. Le LIVE scoring (lot 5)
 * n'aura qu'à fournir le score en cours (et, s'il le faut, les points du jeu) pour les remplir.
 */
export function scoreColumns(score: MatchScore | null, points?: [string, string] | null): { a: string[]; b: string[] } {
  const a: string[] = [];
  const b: string[] = [];
  if (score?.kind === "sets") {
    for (const [x, y] of score.sets) {
      a.push(String(x));
      b.push(String(y));
    }
  } else if (score?.kind === "goals") {
    a.push(String(score.a));
    b.push(String(score.b));
  }
  if (points) {
    a.push(points[0]);
    b.push(points[1]);
  }
  return { a, b };
}

/** Contenu du bandeau : matchs en direct et derniers résultats (si l'option est cochée), annonce. */
export function tickerContent(
  board: TournamentBoard,
  settings: Pick<DisplaySettings, "announcement" | "tickerResults">,
  resultCount = 5,
): { live: BoardMatch[]; results: BoardMatch[]; announcement: string } {
  const courtIndex = new Map(board.courts.map((c, i) => [c.id, i]));
  const live = settings.tickerResults
    ? board.matches.filter((m) => m.status === "in_progress").sort((a, b) => (courtIndex.get(a.courtId ?? "") ?? 99) - (courtIndex.get(b.courtId ?? "") ?? 99))
    : [];
  const results = settings.tickerResults ? recentResults(board).slice(0, resultCount) : [];
  return { live, results, announcement: settings.announcement.trim() };
}

/* ---------- En-tête ---------- */

/**
 * Initiales du tournoi (pastille de l'en-tête) : premières lettres des mots, sans les petits mots
 * en minuscules (« de », « du », « des »…), 3 lettres au plus. « Open de padel du Lac » → « OPL ».
 */
export function tournamentInitials(name: string): string {
  const words = name
    .split(/[\s\-–—/·.,:]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter(Boolean);
  const significant = words.filter((w) => !(w.length <= 3 && w === w.toLowerCase() && /\p{L}/u.test(w)));
  const list = significant.length ? significant : words;
  return list
    .slice(0, 3)
    .map((w) => w.charAt(0))
    .join("")
    .toLocaleUpperCase();
}

/* ---------- Adresses ---------- */

/** Page publique du tournoi (QR code de l'en-tête). */
export function publicTournamentPath(publicSlug: string): string {
  return `/t/${publicSlug}`;
}

/** Écran TV du tournoi. */
export function displayPath(publicSlug: string): string {
  return `/t/${publicSlug}/ecran`;
}

/** Adresse absolue d'un chemin du site. */
export function siteUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}${path}`;
}

/** Adresse sans « https:// » (affichée sous le QR code, dans les réglages). */
export function displayableUrl(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/* ---------- QR code ---------- */

/**
 * QR code d'un texte (adresse), calculé localement (aucun service externe) : nombre de modules par côté
 * et chemin SVG des modules foncés (une ligne horizontale par suite de modules), à dessiner dans un
 * `viewBox="0 0 size size"` (prévoir une marge claire de 2 à 4 modules autour).
 */
export function qrCode(text: string): { size: number; path: string } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!qr.isDark(y, x)) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < size && qr.isDark(y, x + run)) run++;
      path += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { size, path };
}
