import {
  parseDisplaySettings,
  parseGallerySettings,
  type GallerySettings,
  parsePublicPage,
  parsePredictionSettings,
  type PredictionSettings,
  rankTeams,
  scoreFormatSchema,
  storedStandingRulesSchema,
  playersTeamName,
  teamWeight,
  type CreateTournamentInput,
  type DisplaySettings,
  type ConsolationMode,
  type DrawInput,
  type DrawKind,
  type DrawPhase,
  type MemberRole,
  type PublicPageSettings,
  type TournamentMedia,
  type ScoreFormat,
  type SportId,
  type StoredStandingRules,
  type TeamStatus,
  type TeamInput,
  type TournamentSettingsInput,
  type TournamentStatus,
  type Visibility,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { deleteTournamentPhotos } from "./gallery";
import { deleteTournamentFiles, tournamentMedia } from "./media";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * Requêtes des tournois, tableaux et équipes. Elles reçoivent le client (web : cookies ; mobile :
 * AsyncStorage) et lèvent une `DataError` au message français en cas d'échec.
 */

function check<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw toDataError(result.error);
  return result.data;
}

/** Résultat facultatif (maybeSingle) : null si absent. */
async function runMaybe<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  try {
    return check(await query);
  } catch (error) {
    throw toDataError(error);
  }
}

/** Résultat obligatoire (liste, id renvoyé par une fonction SQL). */
async function run<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const data = await runMaybe(query);
  if (data === null || data === undefined) throw new DataError("not_found", DATA_ERROR_MESSAGES.not_found);
  return data as NonNullable<T>;
}

/** Les fonctions SQL acceptent null pour ces paramètres ; les types générés ne le disent pas. */
export function sqlNull<T>(value: T | null): T {
  return value as T;
}

export async function currentUserId(supabase: TypedSupabaseClient): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (id) return id;
    const { data: user } = await supabase.auth.getUser();
    if (user.user) return user.user.id;
  } catch (error) {
    throw toDataError(error);
  }
  throw new DataError("forbidden", "errors.data.sessionExpired");
}

/* ---------- Types renvoyés ---------- */

/** Tournoi dans la liste « Mes tournois » (organisés ou co-organisés). */
export type MyTournament = {
  id: string;
  name: string;
  sport: SportId;
  city: string;
  startsOn: string;
  endsOn: string;
  status: TournamentStatus;
  visibility: Visibility;
  role: MemberRole;
  drawCount: number;
  /** Équipes inscrites (tous tableaux) */
  registeredTeams: number;
  /** Équipes prévues (somme des effectifs des tableaux) */
  plannedTeams: number;
};

export type Court = { id: string; name: string; position: number };
export type TournamentDay = { day: string; firstMatchAt: string; lastMatchAt: string };

export type DrawSummary = {
  id: string;
  name: string;
  kind: DrawKind;
  startsOn: string;
  endsOn: string;
  teamCount: number;
  poolCount: number;
  qualifiedCount: number;
  pointsPerWin: number;
  pointsPerDraw: number;
  pointsPerLoss: number;
  matchMinutes: number;
  matchMarginMinutes: number;
  goldenPoint: boolean;
  /** Barème et départage (null : règles d'origine du tableau) */
  standing: StoredStandingRules | null;
  teamsPublic: boolean;
  registrationManual: boolean;
  registrationLink: boolean;
  /** Lien d'inscription ouvert (fermeture manuelle) */
  registrationOpen: boolean;
  /** Date de clôture du lien (ISO) */
  registrationClosesAt: string | null;
  /** Équipes inscrites (confirmées) */
  registeredTeams: number;
  /** Demandes d'inscription en attente */
  pendingTeams: number;
  /** Places réservées : équipes sorties de la liste d'attente, en attente de validation */
  reservedTeams: number;
  /** Équipes en liste d'attente */
  waitlistedTeams: number;
  /** « Accepter automatiquement depuis la liste d'attente » */
  waitlistAutoAccept: boolean;
  /** Poules générées (plus de promotion automatique depuis la liste d'attente) */
  generated: boolean;
  formats: Partial<Record<DrawPhase, ScoreFormat>>;
  /** Tableau de consolante et ses formats */
  consolation: ConsolationMode;
  consolationFormats: Partial<Record<DrawPhase, ScoreFormat>>;
};

export type TournamentDetail = {
  id: string;
  name: string;
  sport: SportId;
  organizerName: string | null;
  startsOn: string;
  endsOn: string;
  venue: string;
  city: string;
  visibility: Visibility;
  status: TournamentStatus;
  publicSlug: string;
  defaultMatchMinutes: number;
  /** Option « score saisi par les joueurs » */
  playerScoreEntry: boolean;
  /** Réglages de l'affichage sur écran (valeurs par défaut complétées) */
  displaySettings: DisplaySettings;
  /** Réglages de la page publique (valeurs par défaut complétées) */
  publicPage: PublicPageSettings;
  /** Pronostics (désactivés par défaut) */
  predictions: PredictionSettings;
  /** Logo et affiche (adresses publiques) */
  media: TournamentMedia;
  /** Galerie photos (désactivée par défaut) */
  gallery: GallerySettings;
  /** Rôle de l'utilisateur courant (null : simple visiteur d'un tournoi public) */
  myRole: MemberRole | null;
  /** L'utilisateur courant est entré par un lien d'équipe (bannière « Accès … par lien ») */
  myViaLink: boolean;
  /** Prénom donné à l'arrivée par lien, sinon nom du profil */
  myName: string | null;
  courts: Court[];
  days: TournamentDay[];
  draws: DrawSummary[];
  /** Membres de l'équipe d'organisation, avec leur nom affiché */
  members: { userId: string; role: MemberRole; displayName: string; viaLink: boolean }[];
};

export type TeamPlayer = { id: string; slot: number; fullName: string; seed: number | null };

export type RankedTeam = {
  id: string;
  position: number;
  name: string | null;
  seed: number | null;
  players: TeamPlayer[];
  displayName: string;
  /** Poids calculé (null : sans poids) */
  weight: number | null;
  /** Tête de série : 1 = TS1 */
  ts: number;
};

/* ---------- Lecture ---------- */

type DrawRow = {
  id: string;
  name: string;
  kind: DrawKind;
  starts_on: string;
  ends_on: string;
  team_count: number;
  pool_count: number;
  qualified_count: number;
  points_per_win: number;
  points_per_draw: number;
  points_per_loss: number;
  match_minutes: number;
  match_margin_minutes: number;
  golden_point: boolean;
  standing_rules: Json | null;
  teams_public: boolean;
  registration_manual: boolean;
  registration_link: boolean;
  registration_open: boolean;
  registration_closes_at: string | null;
  consolation: string;
  waitlist_auto_accept: boolean;
  teams: { status: TeamStatus; promoted_at: string | null }[];
  pools: { count: number }[];
  draw_phase_formats: { phase: DrawPhase; bracket: string; score_format: Json }[];
};

const DRAW_COLUMNS =
  "id, name, kind, starts_on, ends_on, team_count, pool_count, qualified_count, points_per_win, points_per_draw, points_per_loss, match_minutes, match_margin_minutes, golden_point, standing_rules, teams_public, registration_manual, registration_link, registration_open, registration_closes_at, consolation, waitlist_auto_accept, teams(status, promoted_at), pools(count), draw_phase_formats(phase, bracket, score_format)";

function parseFormats(rows: { phase: DrawPhase; bracket: string; score_format: Json }[], bracket = "main"): Partial<Record<DrawPhase, ScoreFormat>> {
  const formats: Partial<Record<DrawPhase, ScoreFormat>> = {};
  for (const row of rows) {
    if (row.bracket !== bracket) continue;
    const parsed = scoreFormatSchema.safeParse(row.score_format);
    if (parsed.success) formats[row.phase] = parsed.data;
  }
  return formats;
}

/** Barème lu en base ; null si absent (règles d'origine) ou illisible. */
function parseStanding(value: Json | null): StoredStandingRules | null {
  if (value === null) return null;
  const parsed = storedStandingRulesSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function mapDraw(row: DrawRow): DrawSummary {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    teamCount: row.team_count,
    poolCount: row.pool_count,
    qualifiedCount: row.qualified_count,
    pointsPerWin: row.points_per_win,
    pointsPerDraw: row.points_per_draw,
    pointsPerLoss: row.points_per_loss,
    matchMinutes: row.match_minutes,
    matchMarginMinutes: row.match_margin_minutes,
    goldenPoint: row.golden_point,
    standing: parseStanding(row.standing_rules),
    teamsPublic: row.teams_public,
    registrationManual: row.registration_manual,
    registrationLink: row.registration_link,
    registrationOpen: row.registration_open,
    registrationClosesAt: row.registration_closes_at,
    registeredTeams: row.teams.filter((t) => t.status === "confirmed").length,
    pendingTeams: row.teams.filter((t) => t.status === "pending").length,
    reservedTeams: row.teams.filter((t) => t.status === "pending" && t.promoted_at).length,
    waitlistedTeams: row.teams.filter((t) => t.status === "waitlisted").length,
    waitlistAutoAccept: row.waitlist_auto_accept !== false,
    generated: (row.pools?.[0]?.count ?? 0) > 0,
    formats: parseFormats(row.draw_phase_formats),
    consolation: row.consolation === "first_round_losers" || row.consolation === "non_qualified" ? row.consolation : "none",
    consolationFormats: parseFormats(row.draw_phase_formats, "consolation"),
  };
}

/** Tournois dont l'utilisateur fait partie de l'équipe d'organisation, du plus récent au plus ancien. */
export async function listMyTournaments(supabase: TypedSupabaseClient): Promise<MyTournament[]> {
  const userId = await currentUserId(supabase);
  const rows = await run(
    supabase
      .from("tournaments")
      .select(
        "id, name, sport, city, starts_on, ends_on, status, visibility, tournament_members!inner(user_id, role), draws(team_count, teams(status))",
      )
      .eq("tournament_members.user_id", userId)
      .order("starts_on", { ascending: false })
      .order("created_at", { ascending: false }),
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    sport: row.sport,
    city: row.city,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
    visibility: row.visibility,
    role: row.tournament_members[0]?.role ?? "organizer",
    drawCount: row.draws.length,
    registeredTeams: row.draws.reduce((sum, d) => sum + d.teams.filter((t) => t.status === "confirmed").length, 0),
    plannedTeams: row.draws.reduce((sum, d) => sum + d.team_count, 0),
  }));
}

/** Tournoi complet : terrains, jours, tableaux (avec formats et nombre d'équipes), équipe d'organisation. */
export async function getTournament(supabase: TypedSupabaseClient, id: string): Promise<TournamentDetail | null> {
  const row = await runMaybe(
    supabase
      .from("tournaments")
      .select(
        `id, name, sport, organizer_name, starts_on, ends_on, venue, city, visibility, status, public_slug, default_match_minutes, player_score_entry, display_settings, public_page, predictions, media, gallery,
         courts(id, name, position), tournament_days(day, first_match_at, last_match_at),
         tournament_members(user_id, role, display_name, joined_via_link), draws(${DRAW_COLUMNS})`,
      )
      .eq("id", id)
      .maybeSingle(),
  );
  if (!row) return null;

  let userId: string | null = null;
  try {
    userId = (await supabase.auth.getSession()).data.session?.user.id ?? null;
  } catch {
    userId = null;
  }

  const members = row.tournament_members;
  let names = new Map<string, string>();
  if (members.length) {
    try {
      const profiles = await run(
        supabase.from("profiles").select("id, display_name").in("id", members.map((m) => m.user_id)),
      );
      names = new Map(profiles.map((p) => [p.id, p.display_name]));
    } catch {
      // Profils indisponibles : on affiche « Membre ».
    }
  }
  const roleOrder: Record<MemberRole, number> = { organizer: 0, co_organizer: 1, referee: 2 };

  return {
    id: row.id,
    name: row.name,
    sport: row.sport,
    organizerName: row.organizer_name,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    venue: row.venue,
    city: row.city,
    visibility: row.visibility,
    status: row.status,
    publicSlug: row.public_slug,
    defaultMatchMinutes: row.default_match_minutes,
    playerScoreEntry: row.player_score_entry,
    displaySettings: parseDisplaySettings(row.display_settings),
    publicPage: parsePublicPage(row.public_page),
    predictions: parsePredictionSettings(row.predictions),
    media: tournamentMedia(supabase, row.media),
    gallery: parseGallerySettings(row.gallery),
    myRole: members.find((m) => m.user_id === userId)?.role ?? null,
    myViaLink: members.find((m) => m.user_id === userId)?.joined_via_link === true,
    myName: (() => {
      const me = members.find((m) => m.user_id === userId);
      return me ? (me.display_name ?? names.get(me.user_id) ?? null) : null;
    })(),
    courts: [...row.courts].sort((a, b) => a.position - b.position),
    days: [...row.tournament_days]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((d) => ({ day: d.day, firstMatchAt: d.first_match_at.slice(0, 5), lastMatchAt: d.last_match_at.slice(0, 5) })),
    draws: (row.draws as unknown as DrawRow[])
      .map(mapDraw)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.name.localeCompare(b.name, "fr")),
    members: [...members]
      .sort((a, b) => roleOrder[a.role] - roleOrder[b.role])
      .map((m) => ({ userId: m.user_id, role: m.role, displayName: m.display_name ?? names.get(m.user_id) ?? "Membre", viaLink: m.joined_via_link })),
  };
}

/** Un tableau et le contexte de son tournoi (nom, sport, dates). */
export async function getDraw(
  supabase: TypedSupabaseClient,
  drawId: string,
): Promise<(DrawSummary & { tournament: { id: string; name: string; sport: SportId; startsOn: string; endsOn: string; courtCount: number } }) | null> {
  const row = await runMaybe(
    supabase
      .from("draws")
      .select(`${DRAW_COLUMNS}, tournaments(id, name, sport, starts_on, ends_on, courts(count))`)
      .eq("id", drawId)
      .maybeSingle(),
  );
  if (!row || !row.tournaments) return null;
  const t = row.tournaments as unknown as { id: string; name: string; sport: SportId; starts_on: string; ends_on: string; courts: { count: number }[] };
  return {
    ...mapDraw(row as unknown as DrawRow),
    tournament: { id: t.id, name: t.name, sport: t.sport, startsOn: t.starts_on, endsOn: t.ends_on, courtCount: t.courts[0]?.count ?? 0 },
  };
}

/** Équipes d'un tableau, classées par poids (TS1…TSn ; sans poids en fin, dans l'ordre d'ajout). */
export async function listDrawTeams(supabase: TypedSupabaseClient, drawId: string, kind: DrawKind): Promise<RankedTeam[]> {
  const rows = await run(
    supabase
      .from("teams")
      .select("id, position, name, seed, team_players(id, slot, full_name, seed)")
      .eq("draw_id", drawId)
      .eq("status", "confirmed")
      .order("position"),
  );
  return rankTeams(
    rows.map((row) => {
      const players = [...row.team_players]
        .sort((a, b) => a.slot - b.slot)
        .map((p) => ({ id: p.id, slot: p.slot, fullName: p.full_name, seed: p.seed }));
      return {
        id: row.id,
        position: row.position,
        name: row.name,
        seed: row.seed,
        players,
        displayName: playersTeamName({ name: row.name, players: players.map((p) => ({ full_name: p.fullName })) }),
        weight: teamWeight(kind, { seed: row.seed, playerSeeds: players.map((p) => p.seed) }),
      };
    }),
  );
}

/* ---------- Écriture ---------- */

/** Crée le tournoi (brouillon) avec ses terrains et ses jours, en une transaction. Renvoie son id. */
export async function createTournament(supabase: TypedSupabaseClient, input: CreateTournamentInput): Promise<string> {
  return run(
    supabase.rpc("create_tournament", {
      p_name: sqlNull(input.name),
      p_sport: input.sport,
      p_organizer_name: sqlNull(input.organizerName || null),
      p_starts_on: input.startsOn,
      p_ends_on: input.endsOn,
      p_venue: input.venue,
      p_city: input.city,
      p_visibility: input.visibility,
      p_courts: input.courts,
      p_first_match: input.firstMatch,
      p_last_match: input.lastMatch,
    }),
  );
}

/** Paramètres du tournoi : infos, terrains (diff par id), plage horaire de chaque jour. */
export async function updateTournamentSettings(
  supabase: TypedSupabaseClient,
  id: string,
  input: TournamentSettingsInput,
): Promise<void> {
  await runMaybe(
    supabase.rpc("update_tournament", {
      p_tournament_id: id,
      p_name: sqlNull(input.name),
      p_organizer_name: sqlNull(input.organizerName || null),
      p_starts_on: input.startsOn,
      p_ends_on: input.endsOn,
      p_venue: input.venue,
      p_city: input.city,
      p_visibility: input.visibility,
      p_courts: input.courts.map((c) => (c.id ? { id: c.id, name: c.name } : { name: c.name })),
      p_days: input.days.map((d) => ({ day: d.day, first_match_at: d.firstMatch, last_match_at: d.lastMatch })),
    }),
  );
}

/** Publie le tournoi (brouillon → publié). */
export async function publishTournament(supabase: TypedSupabaseClient, id: string): Promise<void> {
  const rows = await run(supabase.from("tournaments").update({ status: "published" }).eq("id", id).select("id"));
  if (!rows.length) throw new DataError("forbidden", "errors.data.cannotPublish");
}

/**
 * Supprime le tournoi (organisateur uniquement). Ses fichiers (logo, affiche) sont retirés d'abord : une fois
 * le tournoi supprimé, plus personne n'a le droit de les retirer (et la base ne peut pas supprimer un fichier).
 */
export async function deleteTournament(supabase: TypedSupabaseClient, id: string): Promise<void> {
  await deleteTournamentFiles(supabase, id);
  // Photos de la galerie : un échec n'empêche pas la suppression (la tâche de nuit retire les fichiers sans ligne).
  await deleteTournamentPhotos(supabase, id).catch(() => {});
  const rows = await run(supabase.from("tournaments").delete().eq("id", id).select("id"));
  if (!rows.length) throw new DataError("forbidden", "errors.data.cannotDeleteTournament");
}

/** Crée (drawId null) ou modifie un tableau et ses formats par phase. Renvoie son id. */
export async function saveDraw(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  drawId: string | null,
  input: DrawInput,
): Promise<string> {
  return run(
    supabase.rpc("save_draw", {
      p_tournament_id: tournamentId,
      p_draw_id: sqlNull(drawId),
      p_draw: {
        name: input.name,
        kind: input.kind,
        starts_on: input.startsOn,
        ends_on: input.endsOn,
        team_count: input.teamCount,
        pool_count: input.poolCount,
        qualified_count: input.qualifiedCount,
        points_per_win: input.pointsWin,
        points_per_draw: input.pointsDraw,
        points_per_loss: input.pointsLoss,
        match_minutes: input.matchMinutes,
        match_margin_minutes: input.marginMinutes,
        golden_point: input.goldenPoint,
        standing_rules: (input.standing ?? null) as unknown as Json,
        registration_link: input.registrationLink,
        consolation: input.consolation ?? "none",
        consolation_formats: (input.consolation ?? "none") === "none" ? {} : ((input.consolationFormats ?? {}) as unknown as Json),
      },
      p_formats: input.formats as unknown as Json,
    }),
  );
}

export async function deleteDraw(supabase: TypedSupabaseClient, drawId: string): Promise<void> {
  const rows = await run(supabase.from("draws").delete().eq("id", drawId).select("id"));
  if (!rows.length) throw new DataError("forbidden", "errors.data.cannotDeleteDraw");
}

/** Interrupteur « Équipes visibles sur la page publique ». */
export async function setDrawTeamsPublic(supabase: TypedSupabaseClient, drawId: string, value: boolean): Promise<void> {
  const rows = await run(supabase.from("draws").update({ teams_public: value }).eq("id", drawId).select("id"));
  if (!rows.length) throw new DataError("forbidden", "errors.data.cannotEditDraw");
}

/** Crée (teamId null) ou modifie une équipe et ses joueurs. Renvoie son id. */
export async function saveTeam(
  supabase: TypedSupabaseClient,
  drawId: string,
  teamId: string | null,
  input: TeamInput,
): Promise<string> {
  return run(
    supabase.rpc("save_team", {
      p_draw_id: sqlNull(drawId),
      p_team_id: sqlNull(teamId),
      p_name: sqlNull(input.name),
      p_seed: sqlNull(input.seed),
      p_players: input.players.map((p) => ({ full_name: p.name, seed: p.seed })),
    }),
  );
}

export async function deleteTeam(supabase: TypedSupabaseClient, teamId: string): Promise<void> {
  const rows = await run(supabase.from("teams").delete().eq("id", teamId).select("id"));
  if (!rows.length) throw new DataError("forbidden", "errors.data.cannotDeleteTeam");
}
