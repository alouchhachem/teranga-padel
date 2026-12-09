import {
  GALLERY_BUCKET,
  GALLERY_MAX_PER_HOUR,
  GALLERY_MAX_PHOTOS,
  GALLERY_SIGNED_URL_SECONDS,
  isPhotoPath,
  parseGallerySettings,
  photoFileError,
  photoPaths,
  type GalleryPhoto,
  type GallerySettings,
} from "@tournois/core";
import type { EmailSponsor } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DataError, toDataError } from "../data-errors";
import { emailSponsors } from "./sponsors";
import type { Json } from "../database.types";

/*
 * Galerie photos du tournoi (temporaire) : bucket PRIVÉ `tournament-photos`, lignes `tournament_photos` sans accès
 * direct (fonctions SQL). Lecture : `get_tournament_gallery(slug)` (sans compte) puis URL signées de courte durée
 * (`createSignedUrls` : Storage ne signe que si la règle de lecture l'autorise pour ce visiteur).
 * Ajout : place réservée (`reserve_tournament_photo`, limites en base) → dépôt photo + vignette → confirmation.
 */

export type GalleryData =
  | { enabled: false }
  | {
      enabled: true;
      tournamentId: string;
      settings: GallerySettings;
      /** Dernier jour où les photos sont visibles (fin + N jours) */
      until: string;
      /** Jour actuel à Paris (base) */
      today: string;
      canAdd: boolean;
      canModerate: boolean;
      canReport: boolean;
      /** Les photos ajoutées par ce visiteur sont publiées directement */
      directPublish: boolean;
      maxPhotos: number;
      maxPerHour: number;
      total: number;
      myLastHour: number;
      photos: GalleryPhoto[];
    };

export const NO_GALLERY: GalleryData = { enabled: false };

type RawPhoto = {
  id: string;
  path: string;
  thumb: string;
  width: number;
  height: number;
  bytes: number;
  status: "pending" | "published";
  created_at: string;
  day: string;
  mine: boolean;
  by_team: boolean;
  reported_by_me: boolean;
  reports: number | null;
  author: string | null;
};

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

/** Galerie d'un tournoi (onglet Photos) ; `{ enabled: false }` si désactivée, fermée ou non visible. */
export async function getGallery(supabase: TypedSupabaseClient, slug: string): Promise<GalleryData> {
  const raw = await rpc<Record<string, unknown> | null>(supabase.rpc("get_tournament_gallery", { p_slug: slug }));
  if (!raw || raw.enabled !== true) return NO_GALLERY;
  return {
    enabled: true,
    tournamentId: String(raw.tournament_id),
    settings: { ...parseGallerySettings(raw.settings), enabled: true },
    until: String(raw.until),
    today: String(raw.today),
    canAdd: raw.can_add === true,
    canModerate: raw.can_moderate === true,
    canReport: raw.can_report === true,
    directPublish: raw.direct_publish === true,
    maxPhotos: Number(raw.max_photos ?? GALLERY_MAX_PHOTOS),
    maxPerHour: Number(raw.max_per_hour ?? GALLERY_MAX_PER_HOUR),
    total: Number(raw.total ?? 0),
    myLastHour: Number(raw.my_last_hour ?? 0),
    photos: ((raw.photos ?? []) as RawPhoto[]).map((p) => ({
      id: p.id,
      path: p.path,
      thumbPath: p.thumb,
      width: p.width,
      height: p.height,
      bytes: p.bytes,
      status: p.status,
      createdAt: p.created_at,
      day: p.day,
      mine: p.mine,
      byTeam: p.by_team,
      reportedByMe: p.reported_by_me,
      reports: p.reports === null || p.reports === undefined ? null : Number(p.reports),
      author: p.author ?? null,
    })),
  };
}

/** URL signées (durée courte) des fichiers donnés : chemin → adresse. Les fichiers refusés sont absents. */
export async function signGalleryUrls(
  supabase: TypedSupabaseClient,
  paths: string[],
  options: { download?: boolean; expiresIn?: number } = {},
): Promise<Record<string, string>> {
  const urls: Record<string, string> = {};
  const bucket = supabase.storage.from(GALLERY_BUCKET);
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100);
    if (!chunk.length) continue;
    const { data, error } = await bucket.createSignedUrls(chunk, options.expiresIn ?? GALLERY_SIGNED_URL_SECONDS, options.download ? { download: true } : undefined);
    if (error) throw new DataError("unknown", "gallery.errors.loadFailed");
    for (const item of data ?? []) if (item.path && item.signedUrl && !item.error) urls[item.path] = item.signedUrl;
  }
  return urls;
}

async function removeFiles(supabase: TypedSupabaseClient, paths: string[]): Promise<void> {
  const bucket = supabase.storage.from(GALLERY_BUCKET);
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100);
    if (!chunk.length) continue;
    const { error } = await bucket.remove(chunk);
    if (error) throw new DataError("unknown", "gallery.errors.removeFailed");
  }
}

/** Photo prête à envoyer : JPEG réduit (2000 px) et vignette. `body` : fichier (site) ou ArrayBuffer (app). */
export type PreparedPhoto = { body: Blob | ArrayBuffer; thumb: Blob | ArrayBuffer; width: number; height: number };

const byteSize = (b: Blob | ArrayBuffer) => (b instanceof ArrayBuffer ? b.byteLength : b.size);

/** Envoie une photo ; renvoie son statut (`published` ou `pending` : en attente de validation). */
export async function uploadGalleryPhoto(supabase: TypedSupabaseClient, tournamentId: string, photo: PreparedPhoto): Promise<"published" | "pending"> {
  const bytes = byteSize(photo.body);
  const problem = photoFileError({ type: "image/jpeg", size: bytes }, photo.width, photo.height);
  if (problem) throw new DataError("invalid", problem);
  const id = await rpc<string>(
    supabase.rpc("reserve_tournament_photo", { p_tournament_id: tournamentId, p_width: photo.width, p_height: photo.height, p_bytes: bytes }),
  );
  const { path, thumbPath } = photoPaths(tournamentId, id);
  const bucket = supabase.storage.from(GALLERY_BUCKET);
  try {
    const main = await bucket.upload(path, photo.body, { contentType: "image/jpeg", upsert: false, cacheControl: "86400" });
    if (main.error) throw new DataError("unknown", "gallery.errors.uploadFailed");
    const thumb = await bucket.upload(thumbPath, photo.thumb, { contentType: "image/jpeg", upsert: false, cacheControl: "86400" });
    if (thumb.error) throw new DataError("unknown", "gallery.errors.uploadFailed");
    return await rpc<"published" | "pending">(supabase.rpc("confirm_tournament_photo", { p_photo_id: id }));
  } catch (error) {
    // Place abandonnée : fichiers et ligne retirés (sinon, la tâche de nuit s'en charge après une heure).
    await removeFiles(supabase, [path, thumbPath]).catch(() => {});
    await supabase.rpc("delete_tournament_photo", { p_photo_id: id }).then(
      () => {},
      () => {},
    );
    if (error instanceof DataError) throw error;
    throw toDataError(error);
  }
}

/** Retire une photo (auteur, organisateur, co-organisateurs) : fichiers puis ligne. */
export async function deleteGalleryPhoto(supabase: TypedSupabaseClient, photo: Pick<GalleryPhoto, "id" | "path" | "thumbPath">): Promise<void> {
  await removeFiles(supabase, [photo.path, photo.thumbPath]);
  await rpc(supabase.rpc("delete_tournament_photo", { p_photo_id: photo.id }));
}

/** Publie une photo en attente ou signalée (organisation). */
export async function publishGalleryPhoto(supabase: TypedSupabaseClient, photoId: string): Promise<void> {
  await rpc(supabase.rpc("publish_tournament_photo", { p_photo_id: photoId }));
}

/** Signale une photo ; renvoie le nombre de signalements. */
export async function reportGalleryPhoto(supabase: TypedSupabaseClient, photoId: string): Promise<number> {
  return Number(await rpc<number>(supabase.rpc("report_tournament_photo", { p_photo_id: photoId })));
}

/** Réglages de la galerie (lecture directe du tournoi, organisation). */
export async function getGallerySettings(supabase: TypedSupabaseClient, tournamentId: string): Promise<GallerySettings> {
  const { data, error } = await supabase.from("tournaments").select("gallery").eq("id", tournamentId).maybeSingle();
  if (error) throw toDataError(error);
  return parseGallerySettings(data?.gallery);
}

/**
 * Enregistre les réglages. Désactiver la galerie supprime toutes ses photos (en base) ; leurs fichiers sont retirés
 * ici (un échec les laisse à la tâche de nuit). Renvoie les réglages enregistrés et le nombre de photos supprimées.
 */
export async function saveGallerySettings(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  settings: GallerySettings,
): Promise<{ settings: GallerySettings; removed: number }> {
  const result = await rpc<{ settings: Json; removed: string[] }>(
    supabase.rpc("set_gallery_settings", { p_tournament_id: tournamentId, p_settings: settings as unknown as Json }),
  );
  const removed = (result.removed ?? []).filter((p) => isPhotoPath(p, tournamentId));
  if (removed.length) await removeFiles(supabase, removed).catch(() => {});
  return { settings: parseGallerySettings(result.settings), removed: Math.round(removed.length / 2) };
}

/**
 * Retire tous les fichiers de la galerie d'un tournoi (avant sa suppression : ensuite, plus personne n'a le droit de
 * les retirer ; la tâche de nuit rattrape un échec). Organisateur et co-organisateurs.
 */
export async function deleteTournamentPhotos(supabase: TypedSupabaseClient, tournamentId: string): Promise<void> {
  const bucket = supabase.storage.from(GALLERY_BUCKET);
  for (let guard = 0; guard < 20; guard++) {
    const { data, error } = await bucket.list(tournamentId, { limit: 100 });
    if (error) throw new DataError("unknown", "gallery.errors.removeFailed");
    const paths = (data ?? []).map((f) => `${tournamentId}/${f.name}`).filter((p) => isPhotoPath(p, tournamentId));
    if (!paths.length) return;
    await removeFiles(supabase, paths);
    if (paths.length < 100) return;
  }
}

/** Rappel « suppression dans 2 jours » à envoyer à un contributeur. */
export type GalleryReminder = {
  email: string;
  locale: string;
  displayName: string;
  tournament: string;
  publicSlug: string;
  until: string;
  photos: number;
  /** Sponsors du tournoi (option « e-mails » active) */
  sponsors: EmailSponsor[];
};

/**
 * Rappels à envoyer (marqués envoyés à la lecture : un seul e-mail par contributeur et par tournoi). Client
 * « service » seulement (tâche planifiée du site) : la fonction SQL est réservée à ce rôle.
 */
export async function takeGalleryReminders(supabase: TypedSupabaseClient, limit = 200): Promise<GalleryReminder[]> {
  const rows = await rpc<Record<string, unknown>[] | null>(supabase.rpc("take_gallery_reminders", { p_limit: limit }));
  return (rows ?? []).map((r) => ({
    email: String(r.email ?? ""),
    locale: String(r.locale ?? "fr"),
    displayName: String(r.display_name ?? ""),
    tournament: String(r.tournament ?? ""),
    publicSlug: String(r.public_slug ?? ""),
    until: String(r.until ?? ""),
    photos: Number(r.photos ?? 0),
    sponsors: emailSponsors(supabase, r.sponsors),
  }));
}
