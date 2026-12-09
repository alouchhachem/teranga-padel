import { parseMatchScore, parseMatchSource, type DrawPhase, type MatchFinish, type MatchScore, type MatchSource, type PlannedMatch } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { toDataError } from "../data-errors";
import type { Database, Json } from "../database.types";

/*
 * Poules et matchs d'un tableau. Le calcul (répartition, rencontres, phase finale) est fait par
 * @tournois/core ; ces requêtes lisent le résultat et l'enregistrent en une transaction.
 */

async function run<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let result: { data: T; error: unknown };
  try {
    result = await query;
  } catch (error) {
    throw toDataError(error);
  }
  if (result.error) throw toDataError(result.error);
  return result.data;
}

export type MatchStatus = Database["public"]["Enums"]["match_status"];

export type DrawMatch = {
  id: string;
  number: number;
  phase: DrawPhase;
  bracket: "main" | "consolation";
  poolId: string | null;
  round: number | null;
  slot: number;
  teamA: string | null;
  teamB: string | null;
  sourceA: MatchSource | null;
  sourceB: MatchSource | null;
  courtId: string | null;
  startsAt: string | null;
  durationMinutes: number | null;
  status: MatchStatus;
  hasScore: boolean;
  score: MatchScore | null;
  winner: string | null;
  finish: MatchFinish | null;
};

export type DrawPool = { id: string; position: number; name: string; teamIds: string[] };

export type DrawGeneration = {
  pools: DrawPool[];
  matches: DrawMatch[];
  /** Un match a déjà un score : poules figées */
  hasResults: boolean;
};

/** Poules (équipes dans l'ordre) et matchs d'un tableau ; poules vides si rien n'est généré. */
export async function getDrawGeneration(supabase: TypedSupabaseClient, drawId: string): Promise<DrawGeneration> {
  const [pools, matches] = await Promise.all([
    run(supabase.from("pools").select("id, position, name, pool_teams(team_id, position)").eq("draw_id", drawId).order("position")),
    run(
      supabase
        .from("matches")
        .select("id, number, phase, bracket, pool_id, round, slot, team_a, team_b, source_a, source_b, court_id, starts_at, duration_minutes, status, score, winner, finish")
        .eq("draw_id", drawId)
        .order("number"),
    ),
  ]);
  const list = (matches ?? []).map<DrawMatch>((m) => ({
    id: m.id,
    number: m.number,
    phase: m.phase,
    bracket: m.bracket === "consolation" ? "consolation" : "main",
    poolId: m.pool_id,
    round: m.round,
    slot: m.slot,
    teamA: m.team_a,
    teamB: m.team_b,
    sourceA: parseMatchSource(m.source_a),
    sourceB: parseMatchSource(m.source_b),
    courtId: m.court_id,
    startsAt: m.starts_at,
    durationMinutes: m.duration_minutes,
    status: m.status,
    hasScore: m.score !== null || m.winner !== null,
    score: parseMatchScore(m.score),
    winner: m.winner,
    finish: m.finish === "played" || m.finish === "walkover" || m.finish === "retired" ? m.finish : null,
  }));
  return {
    pools: (pools ?? []).map((p) => ({
      id: p.id,
      position: p.position,
      name: p.name,
      teamIds: [...p.pool_teams].sort((a, b) => a.position - b.position).map((t) => t.team_id),
    })),
    matches: list,
    hasResults: list.some((m) => m.hasScore || m.status === "in_progress" || m.status === "finished"),
  };
}

/** Enregistre (ou remplace) les poules et tous les matchs d'un tableau. */
export async function saveDrawGeneration(
  supabase: TypedSupabaseClient,
  drawId: string,
  pools: readonly (readonly string[])[],
  matches: readonly PlannedMatch[],
): Promise<void> {
  await run(
    supabase.rpc("save_draw_generation", {
      p_draw_id: drawId,
      p_pools: pools as unknown as Json,
      p_matches: matches.map((m) => ({
        number: m.number,
        phase: m.phase,
        bracket: m.bracket,
        pool: m.pool,
        round: m.round,
        slot: m.slot,
        team_a: m.teamA,
        team_b: m.teamB,
        source_a: m.sourceA,
        source_b: m.sourceB,
      })) as unknown as Json,
    }),
  );
}

/** Échange deux équipes de poules différentes (et leurs rencontres). */
export async function swapPoolTeams(supabase: TypedSupabaseClient, teamA: string, teamB: string): Promise<void> {
  await run(supabase.rpc("swap_pool_teams", { p_team_a: teamA, p_team_b: teamB }));
}

/** Supprime les poules et les matchs d'un tableau. */
export async function clearDrawGeneration(supabase: TypedSupabaseClient, drawId: string): Promise<void> {
  await run(supabase.rpc("clear_draw_generation", { p_draw_id: drawId }));
}

export type DrawMatchStats = { total: number; unscheduled: number };

/** Nombre de matchs et de matchs sans horaire ni terrain, par tableau d'un tournoi. */
export async function getTournamentMatchStats(supabase: TypedSupabaseClient, tournamentId: string): Promise<Record<string, DrawMatchStats>> {
  const rows = await run(
    supabase.from("matches").select("draw_id, court_id, starts_at, draws!inner(tournament_id)").eq("draws.tournament_id", tournamentId),
  );
  const stats: Record<string, DrawMatchStats> = {};
  for (const r of rows ?? []) {
    const s = (stats[r.draw_id] ??= { total: 0, unscheduled: 0 });
    s.total++;
    if (!r.court_id || !r.starts_at) s.unscheduled++;
  }
  return stats;
}
