import type { TournamentMedia } from "@tournois/core";

import type { TypedSupabaseClient } from "../client";
import { toDataError } from "../data-errors";
import { tournamentMedia } from "./media";
import { drawPlacesOf, registrationStatusOf, type DrawPlaces, type RegistrationStatus } from "./public";

type Client = TypedSupabaseClient;

export type ClubRole = "manager" | "staff";

/** Club dont le compte connecté est membre (espace club). */
export type MyClub = {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  description: string | null;
  role: ClubRole;
  memberCount: number;
  tournamentCount: number;
  officialCount: number;
};

export async function getMyClubs(supabase: Client): Promise<MyClub[]> {
  const { data, error } = await supabase.rpc("my_clubs");
  if (error) throw toDataError(error);
  return (data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    city: c.city,
    address: c.address,
    phone: c.phone,
    email: c.email,
    description: c.description,
    role: c.role,
    memberCount: c.member_count,
    tournamentCount: c.tournament_count,
    officialCount: c.official_count,
  }));
}

/** Tournoi d'un club : brouillon ou publié, avec statut des inscriptions et places par tableau. */
export type ClubTournament = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  venue: string;
  city: string;
  published: boolean;
  publicSlug: string | null;
  media: TournamentMedia;
  registrationStatus: RegistrationStatus;
  official: boolean;
  teamCount: number;
  draws: DrawPlaces[];
};

export async function getClubTournaments(supabase: Client, clubId: string): Promise<ClubTournament[]> {
  const { data, error } = await supabase.rpc("club_tournaments", { p_club: clubId });
  if (error) throw toDataError(error);
  return (data ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    startsOn: t.starts_on,
    endsOn: t.ends_on,
    venue: t.venue,
    city: t.city,
    published: t.status === "published",
    publicSlug: t.public_slug,
    media: tournamentMedia(supabase, t.media),
    registrationStatus: registrationStatusOf(t.registration_status),
    official: t.official,
    teamCount: t.team_count,
    draws: drawPlacesOf(t.draws),
  }));
}

export type ClubMember = { userId: string; displayName: string; role: ClubRole; isMe: boolean };

export async function getClubMembers(supabase: Client, clubId: string): Promise<ClubMember[]> {
  const { data, error } = await supabase.rpc("club_member_list", { p_club: clubId });
  if (error) throw toDataError(error);
  return (data ?? []).map((m) => ({ userId: m.user_id, displayName: m.display_name, role: m.role, isMe: m.is_me }));
}

export type ClubInfo = { name: string; city: string; address: string; phone: string; email: string; description: string };

/** Informations du club (gérants seulement). */
export async function updateClub(supabase: Client, clubId: string, info: ClubInfo): Promise<void> {
  const { error } = await supabase.rpc("update_club", {
    p_club: clubId,
    p_name: info.name,
    p_city: info.city,
    p_address: info.address,
    p_phone: info.phone,
    p_email: info.email,
    p_description: info.description,
  });
  if (error) throw toDataError(error);
}

/** Rattache au club un tournoi créé depuis l'espace club. */
export async function assignTournamentClub(supabase: Client, tournamentId: string, clubId: string): Promise<void> {
  const { error } = await supabase.rpc("assign_tournament_club", { p_tournament: tournamentId, p_club: clubId });
  if (error) throw toDataError(error);
}
