import {
  PHOTO_MAX_SIDE,
  PHOTO_QUALITY_STEPS,
  PHOTO_TARGET_BYTES,
  THUMB_MAX_SIDE,
  THUMB_QUALITY,
  fitWithin,
  photoFileError,
  photoFileName,
  photoSourceError,
  zipFileName,
  type GalleryPhoto,
} from "@tournois/core";
import type { PreparedPhoto } from "@tournois/supabase";

/*
 * Galerie photos dans le navigateur : préparation des photos avant l'envoi (réduction, JPEG, vignette) et
 * « Tout télécharger » (fichiers ZIP générés dans le navigateur, par lots de 100 photos).
 */

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

function draw(bitmap: ImageBitmap, max: number): HTMLCanvasElement {
  const size = fitWithin(bitmap.width, bitmap.height, max);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("gallery.errors.readFailed");
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  return canvas;
}

/**
 * Prépare une photo choisie (rien n'est envoyé ici) : orientation appliquée, plus grand côté réduit à 2000 px,
 * JPEG ~80 % (qualité abaissée si la photo dépasse ~700 Ko), vignette 480 px. Le nouvel encodage ne garde
 * aucune métadonnée (EXIF, GPS). Lève une erreur dont le message est une clé traduisible.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const problem = photoSourceError(file);
  if (problem) throw new Error(problem);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("gallery.errors.readFailed");
  }
  try {
    const canvas = draw(bitmap, PHOTO_MAX_SIDE);
    let body: Blob | null = null;
    for (const quality of PHOTO_QUALITY_STEPS) {
      body = await toBlob(canvas, quality);
      if (!body || body.size <= PHOTO_TARGET_BYTES) break;
    }
    const thumb = await toBlob(draw(bitmap, THUMB_MAX_SIDE), THUMB_QUALITY);
    if (!body || !thumb) throw new Error("gallery.errors.readFailed");
    const error = photoFileError(body, canvas.width, canvas.height);
    if (error) throw new Error(error);
    return { body, thumb, width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

/** Déclenche le téléchargement d'un fichier généré. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Crée un ZIP de photos dans le navigateur (fflate, sans recompression : les JPEG sont déjà compressés) et le
 * télécharge. Les photos sont lues une à une (adresses signées), le ZIP d'un lot (100 photos, ~50 Mo au plus)
 * est libéré dès qu'il est téléchargé. `onProgress` : photos ajoutées.
 */
export async function downloadZip(
  photos: GalleryPhoto[],
  sign: (paths: string[]) => Promise<Record<string, string>>,
  name: string,
  onProgress: (done: number) => void,
  offset = 0,
): Promise<void> {
  const { Zip, ZipPassThrough } = await import("fflate");
  const urls = await sign(photos.map((p) => p.path));
  const chunks: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk);
  });
  const used = new Set<string>();
  let done = 0;
  for (const photo of photos) {
    const url = urls[photo.path];
    if (!url) continue;
    const response = await fetch(url);
    if (!response.ok) throw new Error("gallery.zipFailed");
    const data = new Uint8Array(await response.arrayBuffer());
    let file = photoFileName(photo);
    while (used.has(file)) file = file.replace(/\.jpg$/, "-1.jpg");
    used.add(file);
    const entry = new ZipPassThrough(file);
    entry.mtime = new Date(photo.createdAt);
    zip.add(entry);
    entry.push(data, true);
    done += 1;
    onProgress(offset + done);
  }
  zip.end();
  saveBlob(new Blob(chunks as BlobPart[], { type: "application/zip" }), name);
}

export { zipFileName };
