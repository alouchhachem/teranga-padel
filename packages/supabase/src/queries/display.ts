import {
  displaySettingsSchema,
  parseDisplaySettings,
  parseSponsorDisplay,
  type DisplaySettings,
  type PublicAnnouncement,
  type Sponsor,
  type SponsorDisplay,
  type TournamentBoard,
  type TournamentMedia,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";
import { boardFromRows, type BoardRows } from "./matches";
import { tournamentMedia } from "./media";
import { NO_PREDICTIONS, getPredictions, type PredictionsData } from "./predictions";
import { getPublicAnnouncements } from "./calls";
import { sponsorsFromRows } from "./sponsors";

/*
 * Affichage sur écran (lot 7) : lecture publique de l'écran (`get_display_board`, sans compte dès que le
 * tournoi est publié) et réglages de l'affichage (`tournaments.display_settings`, organisateur et
 * co-organisateurs).
 */

export type DisplayData = {
  board: TournamentBoard;
  settings: DisplaySettings;
  /** Logo (en-têtes) et affiche (écran « Affiche ») */
  media: TournamentMedia;
  venue: string;
  city: string;
  publicSlug: string;
  /** Aperçu d'un tournoi non publié (membres du tournoi) */
  preview: boolean;
  /** Pronostics : écran « Top 5 des pronostiqueurs » */
  predictions: PredictionsData;
  /** Annonces envoyées par l'organisation : bandeau */
  announcements: PublicAnnouncement[];
  /** Sponsors (bandeau « Nos partenaires », « Présenté par », écran « Partenaires ») et où les afficher */
  sponsors: Sponsor[];
  sponsorDisplay: SponsorDisplay;
};

export type DisplayResult = { status: "ok"; data: DisplayData } | { status: "unpublished" } | { status: "notFound" };

/** Écran public d'un tournoi (lien `/t/<slug>/ecran`). */
export async function getDisplayBoard(supabase: TypedSupabaseClient, slug: string): Promise<DisplayResult> {
  let result: { data: Json | null; error: unknown };
  let predictions: PredictionsData;
  let announcements: PublicAnnouncement[];
  try {
    [result, predictions, announcements] = await Promise.all([
      supabase.rpc("get_display_board", { p_slug: slug }),
      // Pronostics indisponibles : l'écran tourne sans le Top 5.
      getPredictions(supabase, slug).catch(() => NO_PREDICTIONS),
      // Annonces indisponibles : le bandeau garde l'annonce des réglages.
      getPublicAnnouncements(supabase, slug).catch(() => [] as PublicAnnouncement[]),
    ]);
  } catch (error) {
    throw toDataError(error);
  }
  if (result.error) throw toDataError(result.error);
  const raw = result.data as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") return { status: "notFound" };
  const tournament = raw.tournament as (BoardRows["tournament"] & { venue: string; city: string; public_slug: string; display_settings: Json; media?: Json; sponsor_display?: Json }) | undefined;
  if (!tournament) return { status: "unpublished" };
  const board = boardFromRows({
    tournament,
    pools: (raw.pools ?? []) as BoardRows["pools"],
    teams: (raw.teams ?? []) as BoardRows["teams"],
    matches: (raw.matches ?? []) as BoardRows["matches"],
  });
  return {
    status: "ok",
    data: {
      board,
      settings: parseDisplaySettings(tournament.display_settings),
      media: tournamentMedia(supabase, tournament.media),
      venue: tournament.venue,
      city: tournament.city,
      publicSlug: tournament.public_slug,
      preview: raw.published !== true,
      predictions,
      announcements,
      sponsors: sponsorsFromRows(supabase, tournament.sponsors),
      sponsorDisplay: parseSponsorDisplay(tournament.sponsor_display),
    },
  };
}

/** Réglages de l'affichage d'un tournoi (valeurs par défaut complétées). */
export async function getDisplaySettings(supabase: TypedSupabaseClient, tournamentId: string): Promise<DisplaySettings> {
  const { data, error } = await supabase.from("tournaments").select("display_settings").eq("id", tournamentId).maybeSingle();
  if (error) throw toDataError(error);
  return parseDisplaySettings(data?.display_settings);
}

/** Enregistre les réglages de l'affichage (organisateur, co-organisateurs ; refusé sinon). */
export async function saveDisplaySettings(supabase: TypedSupabaseClient, tournamentId: string, settings: DisplaySettings): Promise<DisplaySettings> {
  const parsed = displaySettingsSchema.safeParse(settings);
  if (!parsed.success) throw new DataError("invalid", parsed.error.issues[0]?.message ?? DATA_ERROR_MESSAGES.invalid);
  const { data, error } = await supabase
    .from("tournaments")
    .update({ display_settings: parsed.data as unknown as NonNullable<Json> })
    .eq("id", tournamentId)
    .select("display_settings");
  if (error) throw toDataError(error);
  if (!data?.length) throw new DataError("forbidden", DATA_ERROR_MESSAGES.forbidden);
  return parseDisplaySettings(data[0].display_settings);
}
