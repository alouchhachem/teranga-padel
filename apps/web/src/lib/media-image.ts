import {
  LOGO_SIZE,
  POSTER_MAX_SIDE,
  SPONSOR_LOGO_MAX_BYTES,
  SPONSOR_LOGO_MAX_SIDE,
  fitWithin,
  isMediaType,
  mediaFileError,
  mediaSourceError,
  squareCrop,
  type MediaKind,
  type MediaType,
} from "@tournois/core";

/** Image prête à envoyer : logo carré 512 px (PNG), affiche réduite à 2000 px (JPEG). */
export type PreparedMedia = { blob: Blob; type: MediaType; width: number; height: number };

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Prépare le fichier choisi dans le navigateur (rien n'est envoyé ici) : logo recadré au carré (centre) et
 * réduit à 512 px, transparence gardée ; affiche réduite pour que son plus grand côté fasse 2000 px au plus.
 * Lève une erreur dont le message est une clé traduisible.
 */
export async function prepareMediaFile(file: File, kind: MediaKind): Promise<PreparedMedia> {
  const problem = mediaSourceError(file);
  if (problem) throw new Error(problem);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("tournamentMedia.errors.readFailed");
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("tournamentMedia.errors.readFailed");
  ctx.imageSmoothingQuality = "high";
  let blob: Blob | null;
  if (kind === "logo") {
    const crop = squareCrop(bitmap.width, bitmap.height);
    const side = Math.min(LOGO_SIZE, crop.side);
    canvas.width = side;
    canvas.height = side;
    ctx.drawImage(bitmap, crop.sx, crop.sy, crop.side, crop.side, 0, 0, side, side);
    // PNG : transparence gardée, lisible partout (y compris l'image d'aperçu générée, qui ne lit pas le WebP).
    blob = await toBlob(canvas, "image/png");
  } else {
    const size = fitWithin(bitmap.width, bitmap.height, POSTER_MAX_SIDE);
    canvas.width = size.width;
    canvas.height = size.height;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    blob = await toBlob(canvas, "image/jpeg", 0.86);
  }
  bitmap.close();
  if (!blob) throw new Error("tournamentMedia.errors.readFailed");
  const type = blob.type as MediaType;
  const error = mediaFileError(kind, { type, size: blob.size });
  if (error) throw new Error(error);
  return { blob, type, width: canvas.width, height: canvas.height };
}

/* ---------- Logos des sponsors ---------- */

const isSvg = (file: File) => file.type === "image/svg+xml" || /\.svg$/i.test(file.name);

/** Dimensions d'un SVG (width / height, sinon viewBox) ; 4:1 par défaut. */
async function svgSize(file: File): Promise<{ width: number; height: number }> {
  const doc = new DOMParser().parseFromString(await file.text(), "image/svg+xml");
  const svg = doc.documentElement;
  if (svg.nodeName.toLowerCase() !== "svg") throw new Error("tournamentMedia.errors.readFailed");
  const num = (v: string | null) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : 0);
  const box = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const width = num(svg.getAttribute("width")) || (box.length === 4 ? box[2] : 0);
  const height = num(svg.getAttribute("height")) || (box.length === 4 ? box[3] : 0);
  return width > 0 && height > 0 ? { width, height } : { width: 800, height: 200 };
}

/**
 * Logo d'un sponsor préparé dans le navigateur : proportions gardées (pas de recadrage), plus grand côté réduit à
 * 800 px, PNG (transparence gardée). Un SVG est dessiné par le navigateur (image isolée, sans script) puis converti
 * en PNG : le stockage, les visuels, l'app et les e-mails ne reçoivent jamais de SVG.
 */
export async function prepareSponsorLogo(file: File): Promise<PreparedMedia> {
  const problem = mediaSourceError(file);
  if (problem) throw new Error(problem);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("tournamentMedia.errors.readFailed");
  ctx.imageSmoothingQuality = "high";
  if (isSvg(file)) {
    const natural = await svgSize(file);
    const size = fitWithin(natural.width * 10, natural.height * 10, SPONSOR_LOGO_MAX_SIDE);
    const url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      canvas.width = size.width;
      canvas.height = size.height;
      ctx.drawImage(img, 0, 0, size.width, size.height);
    } catch {
      throw new Error("sponsors.errors.type");
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error("tournamentMedia.errors.readFailed");
    }
    const size = fitWithin(bitmap.width, bitmap.height, SPONSOR_LOGO_MAX_SIDE);
    canvas.width = size.width;
    canvas.height = size.height;
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
  }
  let blob = await toBlob(canvas, "image/png");
  // Photo très détaillée : le PNG peut dépasser 2 Mo ; WebP (transparence gardée) à la place.
  if (blob && blob.size > SPONSOR_LOGO_MAX_BYTES) blob = await toBlob(canvas, "image/webp", 0.9);
  if (!blob) throw new Error("tournamentMedia.errors.readFailed");
  const type = blob.type as MediaType;
  if (!isMediaType(type)) throw new Error("tournamentMedia.errors.type");
  if (blob.size > SPONSOR_LOGO_MAX_BYTES) throw new Error("sponsors.errors.logoTooBig");
  return { blob, type, width: canvas.width, height: canvas.height };
}
