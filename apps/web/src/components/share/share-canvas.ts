import { coverCrop, logoMark, withAlpha, type Scene, type SceneNode, type ShareFont } from "@tournois/core";

/*
 * Rendu Canvas 2D d'une scène de visuel (`shareScene`, @tournois/core) : l'image est dessinée dans le
 * navigateur, en 1080 px, sans serveur. La photo éventuelle reste dans la page (jamais envoyée).
 */

/** Familles CSS des polices du site (next/font) : Saira et Space Grotesk. */
export type ShareFontFamilies = { display: string; body: string };

const WEIGHT: Record<ShareFont, number> = { display: 900, body: 400, bodySemi: 600 };

function family(fonts: ShareFontFamilies, font: ShareFont): string {
  return font === "display" ? fonts.display : fonts.body;
}

function fontString(fonts: ShareFontFamilies, font: ShareFont, size: number): string {
  return `${WEIGHT[font]} ${size}px ${family(fonts, font)}`;
}

/**
 * Polices du site prêtes pour le canvas : familles lues dans les variables CSS de next/font, puis chargées
 * (`document.fonts.load`) dans les trois graisses utilisées, avant tout dessin.
 */
export async function loadShareFonts(): Promise<ShareFontFamilies> {
  const style = getComputedStyle(document.documentElement);
  const fonts = {
    display: style.getPropertyValue("--font-saira").trim() || "sans-serif",
    body: style.getPropertyValue("--font-space-grotesk").trim() || "sans-serif",
  };
  // Tous les caractères latins des 6 langues, pour charger aussi le sous-ensemble « latin-ext ».
  const sample = "AaŁłŚśŻżĆćĘęĄąŃńÓóÉéÀàÜüß0123456789";
  await Promise.all((["display", "body", "bodySemi"] as const).map((f) => document.fonts.load(fontString(fonts, f, 40), sample).catch(() => [])));
  await document.fonts.ready;
  return fonts;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** `ctx.letterSpacing` (Chrome, Safari récents) ; sinon les lettres sont posées une à une. */
function setSpacing(ctx: CanvasRenderingContext2D, spacing: number): boolean {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in c) {
    c.letterSpacing = `${spacing}px`;
    return true;
  }
  return spacing === 0;
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, baseline: number, spacing: number) {
  if (setSpacing(ctx, spacing)) {
    ctx.fillText(text, x, baseline);
    return;
  }
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, baseline);
    cx += ctx.measureText(ch).width + spacing;
  }
}

function measure(ctx: CanvasRenderingContext2D, text: string, spacing: number): number {
  setSpacing(ctx, spacing);
  const width = ctx.measureText(text).width;
  return "letterSpacing" in ctx ? width : width + spacing * [...text].length;
}

/** Ligne de base d'une ligne de texte centrée dans `lineHeight`, comme en CSS (demi-interlignage). */
function baselineOf(ctx: CanvasRenderingContext2D, top: number, lineHeight: number): number {
  const m = ctx.measureText("Hg");
  const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
  const descent = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
  return top + (lineHeight - (ascent + descent)) / 2 + ascent;
}

let logoPaths: { accent: Path2D[]; ink: Path2D[] } | null = null;

/** Images de la scène déjà chargées (logo du tournoi), par adresse. */
export type SceneImages = ReadonlyMap<string, HTMLImageElement>;

function drawNode(
  ctx: CanvasRenderingContext2D,
  node: SceneNode,
  scene: Scene,
  fonts: ShareFontFamilies,
  photo: CanvasImageSource | null,
  photoSize: { width: number; height: number } | null,
  images: SceneImages,
) {
  switch (node.type) {
    case "linear": {
      const gradient = ctx.createLinearGradient(0, node.y, 0, node.y + node.h);
      for (const stop of node.stops) gradient.addColorStop(stop.at, withAlpha(stop.color, stop.opacity));
      ctx.fillStyle = gradient;
      ctx.fillRect(node.x, node.y, node.w, node.h);
      return;
    }
    case "radial": {
      const gradient = ctx.createRadialGradient(node.cx, node.cy, 0, node.cx, node.cy, node.r);
      gradient.addColorStop(0, withAlpha(node.color, 1));
      gradient.addColorStop(1, withAlpha(node.color, 0));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, scene.width, scene.height);
      return;
    }
    case "rect": {
      if (node.fill) {
        ctx.fillStyle = node.fill;
        roundRect(ctx, node.x, node.y, node.w, node.h, node.r);
        ctx.fill();
      }
      if (node.stroke && node.strokeWidth) {
        // Bordure à l'intérieur du rectangle, comme en React Native.
        const half = node.strokeWidth / 2;
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        ctx.setLineDash(node.dashed ? [node.strokeWidth * 5, node.strokeWidth * 4] : []);
        roundRect(ctx, node.x + half, node.y + half, node.w - node.strokeWidth, node.h - node.strokeWidth, Math.max(0, node.r - half));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      return;
    }
    case "circle": {
      if (node.fill) {
        ctx.fillStyle = node.fill;
        ctx.beginPath();
        ctx.arc(node.cx, node.cy, node.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (node.stroke && node.strokeWidth) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        ctx.beginPath();
        ctx.arc(node.cx, node.cy, node.r - node.strokeWidth / 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      return;
    }
    case "text": {
      ctx.font = fontString(fonts, node.font, node.size);
      ctx.fillStyle = node.color;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      node.lines.forEach((line, i) => {
        const width = measure(ctx, line, node.letterSpacing);
        const x = node.align === "center" ? node.x + (node.w - width) / 2 : node.align === "right" ? node.x + node.w - width : node.x;
        drawText(ctx, line, x, baselineOf(ctx, node.y + i * node.lineHeight, node.lineHeight), node.letterSpacing);
      });
      return;
    }
    case "runs": {
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      const widths = node.runs.map((r) => {
        ctx.font = fontString(fonts, r.font, node.size);
        return measure(ctx, r.text, 0);
      });
      const total = widths.reduce((a, b) => a + b, 0);
      let x = node.align === "center" ? node.x + (node.w - total) / 2 : node.align === "right" ? node.x + node.w - total : node.x;
      ctx.font = fontString(fonts, node.runs[0]?.font ?? "body", node.size);
      const baseline = baselineOf(ctx, node.y, node.lineHeight);
      node.runs.forEach((r, i) => {
        ctx.font = fontString(fonts, r.font, node.size);
        ctx.fillStyle = r.color;
        drawText(ctx, r.text, x, baseline, 0);
        x += widths[i];
      });
      return;
    }
    case "logo": {
      logoPaths ??= { accent: logoMark.accent.map((d) => new Path2D(d)), ink: logoMark.ink.map((d) => new Path2D(d)) };
      const [vx, vy, vw] = logoMark.viewBox.split(" ").map(Number);
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.scale(node.size / vw, node.size / vw);
      ctx.translate(-vx, -vy);
      ctx.fillStyle = node.accent;
      for (const p of logoPaths.accent) ctx.fill(p);
      ctx.fillStyle = node.ink;
      for (const p of logoPaths.ink) ctx.fill(p);
      ctx.restore();
      return;
    }
    case "photo": {
      if (!photo || !photoSize) return;
      const crop = coverCrop(photoSize.width, photoSize.height, node.w, node.h);
      ctx.drawImage(photo, crop.sx, crop.sy, crop.sw, crop.sh, node.x, node.y, node.w, node.h);
      return;
    }
    case "image": {
      // Contenue dans le rectangle, centrée, sans recadrage (logo du tournoi, logos des sponsors).
      const image = images.get(node.src);
      if (!image?.naturalWidth) return;
      const scale = Math.min(node.w / image.naturalWidth, node.h / image.naturalHeight);
      const w = image.naturalWidth * scale;
      const h = image.naturalHeight * scale;
      ctx.drawImage(image, node.x + (node.w - w) / 2, node.y + (node.h - h) / 2, w, h);
      return;
    }
  }
}

/**
 * Charge les images d'une scène (logo du tournoi, image publique du bucket) en mode CORS : le canvas reste
 * exportable en PNG. Une image illisible est ignorée (le rond reste vide).
 */
export async function loadSceneImages(scene: Scene, cache: Map<string, HTMLImageElement> = new Map()): Promise<Map<string, HTMLImageElement>> {
  const sources = scene.nodes.flatMap((n) => (n.type === "image" && !cache.has(n.src) ? [n.src] : []));
  await Promise.all(
    sources.map(
      (src) =>
        new Promise<void>((resolve) => {
          const image = new Image();
          image.crossOrigin = "anonymous";
          image.onload = () => {
            cache.set(src, image);
            resolve();
          };
          image.onerror = () => resolve();
          image.src = src;
        }),
    ),
  );
  return cache;
}

/** Dessine une scène dans un canvas (redimensionné à la taille de l'image). */
export function drawScene(
  canvas: HTMLCanvasElement,
  scene: Scene,
  fonts: ShareFontFamilies,
  photo: { source: CanvasImageSource; width: number; height: number } | null = null,
  images: SceneImages = new Map(),
): void {
  if (canvas.width !== scene.width) canvas.width = scene.width;
  if (canvas.height !== scene.height) canvas.height = scene.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, scene.width, scene.height);
  ctx.fillStyle = scene.background;
  ctx.fillRect(0, 0, scene.width, scene.height);
  for (const node of scene.nodes) drawNode(ctx, node, scene, fonts, photo?.source ?? null, photo, images);
}

/**
 * Photo choisie, réduite à la taille utile (couvrir une story 1080×1920) dans un canvas : l'original
 * (souvent 12 Mpx) n'est pas gardé en mémoire. Orientation EXIF appliquée par le navigateur.
 */
export async function loadPhoto(file: File, target: (w: number, h: number) => { width: number; height: number }): Promise<{ source: HTMLCanvasElement; width: number; height: number }> {
  let image: ImageBitmap | HTMLImageElement;
  let url: string | null = null;
  try {
    image = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    image = img;
  }
  try {
    const iw = "naturalWidth" in image ? image.naturalWidth : image.width;
    const ih = "naturalHeight" in image ? image.naturalHeight : image.height;
    if (!iw || !ih) throw new Error("empty image");
    const size = target(iw, ih);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, size.width, size.height);
    return { source: canvas, width: size.width, height: size.height };
  } finally {
    if ("close" in image) image.close();
    if (url) URL.revokeObjectURL(url);
  }
}
