import {
  formatLinkCode,
  parseJoinResult,
  type JoinDevice,
  type JoinResult,
  type LinkMember,
  type MemberRole,
  type TeamLinkRole,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DataError, toDataError } from "../data-errors";
import { tournamentMedia } from "./media";

/*
 * Équipe d'organisation par lien (lot 8) : réglages de l'organisateur (liens, code à 4 chiffres, personnes
 * entrées), page d'arrivée (session anonyme puis `join_tournament_by_link`), bannière « Accès par lien ».
 * Tout passe par des fonctions SQL security definer : les liens ne sont jamais lisibles directement.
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

export type TeamLink = {
  role: TeamLinkRole;
  enabled: boolean;
  /** « K7P2-9QXM » (recalculé par la base, jamais stocké en clair) */
  code: string;
  pinRequired: boolean;
  /** Code à 4 chiffres (lien co-organisateur) */
  pin: string | null;
  regeneratedAt: string | null;
};

export type TeamLinks = {
  /** Dernier jour de validité (lendemain de la fin du tournoi) */
  validUntil: string;
  /** Faux une fois ce jour passé : les liens et les accès sont fermés */
  open: boolean;
  links: TeamLink[];
  members: LinkMember[];
};

type TeamLinksRow = {
  valid_until: string;
  open: boolean;
  links: { role: TeamLinkRole; enabled: boolean; code: string; pin_required: boolean; pin: string | null; regenerated_at: string | null }[] | null;
  members: { user_id: string; display_name: string | null; role: MemberRole; joined_at: string; device: JoinDevice | null; anonymous: boolean }[] | null;
};

/** Liens et personnes entrées par lien (organisateur seulement ; les liens sont créés à la première lecture). */
export async function getTeamLinks(supabase: TypedSupabaseClient, tournamentId: string): Promise<TeamLinks> {
  const row = (await run(supabase.rpc("get_team_links", { p_tournament_id: tournamentId }))) as unknown as TeamLinksRow;
  return {
    validUntil: row.valid_until,
    open: row.open,
    links: (row.links ?? []).map((l) => ({
      role: l.role,
      enabled: l.enabled,
      code: formatLinkCode(l.code),
      pinRequired: l.pin_required,
      pin: l.pin,
      regeneratedAt: l.regenerated_at,
    })),
    members: (row.members ?? []).map((m) => ({
      userId: m.user_id,
      displayName: m.display_name ?? "—",
      role: m.role,
      joinedAt: m.joined_at,
      device: m.device,
      anonymous: m.anonymous,
    })),
  };
}

/** Active / coupe un lien, ou demande / retire le code à 4 chiffres (co-organisateur). */
export async function setTeamLink(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  role: TeamLinkRole,
  changes: { enabled?: boolean; pinRequired?: boolean },
): Promise<void> {
  await run(
    supabase.rpc("set_team_link", {
      p_tournament_id: tournamentId,
      p_role: role,
      p_enabled: (changes.enabled ?? null) as boolean,
      p_pin_required: (changes.pinRequired ?? null) as boolean,
    }),
  );
}

/** Nouveau lien (l'ancien ne fonctionne plus) ou nouveau code à 4 chiffres. */
export async function regenerateTeamLink(supabase: TypedSupabaseClient, tournamentId: string, role: TeamLinkRole, what: "link" | "pin"): Promise<void> {
  await run(supabase.rpc("regenerate_team_link", { p_tournament_id: tournamentId, p_role: role, p_what: what }));
}

/** Retire des personnes entrées par lien (tous leurs appareils) : elles perdent l'accès aussitôt. */
export async function removeLinkMembers(supabase: TypedSupabaseClient, tournamentId: string, userIds: string[]): Promise<number> {
  return (await run(supabase.rpc("remove_link_members", { p_tournament_id: tournamentId, p_user_ids: userIds }))) ?? 0;
}

export type TeamLinkInfo =
  | { status: "unknown" }
  | {
      status: "ok" | "disabled" | "expired";
      role: TeamLinkRole;
      pinRequired: boolean;
      tournamentId: string;
      tournamentName: string;
      startsOn: string;
      endsOn: string;
      validUntil: string;
      /** Logo du tournoi (adresse publique), sinon initiales */
      logoUrl: string | null;
      /** Rôle déjà obtenu sur ce tournoi par la session courante */
      myRole: MemberRole | null;
    };

/** Ce que donne un lien (page d'arrivée, sans session possible). */
export async function getTeamLinkInfo(supabase: TypedSupabaseClient, code: string): Promise<TeamLinkInfo> {
  const r = (await run(supabase.rpc("get_team_link_info", { p_code: code }))) as Record<string, unknown> | null;
  if (!r || r.status === "unknown" || !r.role) return { status: "unknown" };
  return {
    status: r.status as "ok" | "disabled" | "expired",
    role: r.role as TeamLinkRole,
    pinRequired: r.pin_required === true,
    tournamentId: String(r.tournament_id),
    tournamentName: String(r.tournament_name),
    startsOn: String(r.starts_on),
    endsOn: String(r.ends_on),
    validUntil: String(r.valid_until),
    logoUrl: tournamentMedia(supabase, r.media).logoUrl,
    myRole: (r.my_role as MemberRole | null) ?? null,
  };
}

/** La session courante est-elle anonyme (ouverte par un lien d'équipe, sans compte) ? */
export async function isAnonymousSession(supabase: TypedSupabaseClient): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.is_anonymous === true;
  } catch {
    return false;
  }
}

/**
 * Arrivée par le lien : ouvre une session anonyme sur l'appareil s'il n'y en a pas (sans compte), puis
 * entre dans l'équipe avec le rôle du lien. Avec un compte déjà connecté, c'est ce compte qui reçoit le rôle.
 */
export async function joinTeamByLink(
  supabase: TypedSupabaseClient,
  input: { code: string; firstName: string; pin?: string | null; device?: JoinDevice | null },
): Promise<JoinResult> {
  let hasSession = false;
  try {
    hasSession = !!(await supabase.auth.getSession()).data.session;
  } catch {
    hasSession = false;
  }
  if (!hasSession) {
    let result;
    try {
      result = await supabase.auth.signInAnonymously();
    } catch (error) {
      throw toDataError(error);
    }
    if (result.error || !result.data.session) {
      throw new DataError(
        result.error && /anonymous/i.test(result.error.message) ? "forbidden" : "network",
        result.error && /anonymous/i.test(result.error.message) ? "errors.data.anonymousDisabled" : "errors.data.network",
      );
    }
  }
  const raw = await run(
    supabase.rpc("join_tournament_by_link", {
      p_code: input.code,
      p_first_name: input.firstName,
      p_pin: input.pin ?? undefined,
      p_device: input.device ?? undefined,
    }),
  );
  return parseJoinResult(raw);
}

export type LinkAccess = {
  tournamentId: string;
  tournamentName: string;
  role: MemberRole;
  displayName: string | null;
  validUntil: string;
  open: boolean;
};

/** Accès par lien de la session courante (bannière, accueil sans compte). */
export async function listMyLinkAccess(supabase: TypedSupabaseClient): Promise<LinkAccess[]> {
  const rows = ((await run(supabase.rpc("my_link_access"))) ?? []) as unknown as {
    tournament_id: string;
    tournament_name: string;
    role: MemberRole;
    display_name: string | null;
    valid_until: string;
    open: boolean;
  }[];
  return rows.map((r) => ({
    tournamentId: r.tournament_id,
    tournamentName: r.tournament_name,
    role: r.role,
    displayName: r.display_name,
    validUntil: r.valid_until,
    open: r.open,
  }));
}

/** « Quitter » : la personne entrée par lien retire son accès à ce tournoi. */
export async function leaveTeamLink(supabase: TypedSupabaseClient, tournamentId: string): Promise<void> {
  await run(supabase.rpc("leave_team_link", { p_tournament_id: tournamentId }));
}

/** Auteurs des scores d'un tournoi (« saisi par Marc ») : équipe d'organisation seulement (RLS). */
export type MatchAuthors = Map<string, { scoreBy: string | null; liveBy: string | null }>;

export async function getMatchAuthors(supabase: TypedSupabaseClient, tournamentId: string): Promise<MatchAuthors> {
  try {
    const rows = await run(supabase.from("match_authors").select("match_id, score_by, live_by").eq("tournament_id", tournamentId));
    return new Map((rows ?? []).map((r) => [r.match_id, { scoreBy: r.score_by, liveBy: r.live_by }]));
  } catch {
    // Pas membre (ou réseau) : pas d'auteur affiché.
    return new Map();
  }
}
