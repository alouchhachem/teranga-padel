import { defaultShareTheme, parseDisplaySettings, parseSponsorDisplay, type ShareTournament, type ThemeId } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { toDataError } from "../data-errors";
import { getTournamentBoard, type BoardContext } from "./matches";
import { tournamentMedia } from "./media";
import { sponsorsFromRows } from "./sponsors";

/*
 * Visuels à partager (lot 10) : tout vient du tournoi déjà lisible par l'utilisateur (RLS) — membres de
 * l'équipe d'organisation, ou tournoi publié et public pour les joueurs. Aucune donnée nouvelle en base.
 */

export type ShareSource = {
  /** Tournoi complet, avec le rôle et l'identifiant de l'utilisateur courant */
  board: BoardContext;
  tournament: ShareTournament;
  /** Couleurs proposées d'abord : le thème choisi pour le tournoi (affichage écran), sinon Vert stade */
  theme: ThemeId;
};

/** Données des visuels d'un tournoi ; null s'il est introuvable ou illisible. */
export async function getShareSource(supabase: TypedSupabaseClient, tournamentId: string): Promise<ShareSource | null> {
  const [row, board] = await Promise.all([
    (async () => {
      const { data, error } = await supabase.from("tournaments").select("public_slug, city, display_settings, media, sponsor_display, tournament_sponsors(id, name, url, logo_path, logo_width, logo_height, position, is_main)").eq("id", tournamentId).maybeSingle();
      if (error) throw toDataError(error);
      return data;
    })(),
    getTournamentBoard(supabase, tournamentId),
  ]);
  if (!row || !board) return null;
  return {
    board,
    tournament: {
      publicSlug: row.public_slug,
      city: row.city,
      logoUrl: tournamentMedia(supabase, row.media).logoUrl,
      sponsors: sponsorsFromRows(supabase, row.tournament_sponsors),
      sponsorDisplay: parseSponsorDisplay(row.sponsor_display),
    },
    theme: defaultShareTheme(parseDisplaySettings(row.display_settings).theme),
  };
}
