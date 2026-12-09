/**
 * Galerie photos du tournoi, conservée temporairement (maquettes Galerie-Public et Galerie-Reglages) :
 * règles partagées par le site et l'app.
 *
 * - Réglages dans `tournaments.gallery` (jsonb, `{}` = désactivée) : qui ajoute (équipe d'organisation ou tous les
 *   comptes), validation avant publication, conservation après la fin du tournoi (3, 7 ou 14 jours).
 * - Fichiers dans le bucket PRIVÉ `tournament-photos` : `<tournoi>/<photo>.jpg` (2000 px au plus, JPEG ~80 %) et
 *   `<tournoi>/<photo>-t.jpg` (vignette). Lecture par URL signée de courte durée (la base vérifie les droits).
 * - Les photos sont visibles jusqu'au `fin du tournoi + N jours` inclus (heure de Paris), puis supprimées
 *   définitivement la nuit suivante (tâche planifiée).
 *
 * La base applique les mêmes règles (`supabase/migrations/20261128000000_gallery.sql`).
 */
import { z } from "zod";
import { addDays, daysBetween, formatDateLong } from "./dates";
import { emailLayout, type EmailContent } from "./feedback";
import type { CoreI18n } from "./i18n";
import { sponsorsEmailFooter, type EmailSponsor } from "./sponsors";

export const GALLERY_BUCKET = "tournament-photos";
export const GALLERY_RETENTION_DAYS = [3, 7, 14] as const;
export type GalleryRetention = (typeof GALLERY_RETENTION_DAYS)[number];
export const GALLERY_CONTRIBUTORS = ["team", "accounts"] as const;
export type GalleryContributors = (typeof GALLERY_CONTRIBUTORS)[number];

/** Limites (vérifiées en base). */
export const GALLERY_MAX_PHOTOS = 300;
export const GALLERY_MAX_PER_HOUR = 25;
/** Signalements qui remettent une photo en attente. */
export const GALLERY_REPORT_THRESHOLD = 3;
/** Rappel « suppression dans 2 jours ». */
export const GALLERY_WARNING_DAYS = 2;

/** Préparation sur l'appareil : plus grand côté, qualité JPEG, poids visé et maximal. */
export const PHOTO_MAX_SIDE = 2000;
export const PHOTO_QUALITY = 0.8;
export const PHOTO_QUALITY_STEPS = [0.8, 0.7, 0.6, 0.5] as const;
export const PHOTO_TARGET_BYTES = 700 * 1024;
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** Fichier choisi trop lourd pour être réduit sur l'appareil (mémoire). */
export const PHOTO_SOURCE_MAX_BYTES = 40 * 1024 * 1024;
export const THUMB_MAX_SIDE = 480;
export const THUMB_QUALITY = 0.7;
/** Photos choisies en une fois. */
export const PHOTO_PICK_MAX = 25;
/** Durée des URL signées (secondes) : la liste est relue (et les adresses renouvelées) avant leur expiration. */
export const GALLERY_SIGNED_URL_SECONDS = 3600;
/** Photos par fichier ZIP (« Tout télécharger » par lots : ~50 Mo chacun au plus). */
export const GALLERY_ZIP_BATCH = 100;

export type GallerySettings = {
  enabled: boolean;
  contributors: GalleryContributors;
  /** Valider les photos des participants avant publication */
  moderation: boolean;
  retentionDays: GalleryRetention;
};

export const DEFAULT_GALLERY_SETTINGS: GallerySettings = { enabled: false, contributors: "team", moderation: true, retentionDays: 7 };

export const gallerySettingsSchema = z.object({
  enabled: z.boolean(),
  contributors: z.enum(GALLERY_CONTRIBUTORS),
  moderation: z.boolean(),
  retentionDays: z.union([z.literal(3), z.literal(7), z.literal(14)]),
}) satisfies z.ZodType<GallerySettings>;

/** Réglages lus en base : chaque valeur absente ou invalide prend sa valeur par défaut. */
export function parseGallerySettings(value: unknown): GallerySettings {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const d = DEFAULT_GALLERY_SETTINGS;
  return {
    enabled: raw.enabled === true,
    contributors: raw.contributors === "accounts" || raw.contributors === "team" ? raw.contributors : d.contributors,
    moderation: typeof raw.moderation === "boolean" ? raw.moderation : d.moderation,
    retentionDays: (GALLERY_RETENTION_DAYS as readonly unknown[]).includes(raw.retentionDays) ? (raw.retentionDays as GalleryRetention) : d.retentionDays,
  };
}

/* ---------- Dates ---------- */

/** Dernier jour où les photos sont visibles (fin du tournoi + N jours) ; suppression la nuit suivante. */
export function galleryUntil(endsOn: string, retentionDays: number): string {
  return addDays(endsOn, retentionDays);
}

/**
 * Bandeau de l'onglet Photos : jours avant la suppression (la nuit qui suit le dernier jour), et s'il faut
 * prévenir (2 jours ou moins). `days` = 2 la veille du dernier jour, 1 le dernier jour.
 */
export function galleryCountdown(until: string, today: string): { days: number; soon: boolean; expired: boolean } {
  const days = daysBetween(today, until) + 1;
  return { days: Math.max(0, days), soon: days <= GALLERY_WARNING_DAYS, expired: days <= 0 };
}

/* ---------- Photos ---------- */

export type GalleryPhotoStatus = "pending" | "published";

export type GalleryPhoto = {
  id: string;
  path: string;
  thumbPath: string;
  width: number;
  height: number;
  bytes: number;
  status: GalleryPhotoStatus;
  createdAt: string;
  /** Jour d'ajout (heure de Paris) */
  day: string;
  mine: boolean;
  byTeam: boolean;
  reportedByMe: boolean;
  /** Signalements (organisation seulement ; null sinon) */
  reports: number | null;
  /** Auteur (organisation seulement) */
  author: string | null;
};

export type GalleryFilter = { kind: "all" } | { kind: "mine" } | { kind: "pending" } | { kind: "reported" } | { kind: "day"; day: string };

/** Jours où des photos ont été ajoutées, dans l'ordre. */
export function galleryDays(photos: Pick<GalleryPhoto, "day">[]): string[] {
  return [...new Set(photos.map((p) => p.day))].sort();
}

export function filterPhotos<T extends Pick<GalleryPhoto, "day" | "mine" | "status" | "reports">>(photos: T[], filter: GalleryFilter): T[] {
  switch (filter.kind) {
    case "all":
      return photos;
    case "mine":
      return photos.filter((p) => p.mine);
    case "pending":
      return photos.filter((p) => p.status === "pending");
    case "reported":
      return photos.filter((p) => (p.reports ?? 0) > 0);
    case "day":
      return photos.filter((p) => p.day === filter.day);
  }
}

/** Photos que l'on peut encore ajouter maintenant (limite du tournoi et limite horaire). */
export function photosLeft(gallery: { total: number; maxPhotos: number; myLastHour: number; maxPerHour: number }): number {
  return Math.max(0, Math.min(gallery.maxPhotos - gallery.total, gallery.maxPerHour - gallery.myLastHour));
}

/** Chemins Storage d'une photo (photo et vignette). */
export function photoPaths(tournamentId: string, photoId: string): { path: string; thumbPath: string } {
  return { path: `${tournamentId}/${photoId}.jpg`, thumbPath: `${tournamentId}/${photoId}-t.jpg` };
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PHOTO_PATH = new RegExp(`^(${UUID})/(${UUID})(-t)?\\.jpg$`);
export function isPhotoPath(path: string, tournamentId?: string): boolean {
  const m = PHOTO_PATH.exec(path);
  return !!m && (!tournamentId || m[1] === tournamentId);
}

/* ---------- Préparation sur l'appareil ---------- */

/** Problème du fichier choisi (avant réduction) : clé de message, ou null. */
export function photoSourceError(file: { type: string; size: number }): string | null {
  if (file.type && !file.type.startsWith("image/")) return "gallery.errors.type";
  if (file.size > PHOTO_SOURCE_MAX_BYTES) return "gallery.errors.sourceTooBig";
  return null;
}

/** Problème du fichier prêt à envoyer : clé de message, ou null. */
export function photoFileError(file: { type: string; size: number }, width: number, height: number): string | null {
  if (file.type !== "image/jpeg") return "gallery.errors.type";
  if (file.size > PHOTO_MAX_BYTES) return "gallery.errors.tooBig";
  if (width > PHOTO_MAX_SIDE || height > PHOTO_MAX_SIDE || width < 1 || height < 1) return "gallery.errors.readFailed";
  return null;
}

/* ---------- Téléchargement (ZIP) ---------- */

/** Lots de photos pour « Tout télécharger » (un ZIP par lot). */
export function zipBatches<T>(photos: T[], size: number = GALLERY_ZIP_BATCH): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < photos.length; i += size) batches.push(photos.slice(i, i + size));
  return batches;
}

/** Nom d'un fichier ZIP : `<adresse>-photos[-<jour>][-<n>-sur-<total>].zip`. */
export function zipFileName(slug: string, options: { day?: string | null; part?: number; parts?: number } = {}): string {
  const day = options.day ? `-${options.day}` : "";
  const part = options.parts && options.parts > 1 ? `-${options.part ?? 1}-${options.parts}` : "";
  return `${slug}-photos${day}${part}.zip`;
}

/** Nom d'une photo dans le ZIP (ordre chronologique, unique) : `2026-11-21_14-05_ab12cd34.jpg`. */
export function photoFileName(photo: Pick<GalleryPhoto, "id" | "createdAt">, timeZone = "Europe/Paris"): string {
  const date = new Date(photo.createdAt);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}_${photo.id.slice(0, 8)}.jpg`;
}

/* ---------- E-mail « suppression dans 2 jours » ---------- */

/** E-mail aux contributeurs, 2 jours avant la suppression (dans la langue du destinataire). */
export function galleryReminderEmail(
  i18n: CoreI18n,
  data: { name: string; tournament: string; until: string; photos: number; url: string; sponsors?: readonly EmailSponsor[] },
): EmailContent {
  const t = i18n.t;
  const date = formatDateLong(i18n.locale, data.until);
  const subject = t("emails.gallery.subject", { tournament: data.tournament });
  const hello = data.name ? t("emails.gallery.hello", { name: data.name }) : t("emails.gallery.helloAnonymous");
  const intro = t("emails.gallery.intro", { tournament: data.tournament, date, count: data.photos });
  const download = t("emails.gallery.download");
  const open = t("emails.gallery.open");
  const signature = t("emails.gallery.signature");
  const sponsors = sponsorsEmailFooter(i18n, data.sponsors);
  return {
    subject,
    text: [hello, "", intro, "", download, "", `${open} : ${data.url}`, "", signature, ...(sponsors ? ["", sponsors.text] : [])].join("\n"),
    html: emailLayout([{ text: hello }, { text: intro }, { text: download }, { text: signature }], { href: data.url, label: open }, sponsors?.html),
  };
}
