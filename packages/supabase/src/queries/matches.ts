import {
  labelCourts,
  isoFromLocal,
  localFromIso,
  parseMatchScore,
  parseMatchSource,
  rankTeams,
  scoreFormatSchema,
  standingRulesOf,
  teamWeight,
  timeToMinutes,
  type BoardMatch,
  type ConsolationMode,
  type DrawKind,
  type DrawPhase,
  type MatchFinish,
  type MatchScore,
  type MemberRole,
  type Placement,
  type ScoreFormat,
  type SportId,
  type TournamentBoard,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { getMatchAuthors } from "./team-links";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * Planning et scores (lots 3 et 4) : lecture de tout le tournoi (« board ») et écritures par les fonctions
 * SQL `schedule_matches`, `save_match_result`, `clear_match_result`, `set_match_live`,
 * `report_match_score`, `respond_match_score`. Les heures sont converties à l'heure du tournoi.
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

const FINISHES = ["played", "walkover", "retired"] as const;
const asFinish = (value: string | null): MatchFinish | null => (FINISHES as readonly string[]).includes(value ?? "") ? (value as MatchFinish) : null;
const asConsolation = (value: string): ConsolationMode =>
  value === "first_round_losers" || value === "non_qualified" ? value : "none";

function parseFormats(rows: { phase: DrawPhase; bracket: string; score_format: Json }[], bracket: "main" | "consolation") {
  const formats: Partial<Record<DrawPhase, ScoreFormat>> = {};
  for (const row of rows) {
    if (row.bracket !== bracket) continue;
    const parsed = scoreFormatSchema.safeParse(row.score_format);
    if (parsed.success) formats[row.phase] = parsed.data;
  }
  return formats;
}

export type BoardContext = TournamentBoard & {
  /** Rôle de l'utilisateur courant (null : visiteur) */
  myRole: MemberRole | null;
  userId: string | null;
  /** Qui a saisi le score / le dernier point LIVE (« saisi par Marc »), par match : équipe d'organisation */
  authors: Record<string, { scoreBy: string | null; liveBy: string | null }>;
};

/** Tout le tournoi pour le back-office : terrains, jours, tableaux, poules, équipes, matchs, propositions. */
export async function getTournamentBoard(supabase: TypedSupabaseClient, tournamentId: string): Promise<BoardContext | null> {
  const t = await run(
    supabase
      .from("tournaments")
      .select(
        `id, name, sport, starts_on, ends_on, player_score_entry, courts(id, name, position, sponsor_id), tournament_sponsors(id, name), tournament_days(day, first_match_at, last_match_at),
         tournament_members(user_id, role),
         draws(id, name, kind, starts_on, ends_on, match_minutes, pool_count, qualified_count, points_per_win, points_per_draw, points_per_loss, standing_rules, consolation, golden_point,
               draw_phase_formats(phase, bracket, score_format))`,
      )
      .eq("id", tournamentId)
      .maybeSingle(),
  );
  if (!t) return null;
  let userId: string | null = null;
  try {
    userId = (await supabase.auth.getSession()).data.session?.user.id ?? null;
  } catch {
    userId = null;
  }
  const drawIds = t.draws.map((d) => d.id);
  const [pools, teams, matches] = drawIds.length
    ? await Promise.all([
        run(supabase.from("pools").select("id, draw_id, position, pool_teams(team_id, position)").in("draw_id", drawIds)),
        run(
          supabase
            .from("teams")
            .select("id, draw_id, position, name, seed, registered_by, team_players(full_name, slot, seed)")
            .in("draw_id", drawIds)
            .eq("status", "confirmed"),
        ),
        run(
          supabase
            .from("matches")
            .select(
              "id, draw_id, number, phase, bracket, pool_id, round, slot, team_a, team_b, source_a, source_b, court_id, starts_at, duration_minutes, status, score, winner, finish, started_at, scored_at",
            )
            .in("draw_id", drawIds)
            .order("number"),
        ),
      ])
    : [[], [], []];
  const matchIds = (matches ?? []).map((m) => m.id);
  // Propositions des joueurs : visibles par l'équipe d'organisation (et les deux équipes).
  const reports =
    matchIds.length && userId
      ? await run(supabase.from("match_score_reports").select("match_id, team_id, status, score, finish, winner").in("match_id", matchIds)).catch(() => [])
      : [];
  const myRole = t.tournament_members.find((m) => m.user_id === userId)?.role ?? null;
  const authors = myRole && matchIds.length ? Object.fromEntries(await getMatchAuthors(supabase, tournamentId)) : {};
  return {
    myRole,
    userId,
    authors,
    ...boardFromRows({ tournament: t, pools: pools ?? [], teams: teams ?? [], matches: matches ?? [], reports: reports ?? [] }),
  };
}

/** Lignes lues en base (mêmes colonnes pour le back-office et pour l'écran public `get_display_board`). */
export type BoardRows = {
  tournament: {
    id: string;
    name: string;
    sport: string;
    starts_on: string;
    ends_on: string;
    player_score_entry: boolean;
    /** `sponsor_id` : terrain sponsorisé (nom affiché « Court Teranga Sport », `labelCourts`) */
    courts: { id: string; name: string; position: number; sponsor_id?: string | null }[];
    /** Sponsors (back-office : `tournament_sponsors` ; lectures publiques : `sponsors`) */
    tournament_sponsors?: { id: string; name: string }[];
    sponsors?: { id: string; name: string }[];
    tournament_days: { day: string; first_match_at: string; last_match_at: string }[];
    draws: {
      id: string;
      name: string;
      kind: DrawKind;
      starts_on: string;
      ends_on: string;
      match_minutes: number;
      pool_count: number;
      qualified_count: number;
      points_per_win: number;
      points_per_draw: number;
      points_per_loss: number;
      /** Barème et départage (absent ou null : règles d'origine) */
      standing_rules?: Json;
      consolation: string;
      golden_point?: boolean;
      draw_phase_formats: { phase: DrawPhase; bracket: string; score_format: Json }[];
    }[];
  };
  pools: { id: string; draw_id: string; position: number; pool_teams: { team_id: string; position: number }[] }[];
  teams: {
    id: string;
    draw_id: string;
    position: number;
    name: string | null;
    seed: number | null;
    registered_by?: string | null;
    team_players: { full_name: string; slot: number; seed: number | null }[];
  }[];
  matches: {
    id: string;
    draw_id: string;
    number: number;
    phase: DrawPhase;
    bracket: string;
    pool_id: string | null;
    round: number | null;
    slot: number;
    team_a: string | null;
    team_b: string | null;
    source_a: Json;
    source_b: Json;
    court_id: string | null;
    starts_at: string | null;
    duration_minutes: number | null;
    status: BoardMatch["status"];
    score: Json;
    winner: string | null;
    finish: string | null;
    started_at: string | null;
    scored_at?: string | null;
  }[];
  reports?: { match_id: string; team_id: string; status: string; score: Json; finish: string | null; winner: string | null }[];
};

/** Tournoi complet (planning, matchs, scores) à partir des lignes lues : TS des équipes, heures locales. */
export function boardFromRows({ tournament: t, pools, teams, matches, reports = [] }: BoardRows): TournamentBoard {
  const reportByMatch = new Map(reports.map((r) => [r.match_id, r]));
  const drawIds = t.draws.map((d) => d.id);
  const kinds = new Map(t.draws.map((d) => [d.id, d.kind]));
  const rankedTeams = drawIds.flatMap((drawId) =>
    rankTeams(
      teams
        .filter((x) => x.draw_id === drawId)
        .map((x) => ({
          ...x,
          weight: teamWeight(kinds.get(drawId) ?? "team", { seed: x.seed, playerSeeds: x.team_players.map((p) => p.seed) }),
        })),
    ),
  );

  return {
    tournament: {
      id: t.id,
      name: t.name,
      sport: t.sport as SportId,
      startsOn: t.starts_on,
      endsOn: t.ends_on,
      playerScoreEntry: t.player_score_entry,
    },
    courts: labelCourts([...t.courts].sort((a, b) => a.position - b.position), t.tournament_sponsors ?? t.sponsors ?? []).map((c) => ({ id: c.id, name: c.name })),
    days: [...t.tournament_days]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((d) => ({ day: d.day, first: timeToMinutes(d.first_match_at), last: timeToMinutes(d.last_match_at) })),
    draws: [...t.draws]
      .sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.name.localeCompare(b.name, "fr"))
      .map((d) => ({
        id: d.id,
        name: d.name,
        kind: d.kind,
        startsOn: d.starts_on,
        endsOn: d.ends_on,
        matchMinutes: d.match_minutes,
        poolCount: d.pool_count,
        qualifiedCount: d.qualified_count,
        points: standingRulesOf(t.sport as SportId, { win: d.points_per_win, draw: d.points_per_draw, loss: d.points_per_loss }, d.standing_rules ?? null),
        consolation: asConsolation(d.consolation),
        formats: parseFormats(d.draw_phase_formats, "main"),
        consolationFormats: parseFormats(d.draw_phase_formats, "consolation"),
        goldenPoint: d.golden_point ?? false,
      })),
    pools: pools.map((p) => ({
      id: p.id,
      drawId: p.draw_id,
      position: p.position,
      teamIds: [...p.pool_teams].sort((a, b) => a.position - b.position).map((x) => x.team_id),
    })),
    teams: rankedTeams.map((x) => ({
      id: x.id,
      drawId: x.draw_id,
      name: x.name,
      players: [...x.team_players].sort((a, b) => a.slot - b.slot).map((p) => ({ fullName: p.full_name })),
      ts: x.ts,
      registeredBy: x.registered_by ?? null,
    })),
    matches: [...matches]
      .sort((a, b) => a.number - b.number)
      .map<BoardMatch>((m) => {
        const local = m.starts_at ? localFromIso(m.starts_at) : null;
        const r = reportByMatch.get(m.id);
        return {
          id: m.id,
          drawId: m.draw_id,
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
          day: local?.day ?? null,
          start: local?.minutes ?? null,
          customDuration: m.duration_minutes,
          status: m.status,
          finish: asFinish(m.finish),
          winner: m.winner,
          score: parseMatchScore(m.score),
          startedAt: m.started_at,
          scoredAt: m.scored_at ?? null,
          report: r
            ? {
                teamId: r.team_id,
                status: r.status === "disputed" ? "disputed" : "pending",
                score: parseMatchScore(r.score),
                finish: asFinish(r.finish) ?? "played",
                winner: r.winner,
              }
            : null,
        };
      }),
  };
}

/* ---------- Planning ---------- */

export type ScheduleItem = {
  matchId: string;
  /** null : retirer du planning */
  placement: Placement | null;
  /** Durée personnalisée (null : standard) ; absent : durée conservée */
  duration?: number | null;
};

/** Place, déplace ou retire des matchs en une transaction. */
export async function scheduleMatches(supabase: TypedSupabaseClient, tournamentId: string, items: readonly ScheduleItem[]): Promise<number> {
  const payload = items.map((item) => {
    const base: Record<string, Json> = {
      match_id: item.matchId,
      court_id: item.placement?.courtId ?? null,
      starts_at: item.placement ? isoFromLocal(item.placement.day, item.placement.start) : null,
    };
    if (item.duration !== undefined) base.duration_minutes = item.duration;
    return base;
  });
  return (await run(supabase.rpc("schedule_matches", { p_tournament_id: tournamentId, p_items: payload as unknown as Json }))) ?? 0;
}

/** Durée standard d'un match (réglage du tableau, aussi modifiable depuis le planning). */
export async function setDrawsMatchMinutes(supabase: TypedSupabaseClient, drawIds: readonly string[], minutes: number): Promise<void> {
  if (!drawIds.length) return;
  const rows = await run(supabase.from("draws").update({ match_minutes: minutes }).in("id", drawIds).select("id"));
  if (!rows?.length) throw new DataError("forbidden", "errors.data.cannotEditDraw");
}

/** Plage horaire d'un jour (« premier match » / « dernier match », HH:MM). */
export async function setDayHours(supabase: TypedSupabaseClient, tournamentId: string, day: string, first: string, last: string): Promise<void> {
  const rows = await run(
    supabase.from("tournament_days").update({ first_match_at: first, last_match_at: last }).eq("tournament_id", tournamentId).eq("day", day).select("day"),
  );
  if (!rows?.length) throw new DataError("forbidden", DATA_ERROR_MESSAGES.forbidden);
}

/* ---------- Scores ---------- */

export type MatchResultInput = { score: MatchScore | null; finish: MatchFinish; winner: string | null };

/** Score final ou correction (organisateur, co-organisateurs, arbitres). */
export async function saveMatchResult(supabase: TypedSupabaseClient, matchId: string, input: MatchResultInput): Promise<void> {
  await run(
    supabase.rpc("save_match_result", {
      p_match_id: matchId,
      p_score: (input.finish === "walkover" ? null : input.score) as unknown as Json,
      p_finish: input.finish,
      p_winner: input.winner as string,
    }),
  );
}

/** Efface le score (le match redevient « à venir »). */
export async function clearMatchResult(supabase: TypedSupabaseClient, matchId: string): Promise<void> {
  await run(supabase.rpc("clear_match_result", { p_match_id: matchId }));
}

/** Match en cours (LIVE) ou retour « à venir ». */
export async function setMatchLive(supabase: TypedSupabaseClient, matchId: string, live: boolean): Promise<void> {
  await run(supabase.rpc("set_match_live", { p_match_id: matchId, p_live: live }));
}

/** Option « score saisi par les joueurs » du tournoi. */
export async function setPlayerScoreEntry(supabase: TypedSupabaseClient, tournamentId: string, value: boolean): Promise<void> {
  const rows = await run(supabase.from("tournaments").update({ player_score_entry: value }).eq("id", tournamentId).select("id"));
  if (!rows?.length) throw new DataError("forbidden", "errors.sql.cannotEditTournament");
}

/* ---------- Joueurs ---------- */

/** Un joueur propose le score de son match (option active). */
export async function reportMatchScore(supabase: TypedSupabaseClient, matchId: string, input: MatchResultInput): Promise<void> {
  await run(
    supabase.rpc("report_match_score", {
      p_match_id: matchId,
      p_score: (input.finish === "walkover" ? null : input.score) as unknown as Json,
      p_finish: input.finish,
      p_winner: input.winner as string,
    }),
  );
}

/** L'équipe adverse confirme ou conteste le score proposé. */
export async function respondMatchScore(supabase: TypedSupabaseClient, matchId: string, accept: boolean): Promise<void> {
  await run(supabase.rpc("respond_match_score", { p_match_id: matchId, p_accept: accept }));
}

export type PlayerMatch = {
  matchId: string;
  number: number;
  phase: DrawPhase;
  bracket: "main" | "consolation";
  slot: number;
  poolPosition: number | null;
  status: BoardMatch["status"];
  finish: MatchFinish | null;
  score: MatchScore | null;
  winner: string | null;
  day: string | null;
  start: number | null;
  court: string | null;
  teamA: string;
  teamB: string;
  teamAName: string;
  teamBName: string;
  myTeam: string;
  tournament: { id: string; name: string; sport: SportId; playerScoreEntry: boolean };
  draw: { id: string; name: string };
  format: ScoreFormat | null;
  report: { teamId: string; status: "pending" | "disputed"; score: MatchScore | null; finish: MatchFinish; winner: string | null } | null;
};

/** Matchs des équipes que l'utilisateur a inscrites (« Mes matchs à valider »). */
export async function listMyPlayerMatches(supabase: TypedSupabaseClient): Promise<PlayerMatch[]> {
  const data = (await run(supabase.rpc("my_player_matches"))) as unknown;
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return rows.map((r) => {
    const local = typeof r.starts_at === "string" ? localFromIso(r.starts_at) : null;
    const t = (r.tournament ?? {}) as Record<string, unknown>;
    const d = (r.draw ?? {}) as Record<string, unknown>;
    const rep = r.report as Record<string, unknown> | null;
    const format = scoreFormatSchema.safeParse(r.format);
    return {
      matchId: String(r.match_id),
      number: Number(r.number),
      phase: r.phase as DrawPhase,
      bracket: r.bracket === "consolation" ? "consolation" : "main",
      slot: Number(r.slot),
      poolPosition: typeof r.pool_position === "number" ? r.pool_position : null,
      status: r.status as BoardMatch["status"],
      finish: asFinish((r.finish as string | null) ?? null),
      score: parseMatchScore(r.score),
      winner: (r.winner as string | null) ?? null,
      day: local?.day ?? null,
      start: local?.minutes ?? null,
      court: (r.court as string | null) ?? null,
      teamA: String(r.team_a),
      teamB: String(r.team_b),
      teamAName: String(r.team_a_name ?? "—"),
      teamBName: String(r.team_b_name ?? "—"),
      myTeam: String(r.my_team),
      tournament: { id: String(t.id), name: String(t.name), sport: t.sport as SportId, playerScoreEntry: !!t.player_score_entry },
      draw: { id: String(d.id), name: String(d.name) },
      format: format.success ? format.data : null,
      report: rep
        ? {
            teamId: String(rep.team_id),
            status: rep.status === "disputed" ? "disputed" : "pending",
            score: parseMatchScore(rep.score),
            finish: asFinish((rep.finish as string | null) ?? null) ?? "played",
            winner: (rep.winner as string | null) ?? null,
          }
        : null,
    };
  });
}

/** Match terminé du joueur connecté (historique du Profil), vu de son côté. */
export type MatchHistoryItem = {
  matchId: string;
  playedOn: string | null;
  tournamentName: string;
  publicSlug: string | null;
  sport: SportId;
  drawName: string;
  phase: DrawPhase;
  bracket: "main" | "consolation";
  slot: number;
  poolPosition: number | null;
  /** Côté du joueur dans le match (pour afficher le score de son point de vue) */
  mySide: "a" | "b";
  partner: string | null;
  opponents: string;
  score: MatchScore | null;
  finish: MatchFinish | null;
  won: boolean;
};

/** Derniers matchs terminés des paires où figure le nom de la fiche ASPS du joueur connecté. */
export async function getMyMatchHistory(supabase: TypedSupabaseClient, limit = 20): Promise<MatchHistoryItem[]> {
  const data = (await run(supabase.rpc("my_match_history", { p_limit: limit }))) as unknown;
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return rows.map((r) => ({
    matchId: String(r.match_id),
    playedOn: typeof r.played_on === "string" ? r.played_on : null,
    tournamentName: String(r.tournament_name ?? ""),
    publicSlug: typeof r.public_slug === "string" ? r.public_slug : null,
    sport: r.sport as SportId,
    drawName: String(r.draw_name ?? ""),
    phase: r.phase as DrawPhase,
    bracket: r.bracket === "consolation" ? "consolation" : "main",
    slot: Number(r.slot ?? 0),
    poolPosition: r.pool_position == null ? null : Number(r.pool_position),
    mySide: r.my_side === "b" ? "b" : "a",
    partner: typeof r.partner === "string" ? r.partner : null,
    opponents: String(r.opponents ?? ""),
    score: parseMatchScore(r.score),
    finish: (r.finish as MatchFinish | null) ?? null,
    won: r.won === true,
  }));
}
