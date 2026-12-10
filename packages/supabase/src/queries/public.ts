import {
  parsePublicPage,
  parseSponsorDisplay,
  publicPageSchema,
  publicSlugSchema,
  type DrawKind,
  type DrawOverview,
  type MemberRole,
  type PublicAnnouncement,
  type PublicPageSettings,
  type Sponsor,
  type SponsorDisplay,
  type SportId,
  type TournamentBoard,
  type TournamentMedia,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";
import { boardFromRows, type BoardRows } from "./matches";
import { sponsorsFromRows } from "./sponsors";
import { NO_GALLERY, getGallery, type GalleryData } from "./gallery";
import { tournamentMedia } from "./media";
import { NO_PREDICTIONS, getPredictions, type PredictionsData } from "./predictions";
import { getPublicWaitlist } from "./waitlist";
import { getPublicAnnouncements } from "./calls";

/*
 * Page publique du tournoi (lot 6) : lecture publique (`get_public_tournament`, sans compte dès que le
 * tournoi est publié), suivi des tournois (`follow_tournament`, `my_followed_tournaments`), recherche des
 * tournois publics (`search_public_tournaments`) et réglages de la page (`tournaments.public_page`,
 * organisateur et co-organisateurs).
 */

async function rpc<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  let result: { data: unknown; error: unknown };
  try {
    result = await query;
  } catch (error) {
    throw toDataError(error);
  }
  if (result.error) throw toDataError(result.error);
  return result.data as T;
}

/** Compte du visiteur ; une session anonyme (entrée par un lien d'équipe) compte comme un visiteur sans compte. */
async function sessionUserId(supabase: TypedSupabaseClient): Promise<string | null> {
  try {
    const user = (await supabase.auth.getSession()).data.session?.user;
    return user && !user.is_anonymous ? user.id : null;
  } catch {
    return null;
  }
}

export type PublicTournamentData = {
  /** Tableaux dont les équipes sont publiques : équipes, poules, matchs. `registeredBy` = visiteur pour ses équipes. */
  board: TournamentBoard;
  page: PublicPageSettings;
  /** Logo et affiche (adresses publiques) */
  media: TournamentMedia;
  /** Tous les tableaux, en nombres seulement */
  drawList: DrawOverview[];
  venue: string;
  city: string;
  organizerName: string | null;
  publicSlug: string;
  visibility: "public" | "private";
  /** Aperçu d'un tournoi non publié (membres du tournoi) */
  preview: boolean;
  /** Rôle du visiteur dans l'équipe d'organisation (null : simple visiteur) */
  myRole: MemberRole | null;
  following: boolean;
  userId: string | null;
  /** Seeds des joueurs (ou de l'équipe) par équipe : poids affiché dans l'onglet Équipes */
  seeds: Record<string, { team: number | null; players: (number | null)[] }>;
  /** Pronostics (onglet affiché seulement s'ils sont activés) */
  predictions: PredictionsData;
  /** Annonces de l'organisation (deux derniers jours) */
  announcements: PublicAnnouncement[];
  /** Galerie photos (onglet affiché seulement si elle est activée et ouverte) */
  gallery: GalleryData;
  /** Sponsors (« Présenté par », bloc « Nos partenaires ») et où les afficher */
  sponsors: Sponsor[];
  sponsorDisplay: SponsorDisplay;
};

export type PublicTournamentResult = { status: "ok"; data: PublicTournamentData } | { status: "unpublished" } | { status: "notFound" };

type RawDrawListItem = {
  id: string;
  name: string;
  kind: DrawKind;
  starts_on: string;
  ends_on: string;
  teams_public: boolean;
  team_count: number;
  pool_count: number;
  qualified_count: number;
  confirmed_teams: number;
  matches_total: number;
  matches_done: number;
  knockout_started: boolean;
  finished: boolean;
};

/** Page publique d'un tournoi (lien `/t/<slug>`). */
export async function getPublicTournament(supabase: TypedSupabaseClient, slug: string): Promise<PublicTournamentResult> {
  const [raw, userId, predictions, waitlist, announcements, gallery] = await Promise.all([
    rpc<Record<string, unknown> | null>(supabase.rpc("get_public_tournament", { p_slug: slug })),
    sessionUserId(supabase),
    // Pronostics indisponibles : la page reste lisible, sans l'onglet.
    getPredictions(supabase, slug).catch(() => NO_PREDICTIONS),
    // Compteur « N en liste d'attente » : facultatif.
    getPublicWaitlist(supabase, slug).catch(() => ({}) as Record<string, number>),
    // Annonces : facultatives.
    getPublicAnnouncements(supabase, slug).catch(() => [] as PublicAnnouncement[]),
    // Galerie indisponible : la page reste lisible, sans l'onglet.
    getGallery(supabase, slug).catch(() => NO_GALLERY),
  ]);
  if (!raw || typeof raw !== "object") return { status: "notFound" };
  const tournament = raw.tournament as
    | (BoardRows["tournament"] & { venue: string; city: string; organizer_name: string | null; public_slug: string; public_page: Json; media?: Json; sponsor_display?: Json })
    | undefined;
  if (!tournament) return { status: "unpublished" };
  const teams = (raw.teams ?? []) as (BoardRows["teams"][number] & { mine?: boolean })[];
  const board = boardFromRows({
    tournament,
    pools: (raw.pools ?? []) as BoardRows["pools"],
    teams: teams.map((t) => ({ ...t, registered_by: t.mine && userId ? userId : null })),
    matches: (raw.matches ?? []) as BoardRows["matches"],
  });
  const drawList = ((raw.draw_list ?? []) as RawDrawListItem[]).map<DrawOverview>((d) => ({
    id: d.id,
    name: d.name,
    startsOn: d.starts_on,
    endsOn: d.ends_on,
    teamsPublic: d.teams_public,
    teamCount: d.team_count,
    confirmedTeams: Number(d.confirmed_teams),
    poolCount: d.pool_count,
    qualifiedCount: d.qualified_count,
    matchesTotal: Number(d.matches_total),
    matchesDone: Number(d.matches_done),
    knockoutStarted: d.knockout_started,
    finished: d.finished,
    waitlisted: d.teams_public ? (waitlist[d.id] ?? 0) : 0,
  }));
  return {
    status: "ok",
    data: {
      board,
      page: parsePublicPage(tournament.public_page),
      media: tournamentMedia(supabase, tournament.media),
      drawList,
      venue: tournament.venue,
      city: tournament.city,
      organizerName: tournament.organizer_name,
      publicSlug: tournament.public_slug,
      visibility: raw.visibility === "private" ? "private" : "public",
      preview: raw.published !== true,
      myRole: (raw.my_role as MemberRole | null) ?? null,
      following: raw.following === true,
      userId,
      seeds: Object.fromEntries(
        teams.map((t) => [t.id, { team: t.seed, players: [...t.team_players].sort((a, b) => a.slot - b.slot).map((p) => p.seed) }]),
      ),
      predictions,
      announcements,
      gallery,
      sponsors: sponsorsFromRows(supabase, tournament.sponsors),
      sponsorDisplay: parseSponsorDisplay(tournament.sponsor_display),
    },
  };
}

/** Suit (true) ou ne suit plus (false) un tournoi publié ; renvoie l'état. Compte connecté requis. */
export async function followTournament(supabase: TypedSupabaseClient, slug: string, follow: boolean): Promise<boolean> {
  return rpc<boolean>(supabase.rpc("follow_tournament", { p_slug: slug, p_follow: follow }));
}

/** Tournoi public trouvé par la recherche (app) ou listé dans `/decouvrir`. */
export type PublicTournamentSummary = {
  id: string;
  name: string;
  sport: SportId;
  city: string;
  venue: string;
  organizerName: string | null;
  startsOn: string;
  endsOn: string;
  publicSlug: string;
  following: boolean;
  liveCount: number;
  registrationStatus: RegistrationStatus;
};

/** Tournois publiés et publics : en cours et à venir d'abord, puis les tournois passés. */
export async function searchPublicTournaments(
  supabase: TypedSupabaseClient,
  options: { query?: string; sport?: SportId | null; limit?: number } = {},
): Promise<PublicTournamentSummary[]> {
  const rows = await rpc<
    { id: string; name: string; sport: SportId; city: string; venue: string; organizer_name: string | null; starts_on: string; ends_on: string; public_slug: string; following: boolean; live_count: number; registration_status: string }[]
  >(
    supabase.rpc("search_public_tournaments", {
      p_query: options.query?.trim() || undefined,
      p_sport: options.sport ?? undefined,
      p_limit: options.limit ?? 30,
    }),
  );
  return (rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    sport: r.sport,
    city: r.city,
    venue: r.venue,
    organizerName: r.organizer_name,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    publicSlug: r.public_slug,
    following: r.following,
    liveCount: r.live_count,
    registrationStatus: registrationStatusOf(r.registration_status),
  }));
}

/** Statut d'un tournoi pour les joueurs : inscription ouverte, inscription fermée, clôturé (date de fin passée). */
export type RegistrationStatus = "open" | "closed" | "closed_final";

/** Places d'un tableau : capacité, paires confirmées et catégorie ASPS éventuelle. */
export type DrawPlaces = {
  id: string;
  name: string;
  category: string | null;
  gender: "M" | "F" | null;
  capacity: number;
  confirmed: number;
  open: boolean;
};

export function registrationStatusOf(value: unknown): RegistrationStatus {
  return value === "open" || value === "closed_final" ? value : "closed";
}

export function drawPlacesOf(value: unknown): DrawPlaces[] {
  return (Array.isArray(value) ? (value as Record<string, unknown>[]) : []).map((d) => ({
    id: String(d.id),
    name: String(d.name ?? ""),
    category: typeof d.category === "string" ? d.category : null,
    gender: d.gender === "F" ? "F" : d.gender === "M" ? "M" : null,
    capacity: Number(d.capacity ?? 0),
    confirmed: Number(d.confirmed ?? 0),
    open: d.open === true,
  }));
}

/** Statut, tournoi officiel ASPS et places par tableau d'un tournoi publié (page publique). */
export async function getPublicTournamentStatus(
  supabase: TypedSupabaseClient,
  slug: string,
): Promise<{ status: RegistrationStatus; official: boolean; draws: DrawPlaces[] } | null> {
  const raw = await rpc<Record<string, unknown> | null>(supabase.rpc("public_tournament_status", { p_slug: slug }));
  if (!raw) return null;
  return { status: registrationStatusOf(raw.status), official: raw.official === true, draws: drawPlacesOf(raw.draws) };
}

/** Tournoi « À l'affiche » (onglet Tournois) : affiche, paires engagées et catégories ASPS. */
export type FeaturedTournament = {
  id: string;
  name: string;
  city: string;
  venue: string;
  organizerName: string | null;
  startsOn: string;
  endsOn: string;
  publicSlug: string;
  following: boolean;
  liveCount: number;
  teamCount: number;
  media: TournamentMedia;
  /** Catégories ASPS : « P500 M », « P100 F »… */
  categories: { category: string; gender: "M" | "F" }[];
  registrationStatus: RegistrationStatus;
  draws: DrawPlaces[];
};

/** Tournois publics en cours puis à venir, pour le carrousel « À l'affiche ». */
export async function getFeaturedTournaments(supabase: TypedSupabaseClient, limit = 6): Promise<FeaturedTournament[]> {
  const rows = await rpc<
    {
      id: string; name: string; city: string; venue: string; organizer_name: string | null; starts_on: string; ends_on: string;
      public_slug: string; following: boolean; live_count: number; team_count: number; media: Json; categories: string[];
      registration_status: string; draws: Json;
    }[]
  >(supabase.rpc("featured_tournaments", { p_limit: limit }));
  return (rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    venue: r.venue,
    organizerName: r.organizer_name,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    publicSlug: r.public_slug,
    following: r.following,
    liveCount: r.live_count,
    teamCount: r.team_count,
    media: tournamentMedia(supabase, r.media),
    categories: (r.categories ?? []).map((c) => {
      const [category = "", gender] = c.split(" ");
      return { category, gender: gender === "F" ? "F" : "M" };
    }),
    registrationStatus: registrationStatusOf(r.registration_status),
    draws: drawPlacesOf(r.draws),
  }));
}

/** Tournoi suivi (tableau de bord) : direct, prochain match et finale à venir. */
export type FollowedTournamentRow = {
  id: string;
  name: string;
  sport: SportId;
  city: string;
  venue: string;
  startsOn: string;
  endsOn: string;
  publicSlug: string;
  liveCount: number;
  /** Phases des matchs en cours (tableau principal) */
  livePhases: string[];
  /** Prochain match planifié (ISO) */
  nextStartsAt: string | null;
  /** Prochaine finale planifiée (ISO) */
  finalStartsAt: string | null;
  teamCount: number;
};

/** Tournois suivis par le compte connecté (publiés), en cours et à venir d'abord. */
export async function listFollowedTournaments(supabase: TypedSupabaseClient): Promise<FollowedTournamentRow[]> {
  const rows = await rpc<Record<string, unknown>[] | null>(supabase.rpc("my_followed_tournaments"));
  return (rows ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    sport: r.sport as SportId,
    city: String(r.city),
    venue: String(r.venue),
    startsOn: String(r.starts_on),
    endsOn: String(r.ends_on),
    publicSlug: String(r.public_slug),
    liveCount: Number(r.live_count ?? 0),
    livePhases: Array.isArray(r.live_phases) ? (r.live_phases as string[]) : [],
    nextStartsAt: typeof r.next_starts_at === "string" ? r.next_starts_at : null,
    finalStartsAt: typeof r.final_starts_at === "string" ? r.final_starts_at : null,
    teamCount: Number(r.team_count ?? 0),
  }));
}

/**
 * Enregistre les réglages de la page publique, et l'adresse si elle change (organisateur, co-organisateurs ;
 * refusé sinon). Renvoie les réglages et l'adresse enregistrés.
 */
export async function savePublicPage(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  settings: PublicPageSettings,
  slug: string,
): Promise<{ page: PublicPageSettings; publicSlug: string }> {
  const parsed = publicPageSchema.safeParse(settings);
  if (!parsed.success) throw new DataError("invalid", parsed.error.issues[0]?.message ?? DATA_ERROR_MESSAGES.invalid);
  const parsedSlug = publicSlugSchema.safeParse(slug);
  if (!parsedSlug.success) throw new DataError("invalid", parsedSlug.error.issues[0]?.message ?? DATA_ERROR_MESSAGES.invalid);
  const data = await rpc<{ public_page: Json; public_slug: string }[]>(
    supabase
      .from("tournaments")
      .update({ public_page: parsed.data as unknown as NonNullable<Json>, public_slug: parsedSlug.data })
      .eq("id", tournamentId)
      .select("public_page, public_slug"),
  );
  if (!data?.length) throw new DataError("forbidden", DATA_ERROR_MESSAGES.forbidden);
  return { page: parsePublicPage(data[0].public_page), publicSlug: data[0].public_slug };
}

/** Publie ou dépublie le tournoi (organisateur, co-organisateurs). */
export async function setTournamentPublished(supabase: TypedSupabaseClient, tournamentId: string, published: boolean): Promise<void> {
  const data = await rpc<{ id: string }[]>(
    supabase.from("tournaments").update({ status: published ? "published" : "draft" }).eq("id", tournamentId).select("id"),
  );
  if (!data?.length) throw new DataError("forbidden", "errors.data.cannotPublish");
}
