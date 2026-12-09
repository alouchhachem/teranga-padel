import { rankEvolution } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { toDataError } from "../data-errors";

/*
 * Classement officiel ASPS : dernier classement publié (vue `current_ranking`, publique sans compte),
 * fiche du joueur relié au compte connecté et rattachement compte ↔ fiche (`link_my_player`).
 */

export type RankingGender = "M" | "F";

export type RankingRow = {
  playerId: string;
  fullName: string;
  rank: number;
  points: number;
  tournamentsPlayed: number;
  hasAccount: boolean;
  /** Places gagnées depuis le classement précédent (null : nouveau classé). */
  rankDelta: number | null;
  pointsDelta: number;
  isNew: boolean;
};

export type RankingEdition = { label: string; asOf: string; rows: RankingRow[] };

export async function getCurrentRanking(supabase: TypedSupabaseClient, gender: RankingGender): Promise<RankingEdition | null> {
  const { data, error } = await supabase
    .from("current_ranking")
    .select("player_id, full_name, rank, points, tournaments_played, has_account, previous_rank, previous_points, label, as_of")
    .eq("gender", gender)
    .order("rank")
    .order("full_name");
  if (error) throw toDataError(error);
  if (!data || data.length === 0) return null;
  return {
    label: data[0]!.label ?? "",
    asOf: data[0]!.as_of ?? "",
    rows: data.map((r) => {
      const current = { rank: r.rank ?? 0, points: r.points ?? 0 };
      const previous = r.previous_rank != null ? { rank: r.previous_rank, points: r.previous_points ?? 0 } : undefined;
      const evolution = rankEvolution(current, previous);
      return {
        playerId: r.player_id ?? "",
        fullName: r.full_name ?? "",
        rank: current.rank,
        points: current.points,
        tournamentsPlayed: r.tournaments_played ?? 0,
        hasAccount: r.has_account ?? false,
        rankDelta: evolution.rankDelta,
        pointsDelta: evolution.pointsDelta,
        isNew: evolution.isNew,
      };
    }),
  };
}

export type MyRankedPlayer = {
  playerId: string;
  fullName: string;
  sex: RankingGender;
  /** Place dans chaque classement où le joueur figure (une joueuse peut aussi être classée chez les messieurs). */
  rankings: {
    gender: RankingGender;
    rank: number;
    points: number;
    total: number;
    /** Tournois comptés au classement (12 mois glissants) */
    tournamentsPlayed: number;
    rankDelta: number | null;
    pointsDelta: number;
    isNew: boolean;
  }[];
};

/** Fiche reliée au compte connecté, avec sa place au dernier classement publié ; null si pas encore reliée. */
export async function getMyRankedPlayer(supabase: TypedSupabaseClient, userId: string): Promise<MyRankedPlayer | null> {
  const { data: player, error } = await supabase
    .from("ranked_players")
    .select("id, full_name, sex")
    .eq("profile_id", userId)
    .maybeSingle();
  if (error) throw toDataError(error);
  if (!player) return null;
  const { data: rows, error: rowsError } = await supabase
    .from("current_ranking")
    .select("gender, rank, points, tournaments_played, previous_rank, previous_points")
    .eq("player_id", player.id);
  if (rowsError) throw toDataError(rowsError);
  const rankings = await Promise.all(
    (rows ?? []).map(async (r) => {
      const { count } = await supabase
        .from("current_ranking")
        .select("player_id", { count: "exact", head: true })
        .eq("gender", r.gender!);
      const previous = r.previous_rank != null ? { rank: r.previous_rank, points: r.previous_points ?? 0 } : undefined;
      const evolution = rankEvolution({ rank: r.rank ?? 0, points: r.points ?? 0 }, previous);
      return {
        gender: r.gender as RankingGender,
        rank: r.rank ?? 0,
        points: r.points ?? 0,
        total: count ?? 0,
        tournamentsPlayed: r.tournaments_played ?? 0,
        rankDelta: evolution.rankDelta,
        pointsDelta: evolution.pointsDelta,
        isNew: evolution.isNew,
      };
    }),
  );
  // Le classement du sexe du joueur d'abord.
  rankings.sort((a, b) => Number(b.gender === player.sex) - Number(a.gender === player.sex));
  return { playerId: player.id, fullName: player.full_name, sex: player.sex as RankingGender, rankings };
}

export type LinkResult = "linked" | "already_linked" | "taken" | "ambiguous" | "not_found";

/** Tente de relier le compte connecté à sa fiche par son nom (prénom + nom identiques, accents ignorés). */
export async function linkMyPlayer(supabase: TypedSupabaseClient, fullName?: string): Promise<LinkResult> {
  const { data, error } = await supabase.rpc("link_my_player", fullName ? { p_full_name: fullName } : {});
  if (error) throw toDataError(error);
  return data as LinkResult;
}

/** Demande manuelle de rattachement à une fiche (homonymes, nom différent) : validée par l'ASPS. */
export async function claimPlayer(supabase: TypedSupabaseClient, playerId: string, message?: string): Promise<void> {
  const { error } = await supabase.rpc("claim_player", { p_player: playerId, ...(message ? { p_message: message } : {}) });
  if (error) throw toDataError(error);
}

/** Demande de rattachement en attente du compte connecté. */
export async function getMyPendingClaim(supabase: TypedSupabaseClient): Promise<{ playerId: string; fullName: string } | null> {
  const { data, error } = await supabase
    .from("player_claims")
    .select("player_id, ranked_players(full_name)")
    .eq("status", "pending")
    .maybeSingle();
  if (error) throw toDataError(error);
  if (!data) return null;
  return { playerId: data.player_id, fullName: (data.ranked_players as { full_name: string } | null)?.full_name ?? "" };
}

export type PlayerSuggestion = { playerId: string; fullName: string; sex: RankingGender; rank: number | null; points: number | null; linked: boolean };

/** Noms du classement proposés au compte connecté (proches de la recherche, ou de son nom de profil). */
export async function suggestRankedPlayers(supabase: TypedSupabaseClient, query?: string): Promise<PlayerSuggestion[]> {
  const { data, error } = await supabase.rpc("suggest_ranked_players", query?.trim() ? { p_query: query.trim() } : {});
  if (error) throw toDataError(error);
  return (data ?? []).map((r) => ({
    playerId: r.player_id,
    fullName: r.full_name,
    sex: r.sex as RankingGender,
    rank: r.rank,
    points: r.points,
    linked: r.linked,
  }));
}

export type ChoiceResult = "linked" | "pending" | "taken" | "already_linked";

/** Le joueur choisit sa fiche : reliée tout de suite si le nom est proche, sinon demande envoyée à l'ASPS. */
export async function linkMyPlayerChoice(supabase: TypedSupabaseClient, playerId: string): Promise<ChoiceResult> {
  const { data, error } = await supabase.rpc("link_my_player_choice", { p_player: playerId });
  if (error) throw toDataError(error);
  return data as ChoiceResult;
}
