"use server";

import { refresh } from "next/cache";
import { TEAM_LINK_ROLES, type TeamLinkRole } from "@tournois/core";
import { leaveTeamLink, regenerateTeamLink, removeLinkMembers, setTeamLink, toDataError } from "@tournois/supabase";
import { createClient } from "@/lib/supabase/server";

/*
 * Server Actions de l'équipe d'organisation par lien (lot 8). Les droits sont vérifiés par la base :
 * réglages réservés à l'organisateur (`get_team_links`, `set_team_link`…), « Quitter » à la personne entrée.
 */

export type TeamActionResult = { ok: true } | { ok: false; error: string };

const isRole = (v: unknown): v is TeamLinkRole => TEAM_LINK_ROLES.includes(v as TeamLinkRole);

async function run(fn: (supabase: Awaited<ReturnType<typeof createClient>>) => Promise<unknown>, doRefresh = true): Promise<TeamActionResult> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
  if (!data?.claims) return { ok: false, error: "errors.data.sessionExpired" };
  try {
    await fn(supabase);
  } catch (error) {
    return { ok: false, error: toDataError(error).message };
  }
  if (doRefresh) refresh();
  return { ok: true };
}

export async function setTeamLinkAction(tournamentId: string, role: string, changes: { enabled?: boolean; pinRequired?: boolean }): Promise<TeamActionResult> {
  if (!isRole(role)) return { ok: false, error: "errors.data.invalid" };
  return run((s) => setTeamLink(s, tournamentId, role, { enabled: changes.enabled, pinRequired: changes.pinRequired }));
}

export async function regenerateTeamLinkAction(tournamentId: string, role: string, what: "link" | "pin"): Promise<TeamActionResult> {
  if (!isRole(role) || (what !== "link" && what !== "pin")) return { ok: false, error: "errors.data.invalid" };
  return run((s) => regenerateTeamLink(s, tournamentId, role, what));
}

export async function removeLinkMembersAction(tournamentId: string, userIds: string[]): Promise<TeamActionResult> {
  if (!Array.isArray(userIds) || !userIds.length) return { ok: false, error: "errors.data.invalid" };
  return run((s) => removeLinkMembers(s, tournamentId, userIds.slice(0, 50)));
}

/** « Quitter » : retire son accès par lien ; une session anonyme est ensuite fermée sur cet appareil. */
export async function leaveTeamLinkAction(tournamentId: string | null): Promise<TeamActionResult> {
  return run(async (s) => {
    const { data } = await s.auth.getClaims();
    const anonymous = data?.claims?.is_anonymous === true;
    const { data: rows } = await s.rpc("my_link_access");
    const access = (rows ?? []) as { tournament_id: string }[];
    // Un tournoi, ou tous (« Quitter cet appareil »).
    const targets = tournamentId ? [tournamentId] : access.map((r) => r.tournament_id);
    for (const id of targets) await leaveTeamLink(s, id);
    // Session sans compte qui n'a plus aucun accès : elle est fermée sur cet appareil.
    if (anonymous && access.every((r) => targets.includes(r.tournament_id))) await s.auth.signOut({ scope: "local" });
  }, false);
}
