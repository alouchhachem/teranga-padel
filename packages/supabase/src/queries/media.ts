import {
  MEDIA_BUCKET,
  isMediaPath,
  mediaFileError,
  mediaPath,
  parseTournamentMedia,
  resolveMedia,
  type MediaKind,
  type MediaType,
  type TournamentMedia,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * Logo et affiche du tournoi : fichiers dans le bucket public `tournament-media` (dossier du tournoi),
 * références dans `tournaments.media`, enregistrées par `set_tournament_media` (organisateur et
 * co-organisateurs). Ordre d'un envoi : dépôt du nouveau fichier (nom versionné) → enregistrement → suppression
 * de l'ancien. Un fichier déposé mais non enregistré est retiré aussitôt.
 */

/** Logo et affiche prêts à afficher, à partir de `tournaments.media`. */
export function tournamentMedia(supabase: TypedSupabaseClient, raw: Json | unknown): TournamentMedia {
  return resolveMedia(parseTournamentMedia(raw), (path) => supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl);
}

async function removeFiles(supabase: TypedSupabaseClient, paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove(paths);
  if (error) throw new DataError("unknown", "tournamentMedia.errors.removeFailed");
}

async function setMedia(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  kind: MediaKind,
  path: string | null,
  size?: { width: number; height: number },
): Promise<string | null> {
  const { data, error } = await supabase.rpc("set_tournament_media", {
    p_tournament_id: tournamentId,
    p_kind: kind,
    p_path: path as string,
    p_width: size?.width,
    p_height: size?.height,
  });
  if (error) throw toDataError(error);
  return (data as string | null) ?? null;
}

async function readMedia(supabase: TypedSupabaseClient, tournamentId: string): Promise<TournamentMedia> {
  const { data, error } = await supabase.from("tournaments").select("media").eq("id", tournamentId).maybeSingle();
  if (error) throw toDataError(error);
  return tournamentMedia(supabase, data?.media);
}

/**
 * Envoie le logo ou l'affiche (fichier déjà préparé : logo carré 512 px, affiche réduite) et remplace l'ancien.
 * `body` : fichier (site) ou ArrayBuffer (app). `size` : dimensions de l'affiche. Renvoie le logo et l'affiche.
 */
export async function uploadTournamentMedia(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  kind: MediaKind,
  body: Blob | ArrayBuffer,
  type: MediaType,
  size?: { width: number; height: number },
): Promise<TournamentMedia> {
  const bytes = body instanceof ArrayBuffer ? body.byteLength : body.size;
  const problem = mediaFileError(kind, { type, size: bytes });
  if (problem) throw new DataError("invalid", problem);
  const path = mediaPath(tournamentId, kind, type);
  try {
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, body, { contentType: type, upsert: false, cacheControl: "31536000" });
    if (error) throw new DataError("unknown", "tournamentMedia.errors.uploadFailed");
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw toDataError(error);
  }
  let previous: string | null;
  try {
    previous = await setMedia(supabase, tournamentId, kind, path, size);
  } catch (error) {
    // Non enregistré : le fichier déposé ne doit pas rester.
    await removeFiles(supabase, [path]).catch(() => {});
    throw error;
  }
  // L'ancien fichier n'est plus référencé : on le retire (un échec laisse seulement un fichier inutilisé).
  if (previous && isMediaPath(previous, tournamentId)) await removeFiles(supabase, [previous]).catch(() => {});
  return readMedia(supabase, tournamentId);
}

/** Retire le logo ou l'affiche (référence puis fichier). Renvoie le logo et l'affiche restants. */
export async function removeTournamentMedia(supabase: TypedSupabaseClient, tournamentId: string, kind: MediaKind): Promise<TournamentMedia> {
  const previous = await setMedia(supabase, tournamentId, kind, null);
  if (previous && isMediaPath(previous, tournamentId)) await removeFiles(supabase, [previous]).catch(() => {});
  return readMedia(supabase, tournamentId);
}

/**
 * Supprime tous les fichiers du dossier du tournoi (avant la suppression du tournoi : ensuite, plus personne
 * n'a le droit de les retirer). Organisateur et co-organisateurs.
 */
export async function deleteTournamentFiles(supabase: TypedSupabaseClient, tournamentId: string): Promise<void> {
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  for (;;) {
    const { data, error } = await bucket.list(tournamentId, { limit: 100 });
    if (error) throw new DataError("unknown", "tournamentMedia.errors.removeFailed");
    const paths = (data ?? []).map((f) => `${tournamentId}/${f.name}`).filter((p) => isMediaPath(p, tournamentId));
    if (!paths.length) return;
    await removeFiles(supabase, paths);
    if (paths.length < 100) return;
  }
}

/**
 * Recopie le logo et l'affiche d'un tournoi dans un autre (duplication) : copie des fichiers dans le dossier
 * de la copie (API Storage) puis enregistrement. Sans effet si la source n'a pas d'image ; un échec laisse la
 * copie sans image (jamais de référence vers les fichiers d'un autre tournoi).
 */
export async function copyTournamentMedia(supabase: TypedSupabaseClient, sourceId: string, targetId: string): Promise<void> {
  const { data, error } = await supabase.from("tournaments").select("media").eq("id", sourceId).maybeSingle();
  if (error || !data) return;
  const refs = parseTournamentMedia(data.media);
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  const copy = async (kind: MediaKind, from: string, size?: { width: number; height: number }) => {
    const ext = from.split(".").pop() ?? "";
    const type = ({ png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const)[ext as "png" | "jpg" | "webp"];
    if (!type) return;
    const to = mediaPath(targetId, kind, type);
    const copied = await bucket.copy(from, to);
    if (copied.error) return;
    await setMedia(supabase, targetId, kind, to, size).catch(() => removeFiles(supabase, [to]).catch(() => {}));
  };
  await Promise.all([
    refs.logo ? copy("logo", refs.logo) : null,
    refs.poster ? copy("poster", refs.poster.path, { width: refs.poster.width, height: refs.poster.height }) : null,
  ]);
}
