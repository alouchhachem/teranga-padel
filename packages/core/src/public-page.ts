/**
 * Page publique du tournoi (visiteurs) — lot 6 : réglages de la page (présentation, couleurs, sections,
 * adresse, contact), onglets, programme du jour, avancement des tableaux, bloc « Mes matchs » du joueur
 * connecté et fichier d'agenda (.ics) de ses matchs. Partagé par le site (`/t/<slug>`) et l'app.
 *
 * Les réglages sont stockés dans `tournaments.public_page` (jsonb, `{}` = valeurs par défaut).
 */
import { z } from "zod";
import { boardPlanning, boardTeamName, matchSides, matchStage, type BoardMatch, type BoardTeam, type TournamentBoard } from "./board";
import { THEME_IDS, isThemeId, type TournamentTheme } from "./brand";
import { msg, type CoreI18n } from "./i18n";
import { absoluteMinutes, defaultPlanningDay, isoFromLocal, matchDuration } from "./planning";
import { teamJourney, type JourneyStep } from "./share";
import { drawChampion } from "./standings";
import { maxChars } from "./zod-messages";

/* ---------- Réglages ---------- */

/** Sections que l'organisateur peut masquer (maquette Public-Parametres), dans l'ordre des réglages. */
export const PUBLIC_SECTIONS = ["programme", "results", "draws", "teams", "infos"] as const;
export type PublicSection = (typeof PUBLIC_SECTIONS)[number];

/**
 * Onglets de la page, dans l'ordre (« Programme » regroupe programme, direct et résultats ; « Pronostics »
 * n'apparaît que si l'organisateur les a activés).
 */
export const PUBLIC_TABS = ["programme", "draws", "predictions", "teams", "photos", "infos"] as const;
export type PublicTab = (typeof PUBLIC_TABS)[number];

/** Couleurs de la page : celles du visiteur, ou l'un des 4 thèmes imposé. */
export const TOURNAMENT_THEMES: TournamentTheme[] = ["visitor", ...THEME_IDS];

export const DESCRIPTION_MAX = 1000;
export const PUBLIC_TEXT_MAX = 160;
/** Relecture des données quand des matchs sont en direct ou prévus aujourd'hui (secondes). */
export const PUBLIC_REFRESH_SECONDS = 30;

export type PublicPageSettings = {
  /** Présentation (texte libre, retours à la ligne permis) */
  description: string;
  theme: TournamentTheme;
  sections: Record<PublicSection, boolean>;
  /** Adresse du lieu (rue, code postal) : lien « Itinéraire » avec le nom du lieu et la ville */
  address: string;
  /** Contact de l'organisateur : e-mail, téléphone ou site (lien adapté) */
  contact: string;
};

export const DEFAULT_PUBLIC_PAGE: PublicPageSettings = {
  description: "",
  theme: "visitor",
  sections: { programme: true, results: true, draws: true, teams: true, infos: true },
  address: "",
  contact: "",
};

const tournamentThemeSchema = z.string().refine((v) => v === "visitor" || isThemeId(v)) as unknown as z.ZodType<TournamentTheme>;

/** Schéma d'enregistrement (formulaires web et mobile ; la base vérifie aussi la forme). */
export const publicPageSchema = z.object({
  description: z.string().trim().max(DESCRIPTION_MAX, maxChars(DESCRIPTION_MAX)),
  theme: tournamentThemeSchema,
  sections: z.object({ programme: z.boolean(), results: z.boolean(), draws: z.boolean(), teams: z.boolean(), infos: z.boolean() }),
  address: z.string().trim().max(PUBLIC_TEXT_MAX, maxChars(PUBLIC_TEXT_MAX)),
  contact: z.string().trim().max(PUBLIC_TEXT_MAX, maxChars(PUBLIC_TEXT_MAX)),
}) satisfies z.ZodType<PublicPageSettings>;

/** Réglages lus en base : chaque valeur absente ou invalide prend sa valeur par défaut. */
export function parsePublicPage(value: unknown): PublicPageSettings {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const d = DEFAULT_PUBLIC_PAGE;
  const text = (v: unknown, max: number, fallback: string) => (typeof v === "string" && v.length <= max ? v.trim() : fallback);
  const sectionsRaw = raw.sections && typeof raw.sections === "object" ? (raw.sections as Record<string, unknown>) : {};
  const sections = Object.fromEntries(
    PUBLIC_SECTIONS.map((k) => [k, typeof sectionsRaw[k] === "boolean" ? sectionsRaw[k] : d.sections[k]]),
  ) as PublicPageSettings["sections"];
  const theme = tournamentThemeSchema.safeParse(raw.theme);
  return {
    description: text(raw.description, DESCRIPTION_MAX, d.description),
    theme: theme.success ? theme.data : d.theme,
    sections,
    address: text(raw.address, PUBLIC_TEXT_MAX, d.address),
    contact: text(raw.contact, PUBLIC_TEXT_MAX, d.contact),
  };
}

/** Onglets affichés selon les sections (au moins « Infos », qui donne toujours le lieu et les dates) et les pronostics. */
export function publicTabs(settings: Pick<PublicPageSettings, "sections">, options: { predictions?: boolean; photos?: boolean } = {}): PublicTab[] {
  const s = settings.sections;
  const tabs: PublicTab[] = [];
  if (s.programme || s.results) tabs.push("programme");
  if (s.draws) tabs.push("draws");
  if (options.predictions) tabs.push("predictions");
  if (s.teams) tabs.push("teams");
  if (options.photos) tabs.push("photos");
  if (s.infos || !tabs.length) tabs.push("infos");
  return tabs;
}

/* ---------- Adresse de la page ---------- */

/** Fin de l'adresse `/t/<slug>` : 4 à 64 caractères, minuscules, chiffres et tirets (même règle que la base). */
export const publicSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{4,64}$/, msg("errors.validation.publicSlug"));

/** Saisie libre → adresse possible : « Open du Lac 2026 » → « open-du-lac-2026 ». */
export function slugFromText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64);
}

/* ---------- Lieu et contact ---------- */

/** Lien « Itinéraire » (Google Maps, sans clé ni service tiers dans la page) : lieu, adresse, ville. */
export function directionsUrl(parts: readonly (string | null | undefined)[]): string {
  const query = parts.map((p) => (p ?? "").trim()).filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export type ContactLink = { kind: "email" | "phone" | "url" | "text"; href: string | null; label: string };

/** Contact de l'organisateur → lien adapté (e-mail, téléphone, site), sinon simple texte. */
export function contactLink(contact: string): ContactLink | null {
  const label = contact.trim();
  if (!label) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(label)) return { kind: "email", href: `mailto:${label}`, label };
  if (/^\+?[\d\s.()-]{6,24}$/.test(label) && (label.match(/\d/g) ?? []).length >= 6) {
    return { kind: "phone", href: `tel:${label.replace(/[^\d+]/g, "")}`, label };
  }
  if (/^https?:\/\/\S+$/i.test(label)) return { kind: "url", href: label, label: label.replace(/^https?:\/\//i, "").replace(/\/$/, "") };
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(label)) return { kind: "url", href: `https://${label}`, label };
  return { kind: "text", href: null, label };
}

/* ---------- Programme du jour ---------- */

const placedAt = (m: BoardMatch) => (m.day !== null && m.start !== null ? absoluteMinutes(m.day, m.start) : Number.MAX_SAFE_INTEGER);

function courtOrder(board: TournamentBoard) {
  const index = new Map(board.courts.map((c, i) => [c.id, i]));
  return (m: BoardMatch) => index.get(m.courtId ?? "") ?? 99;
}

/** Jours qui ont au moins un match planifié (choix du jour du programme), triés. */
export function programmeDays(board: TournamentBoard): string[] {
  return [...new Set(board.matches.filter((m) => m.day !== null && m.status !== "cancelled").map((m) => m.day as string))].sort();
}

/** Jour affiché d'abord : aujourd'hui s'il a des matchs, sinon le prochain jour, sinon le dernier. */
export function defaultProgrammeDay(days: readonly string[], today: string): string | null {
  return defaultPlanningDay(days, today);
}

/** Matchs en direct (statut « en cours », démarrés à la main), dans l'ordre des terrains. */
export function liveMatches(board: TournamentBoard): BoardMatch[] {
  const court = courtOrder(board);
  return board.matches.filter((m) => m.status === "in_progress").sort((a, b) => court(a) - court(b) || placedAt(a) - placedAt(b));
}

export type DayProgramme = {
  /** En direct : en tête du programme */
  live: BoardMatch[];
  /** À venir, par heure puis par terrain */
  upcoming: BoardMatch[];
  /** Résultats du jour, du plus récent au plus ancien */
  results: BoardMatch[];
  /** Tous les matchs du jour, par heure puis par terrain (tableau du site) */
  all: BoardMatch[];
};

/**
 * Programme d'un jour. `allLive` : le jour affiché par défaut montre aussi en tête les matchs en direct
 * planifiés un autre jour (match lancé en avance ou en retard).
 */
export function dayProgramme(board: TournamentBoard, day: string | null, options: { allLive?: boolean } = {}): DayProgramme {
  const court = courtOrder(board);
  const all = day
    ? board.matches.filter((m) => m.day === day && m.status !== "cancelled").sort((a, b) => placedAt(a) - placedAt(b) || court(a) - court(b))
    : [];
  const live = options.allLive ? liveMatches(board) : all.filter((m) => m.status === "in_progress");
  return {
    live,
    upcoming: all.filter((m) => m.status === "scheduled"),
    results: all.filter((m) => m.status === "finished").sort((a, b) => placedAt(b) - placedAt(a) || court(a) - court(b)),
    all,
  };
}

/** La page se relit toute seule : un match en direct, ou des matchs prévus aujourd'hui pas encore joués. */
export function needsLiveRefresh(board: TournamentBoard, today: string): boolean {
  return board.matches.some((m) => m.status === "in_progress" || (m.status === "scheduled" && m.day === today));
}

/* ---------- Tableaux ---------- */

/** Avancement d'un tableau (liste des tableaux) : nombres seulement, connus même si ses équipes sont cachées. */
export type DrawOverview = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  teamsPublic: boolean;
  teamCount: number;
  confirmedTeams: number;
  poolCount: number;
  qualifiedCount: number;
  matchesTotal: number;
  matchesDone: number;
  knockoutStarted: boolean;
  finished: boolean;
  /** Équipes en liste d'attente (tableaux aux équipes publiques ; 0 sinon) */
  waitlisted?: number;
};

export type DrawStage = "upcoming" | "pools" | "knockout" | "finished";

/** Étape d'un tableau : à venir, poules, phase finale, terminé (finale jouée). */
export function drawStage(draw: Pick<DrawOverview, "poolCount" | "matchesDone" | "knockoutStarted" | "finished">): DrawStage {
  if (draw.finished) return "finished";
  if (draw.knockoutStarted) return "knockout";
  if (draw.matchesDone > 0) return draw.poolCount > 0 ? "pools" : "knockout";
  return "upcoming";
}

/** Part des matchs joués (0 à 1). */
export function drawProgress(draw: Pick<DrawOverview, "matchesTotal" | "matchesDone">): number {
  return draw.matchesTotal > 0 ? Math.min(1, draw.matchesDone / draw.matchesTotal) : 0;
}

/* ---------- Mes matchs ---------- */

export type MyUpcomingMatch = { match: BoardMatch; opponent: string; opponentKnown: boolean; stage: string };

export type MyTeamSummary = {
  team: BoardTeam;
  drawName: string;
  teamName: string;
  /** Match en cours de l'équipe */
  live: MyUpcomingMatch | null;
  /** Prochains matchs (planifiés d'abord, par heure ; puis ceux sans horaire), 3 au plus */
  upcoming: MyUpcomingMatch[];
  /** Parcours : poule, tours joués, prochain match */
  journey: JourneyStep[];
  champion: boolean;
};

/**
 * Bloc « Mes matchs » : pour chaque équipe inscrite par le visiteur (`registeredBy`), son match en direct,
 * ses prochains matchs (heure, terrain, adversaire ou place à venir) et son parcours.
 */
export function myTeamSummaries(i18n: CoreI18n, board: TournamentBoard, userId: string | null, today: string): MyTeamSummary[] {
  if (!userId) return [];
  return board.teams
    .filter((t) => t.registeredBy === userId)
    .map((team) => {
      const draw = board.draws.find((d) => d.id === team.drawId);
      const mine = board.matches.filter((m) => m.drawId === team.drawId && (m.teamA === team.id || m.teamB === team.id) && m.status !== "cancelled");
      const view = (m: BoardMatch): MyUpcomingMatch => {
        const sides = matchSides(i18n, board, m);
        const other = m.teamA === team.id ? sides.b : sides.a;
        return { match: m, opponent: other.text, opponentKnown: !other.place, stage: matchStage(i18n, board, m) };
      };
      const live = mine.find((m) => m.status === "in_progress");
      const upcoming = mine
        .filter((m) => m.status === "scheduled")
        .sort((a, b) => placedAt(a) - placedAt(b) || a.number - b.number)
        .slice(0, 3)
        .map(view);
      return {
        team,
        drawName: draw?.name ?? "",
        teamName: boardTeamName(i18n, board, team.id),
        live: live ? view(live) : null,
        upcoming,
        journey: teamJourney(i18n, board, team.id, team.drawId, today, 5),
        champion: drawChampion(board.matches.filter((m) => m.drawId === team.drawId)) === team.id,
      };
    });
}

/* ---------- Agenda (.ics) ---------- */

/** Texte d'une propriété iCalendar : barres obliques inverses, virgules, points-virgules et retours échappés. */
export function icsEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Ligne iCalendar repliée à 75 octets (UTF-8), suite précédée d'une espace (RFC 5545 §3.1). */
export function icsFold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = parts.length ? 74 : 75;
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** Instant ISO → « 20261117T125000Z ». */
export function icsDate(iso: string): string {
  return iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "").replace(/(\d{8}T\d{6}).*$/, "$1Z");
}

export type CalendarOptions = {
  /** Adresse de la page publique (dans la description) */
  url: string;
  venue: string;
  city: string;
  /** Heure de création du fichier (DTSTAMP, SEQUENCE) */
  now: Date;
};

/**
 * Fichier d'agenda des matchs planifiés des équipes données (terrain et heure connus, non annulés) :
 * un événement par match, identifié par le match (UID) ; SEQUENCE suit l'heure du téléchargement pour
 * qu'un nouvel import mette à jour les horaires déplacés.
 */
export function teamCalendar(i18n: CoreI18n, board: TournamentBoard, teamIds: readonly string[], options: CalendarOptions): string {
  const ctx = boardPlanning(board);
  const stamp = icsDate(options.now.toISOString());
  const sequence = Math.floor(options.now.getTime() / 60_000) - 29_000_000;
  const matches = board.matches
    .filter((m) => m.status !== "cancelled" && m.courtId && m.day !== null && m.start !== null)
    .filter((m) => teamIds.some((id) => m.teamA === id || m.teamB === id))
    .sort((a, b) => placedAt(a) - placedAt(b));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Teranga Padel//Public page//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(i18n.t("core.publicPage.calendarName", { tournament: board.tournament.name }))}`,
  ];
  for (const m of matches) {
    const start = isoFromLocal(m.day as string, m.start as number);
    const end = new Date(new Date(start).getTime() + matchDuration(ctx, m) * 60_000).toISOString();
    const sides = matchSides(i18n, board, m);
    const draw = board.draws.find((d) => d.id === m.drawId)?.name ?? "";
    const court = board.courts.find((c) => c.id === m.courtId)?.name ?? "";
    const place = [options.venue, options.city].map((s) => s.trim()).filter(Boolean).join(", ");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${m.id}@tournaone.com`,
      `DTSTAMP:${stamp}`,
      `SEQUENCE:${Math.max(0, sequence)}`,
      `DTSTART:${icsDate(start)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsEscape(`${sides.a.text} – ${sides.b.text}`)}`,
      `LOCATION:${icsEscape([court, place].filter(Boolean).join(" · "))}`,
      `DESCRIPTION:${icsEscape(`${board.tournament.name} · ${draw} · ${matchStage(i18n, board, m)}\n${options.url}`)}`,
      `URL:${options.url}`,
      "STATUS:CONFIRMED",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

/** Nom du fichier d'agenda : « open-de-padel-du-lac.ics ». */
export function calendarFileName(tournamentName: string): string {
  return `${slugFromText(tournamentName).replace(/-+$/, "").slice(0, 50) || "tournaone"}.ics`;
}
