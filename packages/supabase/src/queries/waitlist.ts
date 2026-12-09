import { playersTeamName, sortWaitlist, teamWeight, type DrawKind, type DuplicateTournamentInput, type TeamInput, type TeamOrigin } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { listTeamContacts } from "./guest-registrations";
import { copyTournamentMedia } from "./media";
import { copyTournamentSponsors } from "./sponsors";
import { DataError, toDataError } from "../data-errors";
import { sqlNull } from "./tournaments";

/*
 * Liste d'attente (organisateurs : liste, ajout manuel, ordre, option d'acceptation automatique ; e-mails des
 * joueurs promus ; compteur public) et duplication d'un tournoi. La promotion se fait en base, sous verrou.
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

export type WaitlistTeam = {
  id: string;
  name: string | null;
  seed: number | null;
  players: { id: string; slot: number; fullName: string; seed: number | null }[];
  displayName: string;
  weight: number | null;
  waitlistPosition: number | null;
  createdAt: string;
  contactPhone: string | null;
  /** E-mail de contact d'une équipe sans compte (organisateur et co-organisateurs seulement) */
  contactEmail: string | null;
  /** Origine (null : contacts non lisibles, arbitre) */
  origin: TeamOrigin | null;
  /** Nom du compte qui a demandé l'inscription (null : saisie par l'organisation) */
  registeredByName: string | null;
  registeredBy: string | null;
};

/** Liste d'attente d'un tableau, dans l'ordre (organisateurs, co-organisateurs et arbitres : RLS). */
export async function listWaitlist(supabase: TypedSupabaseClient, drawId: string, kind: DrawKind): Promise<WaitlistTeam[]> {
  const [rows, contacts] = await Promise.all([
    run(
      supabase
        .from("teams")
        .select("id, name, seed, contact_phone, created_at, registered_by, waitlist_position, team_players(id, slot, full_name, seed)")
        .eq("draw_id", drawId)
        .eq("status", "waitlisted"),
    ).then((data) => data ?? []),
    listTeamContacts(supabase, drawId),
  ]);
  const ids = [...new Set(rows.map((r) => r.registered_by).filter((x): x is string => !!x))];
  let names = new Map<string, string>();
  if (ids.length) {
    try {
      const profiles = await run(supabase.from("profiles").select("id, display_name").in("id", ids));
      names = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
    } catch {
      // Profils indisponibles : l'équipe s'affiche sans le nom du compte.
    }
  }
  return sortWaitlist(
    rows.map((row) => {
      const players = [...row.team_players].sort((a, b) => a.slot - b.slot).map((p) => ({ id: p.id, slot: p.slot, fullName: p.full_name, seed: p.seed }));
      return {
        id: row.id,
        name: row.name,
        seed: row.seed,
        players,
        displayName: playersTeamName({ name: row.name, players: players.map((p) => ({ full_name: p.fullName })) }),
        weight: teamWeight(kind, { seed: row.seed, playerSeeds: players.map((p) => p.seed) }),
        waitlistPosition: row.waitlist_position,
        createdAt: row.created_at,
        contactPhone: contacts[row.id]?.phone ?? row.contact_phone,
        contactEmail: contacts[row.id]?.email ?? null,
        origin: contacts[row.id]?.origin ?? null,
        registeredBy: row.registered_by,
        registeredByName: row.registered_by ? (names.get(row.registered_by) ?? null) : null,
      };
    }),
  );
}

/** Ajoute une équipe à la fin de la liste d'attente (tableau complet). Renvoie son id. */
export async function addWaitlistTeam(supabase: TypedSupabaseClient, drawId: string, input: TeamInput): Promise<string> {
  const id = await run(
    supabase.rpc("add_waitlist_team", {
      p_draw_id: drawId,
      p_name: sqlNull(input.name),
      p_seed: sqlNull(input.seed),
      p_players: input.players.map((p) => ({ full_name: p.name, seed: p.seed })),
    }),
  );
  if (!id) throw new DataError("unknown", "errors.data.unknown");
  return id;
}

/** Nouvel ordre de la liste d'attente (toutes les équipes, dans l'ordre voulu). */
export async function reorderWaitlist(supabase: TypedSupabaseClient, drawId: string, teamIds: string[]): Promise<void> {
  await run(supabase.rpc("reorder_waitlist", { p_draw_id: drawId, p_team_ids: teamIds }));
}

/** Option du tableau « Accepter automatiquement depuis la liste d'attente ». */
export async function setWaitlistAutoAccept(supabase: TypedSupabaseClient, drawId: string, value: boolean): Promise<void> {
  const rows = await run(supabase.from("draws").update({ waitlist_auto_accept: value }).eq("id", drawId).select("id"));
  if (!rows?.length) throw new DataError("forbidden", "errors.data.cannotEditDraw");
}

/** E-mail à envoyer à un joueur sorti de la liste d'attente. */
export type WaitlistNotification = {
  id: string;
  confirmed: boolean;
  email: string;
  locale: string;
  displayName: string;
  team: string;
  draw: string;
  drawId: string;
  tournament: string;
  publicSlug: string;
  /** Équipe sans compte : e-mail de contact */
  guest: boolean;
};

/**
 * E-mails des joueurs promus d'un tableau, pas encore envoyés : marqués comme envoyés et renvoyés (organisateurs
 * et co-organisateurs). À n'appeler que si l'envoi d'e-mails est configuré.
 */
export async function takeWaitlistNotifications(supabase: TypedSupabaseClient, drawId: string): Promise<WaitlistNotification[]> {
  const rows = ((await run(supabase.rpc("take_waitlist_notifications", { p_draw_id: drawId }))) ?? []) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    confirmed: r.status === "confirmed",
    email: String(r.email ?? ""),
    locale: String(r.locale ?? "fr"),
    displayName: String(r.display_name ?? ""),
    team: String(r.team ?? ""),
    draw: String(r.draw ?? ""),
    drawId: String(r.draw_id ?? drawId),
    tournament: String(r.tournament ?? ""),
    publicSlug: String(r.public_slug ?? ""),
    guest: r.guest === true,
  }));
}

/** Nombre d'équipes en liste d'attente par tableau aux équipes publiques (page publique). */
export async function getPublicWaitlist(supabase: TypedSupabaseClient, slug: string): Promise<Record<string, number>> {
  const data = (await run(supabase.rpc("get_public_waitlist", { p_slug: slug }))) as Record<string, unknown> | null;
  const out: Record<string, number> = {};
  for (const [id, count] of Object.entries(data ?? {})) out[id] = Number(count) || 0;
  return out;
}

/** Duplique un tournoi (organisateur ou co-organisateur du tournoi source). Renvoie l'id de la copie (brouillon). */
export async function duplicateTournament(supabase: TypedSupabaseClient, sourceId: string, input: DuplicateTournamentInput): Promise<string> {
  const id = await run(
    supabase.rpc("duplicate_tournament", {
      p_source_id: sourceId,
      p_name: input.name,
      p_starts_on: input.startsOn,
      p_copy_teams: input.copyTeams,
    }),
  );
  if (!id) throw new DataError("unknown", "errors.data.unknown");
  // Logo et affiche recopiés dans le dossier de la copie (la copie reste sans image si cela échoue).
  // Logos des sponsors recopiés de même (les sponsors eux-mêmes sont recopiés par la base).
  await Promise.all([copyTournamentMedia(supabase, sourceId, id).catch(() => {}), copyTournamentSponsors(supabase, sourceId, id).catch(() => {})]);
  return id;
}
