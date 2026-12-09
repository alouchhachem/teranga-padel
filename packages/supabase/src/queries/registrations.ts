import { playersTeamName, type DrawKind, type SportId, type TeamInput, type TeamOrigin, type TeamStatus } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DataError, toDataError } from "../data-errors";
import { claimGuestRegistrations, listTeamContacts } from "./guest-registrations";
import { currentUserId, sqlNull } from "./tournaments";

/*
 * Inscriptions par lien : formulaire public, demandes (register_team), suivi par le demandeur,
 * validation par l'organisateur.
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

export type RegistrationForm = {
  tournament: { id: string; name: string; sport: SportId; city: string; venue: string; startsOn: string; endsOn: string; organizerName: string | null; publicSlug: string };
  draw: {
    id: string;
    name: string;
    kind: DrawKind;
    teamCount: number;
    startsOn: string;
    endsOn: string;
    registrationLink: boolean;
    registrationOpen: boolean;
    registrationClosesAt: string | null;
    confirmedTeams: number;
    /** Places réservées : équipes sorties de la liste d'attente qui attendent la validation */
    reservedTeams: number;
    /** Équipes en liste d'attente */
    waitlistedTeams: number;
    /** Poules générées : plus de promotion automatique */
    generated: boolean;
  };
};

/** Tableau et tournoi d'un lien d'inscription (lisible sans compte) ; null si introuvable ou non publié. */
export async function getRegistrationForm(supabase: TypedSupabaseClient, slug: string, drawId: string): Promise<RegistrationForm | null> {
  if (!/^[0-9a-f-]{36}$/i.test(drawId)) return null;
  const data = (await run(supabase.rpc("get_registration_form", { p_slug: slug, p_draw_id: drawId }))) as Record<string, Record<string, unknown>> | null;
  if (!data) return null;
  const t = data.tournament;
  const d = data.draw;
  return {
    tournament: {
      id: t.id as string,
      name: t.name as string,
      sport: t.sport as SportId,
      city: t.city as string,
      venue: t.venue as string,
      startsOn: t.starts_on as string,
      endsOn: t.ends_on as string,
      organizerName: (t.organizer_name as string | null) ?? null,
      publicSlug: t.public_slug as string,
    },
    draw: {
      id: d.id as string,
      name: d.name as string,
      kind: d.kind as DrawKind,
      teamCount: d.team_count as number,
      startsOn: d.starts_on as string,
      endsOn: d.ends_on as string,
      registrationLink: d.registration_link as boolean,
      registrationOpen: d.registration_open as boolean,
      registrationClosesAt: (d.registration_closes_at as string | null) ?? null,
      confirmedTeams: Number(d.confirmed_teams ?? 0),
      reservedTeams: Number(d.reserved_teams ?? 0),
      waitlistedTeams: Number(d.waitlisted_teams ?? 0),
      generated: d.generated === true,
    },
  };
}

/**
 * Envoie une demande d'inscription (équipe au statut « en attente »). Tableau complet : `waitlist` inscrit
 * l'équipe en liste d'attente (sinon la base refuse). Renvoie son id.
 */
export async function registerTeam(
  supabase: TypedSupabaseClient,
  drawId: string,
  input: TeamInput & { contactPhone: string | null },
  options: { waitlist?: boolean } = {},
): Promise<string> {
  const id = await run(
    supabase.rpc("register_team", {
      p_draw_id: drawId,
      p_name: sqlNull(input.name),
      p_seed: sqlNull(input.seed),
      p_players: input.players.map((p) => ({ full_name: p.name, seed: p.seed })),
      p_contact_phone: sqlNull(input.contactPhone),
      p_waitlist: options.waitlist === true,
    }),
  );
  if (!id) throw new DataError("unknown", "errors.data.registrationNotSaved");
  return id;
}

export type Registration = {
  id: string;
  status: TeamStatus;
  name: string | null;
  seed: number | null;
  displayName: string;
  players: { fullName: string; seed: number | null }[];
  contactPhone: string | null;
  /** E-mail de contact d'une équipe sans compte (organisateur et co-organisateurs seulement) */
  contactEmail: string | null;
  /** Sans compte, rattachée à un compte, compte, saisie (null : inconnue, contacts non lisibles) */
  origin: TeamOrigin | null;
  createdAt: string;
  /** Nom affiché du compte qui a fait la demande */
  registeredByName: string | null;
  /** Sortie automatique de la liste d'attente (ISO) */
  promotedAt: string | null;
  /** Rang dans la liste d'attente (1 = la prochaine), statut « waitlisted » seulement */
  waitlistRank: number | null;
};

type RegistrationRow = {
  id: string;
  status: TeamStatus;
  name: string | null;
  seed: number | null;
  contact_phone: string | null;
  created_at: string;
  registered_by: string | null;
  promoted_at: string | null;
  waitlist_rank?: number | null;
  linked?: boolean;
  team_players: { slot: number; full_name: string; seed: number | null }[];
};

const REGISTRATION_COLUMNS = "id, status, name, seed, contact_phone, created_at, registered_by, promoted_at, team_players(slot, full_name, seed)";

function mapRegistration(row: RegistrationRow, names: Map<string, string>): Registration {
  const players = [...row.team_players].sort((a, b) => a.slot - b.slot).map((p) => ({ fullName: p.full_name, seed: p.seed }));
  return {
    id: row.id,
    status: row.status,
    name: row.name,
    seed: row.seed,
    displayName: playersTeamName({ name: row.name, players: players.map((p) => ({ full_name: p.fullName })) }),
    players,
    contactPhone: row.contact_phone,
    contactEmail: null,
    origin: null,
    createdAt: row.created_at,
    registeredByName: row.registered_by ? (names.get(row.registered_by) ?? null) : null,
    promotedAt: row.promoted_at ?? null,
    waitlistRank: row.waitlist_rank == null ? null : Number(row.waitlist_rank),
  };
}

/** Inscription du compte connecté, avec son tableau et son tournoi (« Mes demandes d'inscription »). */
export type MyRegistration = Registration & {
  /** Inscrite sans compte puis rattachée à ce compte (même e-mail vérifié) */
  linked: boolean;
  draw: { id: string; name: string; kind: DrawKind; generated: boolean };
  tournament: { id: string; name: string; sport: SportId; city: string; startsOn: string; endsOn: string; publicSlug: string };
};

type MyRegistrationRow = RegistrationRow & {
  draw: { id: string; name: string; kind: DrawKind; generated: boolean };
  tournament: { id: string; name: string; sport: SportId; city: string; starts_on: string; ends_on: string; public_slug: string };
};

/**
 * Inscriptions du compte connecté (un tableau, ou toutes), la plus récente d'abord : statut, rang dans la liste
 * d'attente (calculé par la base sur toute la liste), promotion. Les équipes inscrites sans compte avec l'e-mail
 * vérifié du compte y sont d'abord rattachées.
 */
export async function listMyRegistrations(supabase: TypedSupabaseClient, drawId?: string): Promise<MyRegistration[]> {
  await currentUserId(supabase);
  await claimGuestRegistrations(supabase);
  const rows = ((await run(supabase.rpc("my_registrations", drawId ? { p_draw_id: drawId } : {}))) ?? []) as unknown as MyRegistrationRow[];
  return rows.map((r) => ({
    ...mapRegistration(r, new Map()),
    linked: r.linked === true,
    draw: { id: r.draw.id, name: r.draw.name, kind: r.draw.kind, generated: r.draw.generated === true },
    tournament: {
      id: r.tournament.id,
      name: r.tournament.name,
      sport: r.tournament.sport,
      city: r.tournament.city,
      startsOn: r.tournament.starts_on,
      endsOn: r.tournament.ends_on,
      publicSlug: r.tournament.public_slug,
    },
  }));
}

/**
 * Le demandeur retire son inscription : demande en attente, liste d'attente, ou équipe confirmée tant qu'elle
 * n'est pas placée dans une poule. Une place libérée fait monter la liste d'attente (en base).
 */
export async function cancelRegistration(supabase: TypedSupabaseClient, teamId: string): Promise<void> {
  await run(supabase.rpc("withdraw_registration", { p_team_id: teamId }));
}

/**
 * Demandes d'inscription d'un tableau (organisateurs) : en attente puis refusées, avec l'origine et le contact
 * (e-mail, téléphone) lus par `get_team_contacts` — vides pour un arbitre.
 */
export async function listRegistrationRequests(supabase: TypedSupabaseClient, drawId: string): Promise<Registration[]> {
  const [rows, contacts] = await Promise.all([
    run(supabase.from("teams").select(REGISTRATION_COLUMNS).eq("draw_id", drawId).in("status", ["pending", "rejected"]).order("created_at")).then(
      (data) => (data ?? []) as RegistrationRow[],
    ),
    listTeamContacts(supabase, drawId),
  ]);
  const ids = [...new Set(rows.map((r) => r.registered_by).filter((x): x is string => !!x))];
  let names = new Map<string, string>();
  if (ids.length) {
    try {
      const profiles = await run(supabase.from("profiles").select("id, display_name").in("id", ids));
      names = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
    } catch {
      // Profils indisponibles : la demande s'affiche sans le nom du compte.
    }
  }
  const order: Record<TeamStatus, number> = { pending: 0, rejected: 1, confirmed: 2, waitlisted: 3 };
  return rows
    .map((r) => {
      const registration = mapRegistration(r, names);
      const contact = contacts[r.id];
      return contact
        ? { ...registration, origin: contact.origin, contactEmail: contact.email, contactPhone: contact.phone ?? registration.contactPhone }
        : registration;
    })
    .sort((a, b) => order[a.status] - order[b.status]);
}

/** Accepte (l'équipe compte dans l'effectif) ou refuse une demande. */
export async function reviewRegistration(supabase: TypedSupabaseClient, teamId: string, accept: boolean): Promise<void> {
  const rows = await run(
    supabase
      .from("teams")
      .update({ status: accept ? "confirmed" : "rejected" })
      .eq("id", teamId)
      .in("status", accept ? ["pending", "rejected"] : ["pending"])
      .select("id"),
  );
  if (!rows?.length) throw new DataError("forbidden", "errors.data.registrationAlreadyReviewed");
}

/** Ouverture manuelle et date de clôture du lien d'inscription. */
export async function setDrawRegistration(
  supabase: TypedSupabaseClient,
  drawId: string,
  open: boolean,
  closesAt: string | null,
): Promise<void> {
  await run(supabase.rpc("set_draw_registration", { p_draw_id: drawId, p_open: open, p_closes_at: sqlNull(closesAt) }));
}
