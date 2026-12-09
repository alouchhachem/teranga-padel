/**
 * Logo et affiche du tournoi (maquette Logo-Affiche) : règles partagées par le site et l'app.
 *
 * - Fichiers dans le bucket Supabase Storage public `tournament-media` : `<tournoi>/logo-<version>.<ext>` et
 *   `<tournoi>/poster-<version>.<ext>`. La version (aléatoire) change à chaque envoi : nouvelle adresse, donc
 *   jamais d'image périmée en cache.
 * - Références dans `tournaments.media` (jsonb) : `{ logo: chemin, poster: { path, width, height } }`.
 * - Le logo est recadré au carré et réduit à 512 px, l'affiche réduite à 2000 px au plus, sur l'appareil,
 *   avant l'envoi.
 */

export const MEDIA_BUCKET = "tournament-media";
export const MEDIA_KINDS = ["logo", "poster"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
/** Fichiers du dossier du tournoi : logo, affiche, logos des sponsors (`sponsors.ts`). */
export type MediaFileKind = MediaKind | "sponsor";

/** Taille maximale du fichier envoyé (après réduction) : logo 2 Mo, affiche 5 Mo (limite du bucket). */
export const MEDIA_MAX_BYTES: Record<MediaKind, number> = { logo: 2 * 1024 * 1024, poster: 5 * 1024 * 1024 };
/** Fichier choisi trop lourd pour être réduit sur l'appareil (mémoire) : 25 Mo. */
export const MEDIA_SOURCE_MAX_BYTES = 25 * 1024 * 1024;
export const MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];
/** Côté du logo envoyé (carré, px). */
export const LOGO_SIZE = 512;
/** Plus grand côté de l'affiche envoyée (px). */
export const POSTER_MAX_SIDE = 2000;

const EXTENSIONS: Record<MediaType, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH = new RegExp(`^(${UUID})/(logo|poster|sponsor)-[0-9a-z]{8,40}\\.(png|jpg|webp)$`);

export function isMediaType(type: string): type is MediaType {
  return (MEDIA_TYPES as readonly string[]).includes(type);
}

/** Version aléatoire du nom de fichier (12 caractères a-z0-9). */
export function mediaVersion(random: () => number = Math.random): string {
  let v = "";
  for (let i = 0; i < 12; i++) v += Math.floor(random() * 36).toString(36);
  return v;
}

/** Chemin d'un nouveau fichier dans le bucket. */
export function mediaPath(tournamentId: string, kind: MediaFileKind, type: MediaType, version: string = mediaVersion()): string {
  return `${tournamentId}/${kind}-${version}.${EXTENSIONS[type]}`;
}

/** Le chemin appartient au tournoi et désigne bien un logo / une affiche / un logo de sponsor. */
export function isMediaPath(path: string, tournamentId?: string, kind?: MediaFileKind): boolean {
  const m = PATH.exec(path);
  return !!m && (!tournamentId || m[1] === tournamentId) && (!kind || m[2] === kind);
}

export type PosterRef = { path: string; width: number; height: number };
export type TournamentMediaRefs = { logo: string | null; poster: PosterRef | null };
export const NO_MEDIA: TournamentMediaRefs = { logo: null, poster: null };

/** Références lues en base (`tournaments.media`) : une valeur invalide est ignorée. */
export function parseTournamentMedia(value: unknown): TournamentMediaRefs {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const logo = typeof raw.logo === "string" && isMediaPath(raw.logo, undefined, "logo") ? raw.logo : null;
  const p = raw.poster && typeof raw.poster === "object" ? (raw.poster as Record<string, unknown>) : null;
  const poster =
    p && typeof p.path === "string" && isMediaPath(p.path, undefined, "poster") && typeof p.width === "number" && typeof p.height === "number" && p.width > 0 && p.height > 0
      ? { path: p.path, width: p.width, height: p.height }
      : null;
  return { logo, poster };
}

export type PosterOrientation = "portrait" | "landscape";
export function posterOrientation(width: number, height: number): PosterOrientation {
  return width > height ? "landscape" : "portrait";
}

/** Logo et affiche prêts à afficher (adresses publiques). */
export type TournamentMedia = {
  logoUrl: string | null;
  poster: { url: string; width: number; height: number; orientation: PosterOrientation } | null;
};
export const EMPTY_MEDIA: TournamentMedia = { logoUrl: null, poster: null };

/** Adresse publique d'un fichier : `<projet>/storage/v1/object/public/tournament-media/<chemin>`. */
export function mediaPublicUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`;
}

/** Adresses publiques des références (`url` : chemin → adresse). */
export function resolveMedia(refs: TournamentMediaRefs, url: (path: string) => string): TournamentMedia {
  return {
    logoUrl: refs.logo ? url(refs.logo) : null,
    poster: refs.poster ? { url: url(refs.poster.path), width: refs.poster.width, height: refs.poster.height, orientation: posterOrientation(refs.poster.width, refs.poster.height) } : null,
  };
}

/* ---------- Préparation de l'image sur l'appareil ---------- */

/** Carré centré à découper dans une image (logo). */
export function squareCrop(width: number, height: number): { sx: number; sy: number; side: number } {
  const side = Math.min(width, height);
  return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side };
}

/** Dimensions réduites pour que le plus grand côté fasse au plus `max` (jamais agrandies). */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Problème du fichier choisi (avant réduction) : clé de message, ou null. */
export function mediaSourceError(file: { type: string; size: number }): string | null {
  if (file.type && !file.type.startsWith("image/")) return "tournamentMedia.errors.type";
  if (file.size > MEDIA_SOURCE_MAX_BYTES) return "tournamentMedia.errors.sourceTooBig";
  return null;
}

/** Problème du fichier prêt à envoyer (après réduction) : clé de message, ou null. */
export function mediaFileError(kind: MediaKind, file: { type: string; size: number }): string | null {
  if (!isMediaType(file.type)) return "tournamentMedia.errors.type";
  if (file.size > MEDIA_MAX_BYTES[kind]) return kind === "logo" ? "tournamentMedia.errors.logoTooBig" : "tournamentMedia.errors.posterTooBig";
  return null;
}
