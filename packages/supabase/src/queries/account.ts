import { FEEDBACK_BUCKET, GALLERY_BUCKET, isPhotoPath, type SportId } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DataError, toDataError } from "../data-errors";
import { deleteTournamentPhotos } from "./gallery";
import { deleteTournamentFiles } from "./media";

/*
 * Suppression du compte (exigée par l'App Store et le Play Store). Même code sur le site et dans l'app.
 *
 * 1. `getAccountDeletionSummary` : ce qui sera supprimé (écran d'explication), dont les tournois possédés et
 *    leurs co-organisateurs AVEC COMPTE (transfert possible).
 * 2. `deleteMyAccount` : retire d'abord les fichiers que les règles Storage permettent encore de retirer (dossiers
 *    des tournois supprimés, photos ajoutées, captures d'écran du compte), puis appelle `delete_my_account`, qui
 *    fait le reste en une transaction et supprime la ligne `auth.users`. Un fichier qui n'a pas pu être retiré
 *    est « sans ligne » : la tâche de nuit (Edge Function `gallery-cleanup`) l'efface la nuit suivante.
 */

export type DeletionCandidate = { userId: string; name: string };

export type OwnedTournament = {
  id: string;
  name: string;
  sport: SportId;
  startsOn: string;
  endsOn: string;
  status: string;
  teams: number;
  photos: number;
  hasLogo: boolean;
  hasPoster: boolean;
  /** Co-organisateurs avec un compte Teranga Padel (vide : le tournoi sera supprimé). */
  candidates: DeletionCandidate[];
};

export type AccountDeletionSummary = {
  /** Session ouverte par un lien d'équipe, sans compte : rien à supprimer (« Quitter »). */
  anonymous: boolean;
  tournaments: OwnedTournament[];
  staffRoles: number;
  teams: number;
  photos: number;
  photoFiles: string[];
  feedback: number;
  predictions: number;
  follows: number;
  pushTokens: number;
};

export type AccountDeletionResult = { transferred: number; tournamentsDeleted: number; photosDeleted: number; filesPending: boolean };

const num = (v: unknown) => Number(v ?? 0) || 0;

async function rpc<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  let result: { data: unknown; error: unknown };
  try {
    result = await query;
  } catch (error) {
    throw toDataError(error);
  }
  if (result.error) throw toDataError(result.error);
  return result.data as T;
}

export function parseDeletionSummary(raw: unknown): AccountDeletionSummary {
  const r = (raw ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    anonymous: r.anonymous === true,
    tournaments: list(r.tournaments).map((t) => ({
      id: String(t.id),
      name: String(t.name ?? ""),
      sport: String(t.sport ?? "") as SportId,
      startsOn: String(t.starts_on ?? ""),
      endsOn: String(t.ends_on ?? ""),
      status: String(t.status ?? ""),
      teams: num(t.teams),
      photos: num(t.photos),
      hasLogo: t.has_logo === true,
      hasPoster: t.has_poster === true,
      candidates: list(t.candidates).map((c) => ({ userId: String(c.user_id), name: String(c.name ?? "") })),
    })),
    staffRoles: num(r.staff_roles),
    teams: num(r.teams),
    photos: num(r.photos),
    photoFiles: Array.isArray(r.photo_files) ? (r.photo_files as unknown[]).map(String) : [],
    feedback: num(r.feedback),
    predictions: num(r.predictions),
    follows: num(r.follows),
    pushTokens: num(r.push_tokens),
  };
}

/** Résumé de ce que la suppression du compte connecté va toucher. */
export async function getAccountDeletionSummary(supabase: TypedSupabaseClient): Promise<AccountDeletionSummary> {
  return parseDeletionSummary(await rpc(supabase.rpc("account_deletion_summary")));
}

/** Retire des fichiers par lots de 100 ; renvoie false si un lot a échoué. */
async function removeAll(supabase: TypedSupabaseClient, bucket: string, paths: string[]): Promise<boolean> {
  let ok = true;
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await supabase.storage.from(bucket).remove(paths.slice(i, i + 100)).catch(() => ({ error: true }));
    if (error) ok = false;
  }
  return ok;
}

/** Captures d'écran du compte (dossier `<compte>/` du bucket privé des suggestions). */
async function screenshotPaths(supabase: TypedSupabaseClient, userId: string): Promise<string[] | null> {
  const { data, error } = await supabase.storage.from(FEEDBACK_BUCKET).list(userId, { limit: 1000 }).catch(() => ({ data: null, error: true }));
  if (error) return null;
  return (data ?? []).filter((f) => f.name && !f.name.startsWith(".")).map((f) => `${userId}/${f.name}`);
}

/**
 * Supprime le compte connecté. `transfers` : `{ "<tournoi>": "<co-organisateur>" }` (voir `deletionTransfers`) ;
 * les autres tournois possédés sont supprimés. Les transferts sont vérifiés AVANT de retirer le moindre fichier :
 * un choix invalide n'efface rien.
 */
export async function deleteMyAccount(
  supabase: TypedSupabaseClient,
  userId: string,
  transfers: Record<string, string>,
): Promise<AccountDeletionResult> {
  const summary = await getAccountDeletionSummary(supabase);
  if (summary.anonymous) throw new DataError("forbidden", "errors.sql.linkNotAccount");
  for (const [tournamentId, target] of Object.entries(transfers)) {
    const t = summary.tournaments.find((x) => x.id === tournamentId);
    if (!t || !t.candidates.some((c) => c.userId === target)) throw new DataError("invalid", "errors.sql.transferImpossible");
  }

  // Fichiers : tant que le compte et les tournois existent, les règles Storage permettent de les retirer.
  let filesOk = true;
  for (const t of summary.tournaments.filter((x) => !transfers[x.id])) {
    await deleteTournamentFiles(supabase, t.id).catch(() => (filesOk = false));
    await deleteTournamentPhotos(supabase, t.id).catch(() => (filesOk = false));
  }
  filesOk = (await removeAll(supabase, GALLERY_BUCKET, summary.photoFiles.filter((p) => isPhotoPath(p)))) && filesOk;
  const shots = await screenshotPaths(supabase, userId);
  filesOk = (shots !== null && (await removeAll(supabase, FEEDBACK_BUCKET, shots))) && filesOk;

  const result = await rpc<Record<string, unknown>>(supabase.rpc("delete_my_account", { p_transfers: transfers }));
  return {
    transferred: num(result?.transferred),
    tournamentsDeleted: num(result?.tournaments_deleted),
    photosDeleted: num(result?.photos_deleted),
    filesPending: !filesOk,
  };
}

/** Avertissement à envoyer à un compte inactif depuis 3 ans (moins 30 jours). Dates au format AAAA-MM-JJ. */
export type InactiveAccountNotice = {
  userId: string;
  email: string;
  locale: string;
  displayName: string;
  deleteOn: string;
  lastActivity: string;
  tournaments: number;
};

/**
 * Avertissements à envoyer (rôle « service » seulement : tâche planifiée du site). Chaque lecture compte comme
 * une tentative (une par jour, 3 au plus) ; la date de suppression est fixée à la première. Voir
 * supabase/migrations/20261208000000_nettoyage_donnees.sql.
 */
export async function takeInactiveAccountNotices(supabase: TypedSupabaseClient, limit = 100): Promise<InactiveAccountNotice[]> {
  const rows = await rpc<Record<string, unknown>[] | null>(supabase.rpc("take_inactive_account_notices", { p_limit: limit }));
  return (rows ?? []).map((r) => ({
    userId: String(r.user_id ?? ""),
    email: String(r.email ?? ""),
    locale: String(r.locale ?? "fr"),
    displayName: String(r.display_name ?? ""),
    deleteOn: String(r.delete_on ?? ""),
    lastActivity: String(r.last_activity ?? ""),
    tournaments: num(r.tournaments),
  }));
}

/** Résultat de l'envoi d'un avertissement (journal) : envoyé, ou raison de l'échec. */
export async function finishInactiveAccountNotice(supabase: TypedSupabaseClient, userId: string, sent: boolean, error?: string): Promise<void> {
  await rpc(supabase.rpc("finish_inactive_account_notice", { p_user_id: userId, p_sent: sent, p_error: error }));
}
