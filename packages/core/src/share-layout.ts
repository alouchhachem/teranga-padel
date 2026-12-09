/**
 * Mise en page des visuels à partager (lot 10) : une « scène » de formes et de textes positionnés en pixels
 * de l'image finale (1080 de large). Le site la dessine en Canvas 2D, l'app en vues React Native capturées :
 * même mise en page partout, calculée ici une fois.
 *
 * Les textes sont mesurés avec la largeur réelle des caractères des polices (`share-fonts.ts`) : un nom trop
 * long passe d'abord à une taille un peu plus petite, puis à la ligne (entre deux mots), puis est réduit
 * jusqu'à une taille minimale et, en dernier recours seulement, coupé avec « … ». Jamais de débordement.
 */
import { BRAND_NAME, withAlpha } from "./brand";
import type { PalmaresContent, PhotoContent, ResultContent, ShareColors, ShareContent, ShareFormat, ShareKind, ShareSponsor, ShareSponsors } from "./share";
import { SHARE_SIZES } from "./share";
import { glyphWidth, type ShareFont } from "./share-fonts";
import { sponsorTileWidth, wrapTiles } from "./sponsors";

export type { ShareFont } from "./share-fonts";

export type TextAlign = "left" | "center" | "right";
export type TextRun = { text: string; font: ShareFont; color: string };
/** Arrêt d'un dégradé : couleur `#RRGGBB` et opacité. */
export type GradientStop = { at: number; color: string; opacity: number };

export type SceneNode =
  /** Dégradé vertical */
  | { type: "linear"; x: number; y: number; w: number; h: number; stops: GradientStop[] }
  /** Halo : `color` au centre, transparent au bord */
  | { type: "radial"; cx: number; cy: number; r: number; color: string }
  | { type: "rect"; x: number; y: number; w: number; h: number; r: number; fill?: string; stroke?: string; strokeWidth?: number; dashed?: boolean }
  | { type: "circle"; cx: number; cy: number; r: number; fill?: string; stroke?: string; strokeWidth?: number }
  /** Lignes de texte : `y` = haut de la première ligne ; chaque ligne est centrée verticalement dans `lineHeight`. */
  | { type: "text"; x: number; y: number; w: number; lines: string[]; font: ShareFont; size: number; lineHeight: number; color: string; align: TextAlign; letterSpacing: number }
  /** Une ligne en plusieurs styles (« Tourna » + « ONE », « contre » + nom en gras). */
  | { type: "runs"; x: number; y: number; w: number; runs: TextRun[]; size: number; lineHeight: number; align: TextAlign }
  /** Logo Teranga Padel (`logoMark`), carré de côté `size` */
  | { type: "logo"; x: number; y: number; size: number; accent: string; ink: string }
  /** Photo de l'utilisateur, recadrée pour couvrir le rectangle */
  | { type: "photo"; x: number; y: number; w: number; h: number }
  /** Image (logo du tournoi, logo d'un sponsor), contenue dans le rectangle sans être recadrée, centrée */
  | { type: "image"; x: number; y: number; w: number; h: number; src: string };

export type Scene = { width: number; height: number; background: string; nodes: SceneNode[] };

/* ---------- Mesure et ajustement du texte ---------- */

/** Largeur d'un texte (px) dans une police, une taille et un espacement des lettres donnés. */
export function textWidth(text: string, font: ShareFont, size: number, letterSpacing = 0): number {
  let units = 0;
  let count = 0;
  for (const ch of text) {
    units += glyphWidth(font, ch.codePointAt(0) ?? 32);
    count++;
  }
  return (units * size) / 1000 + letterSpacing * count;
}

/** Coupe un texte en lignes d'au plus `maxWidth` (entre les mots ; un mot trop long est coupé entre deux lettres). */
export function wrapText(text: string, font: ShareFont, size: number, maxWidth: number, letterSpacing = 0): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  const fits = (s: string) => textWidth(s, font, size, letterSpacing) <= maxWidth;
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (fits(candidate)) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    if (fits(word)) {
      line = word;
      continue;
    }
    let chunk = "";
    for (const ch of word) {
      if (chunk && !fits(chunk + ch)) {
        lines.push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    line = chunk;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** Raccourcit une ligne avec « … » pour qu'elle tienne dans `maxWidth`. */
export function ellipsize(text: string, font: ShareFont, size: number, maxWidth: number, letterSpacing = 0): string {
  if (textWidth(text, font, size, letterSpacing) <= maxWidth) return text;
  const chars = [...text];
  while (chars.length && textWidth(`${chars.join("").trimEnd()}…`, font, size, letterSpacing) > maxWidth) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

export type FitOptions = {
  font: ShareFont;
  size: number;
  minSize: number;
  maxWidth: number;
  maxLines?: number;
  letterSpacing?: number;
};

/**
 * Taille et lignes d'un texte dans une largeur : une seule ligne si une réduction d'au plus 20 % suffit,
 * sinon la plus grande taille où le texte tient en `maxLines` lignes, sinon la taille minimale coupée avec « … ».
 * L'espacement des lettres suit la taille.
 */
export function fitText(text: string, options: FitOptions): { size: number; lines: string[]; letterSpacing: number } {
  const { font, size, minSize, maxWidth } = options;
  const maxLines = Math.max(1, options.maxLines ?? 1);
  const spacing = (s: number) => ((options.letterSpacing ?? 0) * s) / size;
  const step = Math.max(1, Math.round(size / 32));
  const single = Math.max(minSize, Math.round(size * 0.8));
  for (let s = size; s >= single; s -= step) {
    if (textWidth(text, font, s, spacing(s)) <= maxWidth) return { size: s, lines: [text.trim()], letterSpacing: spacing(s) };
  }
  if (maxLines > 1) {
    for (let s = size; s >= minSize; s -= step) {
      const lines = wrapText(text, font, s, maxWidth, spacing(s));
      if (lines.length <= maxLines) return { size: s, lines, letterSpacing: spacing(s) };
    }
  }
  const ls = spacing(minSize);
  const lines = wrapText(text, font, minSize, maxWidth, ls);
  if (lines.length <= maxLines) return { size: minSize, lines, letterSpacing: ls };
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = ellipsize(`${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`, font, minSize, maxWidth, ls);
  return { size: minSize, lines: kept, letterSpacing: ls };
}

type Box = { node: SceneNode; h: number; w: number };

/** Bloc de texte ajusté, et sa hauteur. */
function textBox(
  text: string,
  x: number,
  y: number,
  options: FitOptions & { color: string; align?: TextAlign; lineHeight?: number },
): Box {
  const fit = fitText(text, options);
  const lineHeight = Math.round(fit.size * (options.lineHeight ?? 1.25));
  const w = Math.max(...fit.lines.map((l) => textWidth(l, options.font, fit.size, fit.letterSpacing)));
  return {
    node: { type: "text", x, y, w: options.maxWidth, lines: fit.lines, font: options.font, size: fit.size, lineHeight, color: options.color, align: options.align ?? "left", letterSpacing: fit.letterSpacing },
    h: lineHeight * fit.lines.length,
    w,
  };
}

/** Une ligne en plusieurs styles, réduite si besoin (le dernier morceau est raccourci en dernier recours). */
function runsBox(runs: TextRun[], x: number, y: number, options: { size: number; minSize: number; maxWidth: number; align: TextAlign; lineHeight?: number }): Box {
  const width = (list: TextRun[], s: number) => list.reduce((sum, r) => sum + textWidth(r.text, r.font, s), 0);
  let size = options.size;
  while (size > options.minSize && width(runs, size) > options.maxWidth) size--;
  let list = runs;
  if (width(list, size) > options.maxWidth) {
    const longest = runs.reduce((best, r, i) => (textWidth(r.text, r.font, size) > textWidth(runs[best].text, runs[best].font, size) ? i : best), 0);
    const others = width(runs, size) - textWidth(runs[longest].text, runs[longest].font, size);
    list = runs.map((r, i) => (i === longest ? { ...r, text: ellipsize(r.text, r.font, size, Math.max(0, options.maxWidth - others)) } : r));
  }
  const lineHeight = Math.round(size * (options.lineHeight ?? 1.25));
  return { node: { type: "runs", x, y, w: options.maxWidth, runs: list, size, lineHeight, align: options.align }, h: lineHeight, w: Math.min(options.maxWidth, width(list, size)) };
}

/** Pastille pleine (« VICTOIRE ») : rectangle arrondi + texte centré. */
function pill(text: string, x: number, y: number, o: { font: ShareFont; size: number; minSize: number; maxWidth: number; padX: number; padY: number; fill: string; color: string; letterSpacing?: number; align?: TextAlign }): { nodes: SceneNode[]; w: number; h: number } {
  const fit = fitText(text, { font: o.font, size: o.size, minSize: o.minSize, maxWidth: o.maxWidth - o.padX * 2, letterSpacing: o.letterSpacing });
  const lineHeight = Math.round(fit.size * 1.25);
  const tw = textWidth(fit.lines[0], o.font, fit.size, fit.letterSpacing);
  const w = Math.round(tw + o.padX * 2);
  const h = lineHeight + o.padY * 2;
  const left = o.align === "center" ? x - w / 2 : x;
  return {
    nodes: [
      { type: "rect", x: left, y, w, h, r: h / 2, fill: o.fill },
      { type: "text", x: left + o.padX, y: y + o.padY, w: tw + fit.letterSpacing, lines: fit.lines, font: o.font, size: fit.size, lineHeight, color: o.color, align: "left", letterSpacing: fit.letterSpacing },
    ],
    w,
    h,
  };
}

/** Logo + « Teranga Padel » : renvoie les nœuds et la largeur. */
function brand(x: number, y: number, logo: number, size: number, colors: ShareColors, gap: number): { nodes: SceneNode[]; w: number } {
  const runs: TextRun[] = [
    { text: BRAND_NAME.start, font: "display", color: colors.text },
    { text: BRAND_NAME.end, font: "display", color: colors.accent },
  ];
  const tw = runs.reduce((s, r) => s + textWidth(r.text, r.font, size), 0);
  const lineHeight = logo;
  return {
    nodes: [
      { type: "logo", x, y, size: logo, accent: colors.accent, ink: colors.text },
      { type: "runs", x: x + logo + gap, y, w: tw, runs, size, lineHeight, align: "left" },
    ],
    w: logo + gap + tw,
  };
}

function background(width: number, height: number, colors: ShareColors, glowY: number, glowR: number): SceneNode[] {
  return [
    {
      type: "linear",
      x: 0,
      y: 0,
      w: width,
      h: height,
      stops: [
        { at: 0, color: colors.background, opacity: 1 },
        { at: 1, color: colors.backgroundDeep, opacity: 1 },
      ],
    },
    { type: "radial", cx: width / 2, cy: glowY, r: glowR, color: colors.glow },
  ];
}

/* ---------- Sponsors ---------- */

/** Couleurs d'une vignette de sponsor : fond clair (les logos sont faits pour un fond blanc), filet sur fond clair. */
const TILE_FILL = "#FFFFFF";
const TILE_INK = "#0B2423";

/** Largeur d'une vignette de hauteur `h` : logo entier (proportions gardées), ou nom du sponsor. */
function tileWidth(s: ShareSponsor, h: number, maxW: number): number {
  const pad = Math.round(h * 0.16);
  if (s.logoUrl) return Math.min(maxW, sponsorTileWidth(s.ratio, h, pad, { min: Math.round(h * 1.4), max: Math.round(h * 4.2) }));
  const size = Math.round(h * 0.36);
  return Math.min(maxW, Math.max(Math.round(h * 1.4), Math.round(textWidth(s.name, "display", size) + h * 0.5)));
}

/** Vignette d'un sponsor : rectangle clair arrondi, logo contenu (sans recadrage) ou nom. */
function sponsorTile(s: ShareSponsor, x: number, y: number, w: number, h: number, colors: ShareColors): SceneNode[] {
  const pad = Math.round(h * 0.16);
  const nodes: SceneNode[] = [
    { type: "rect", x, y, w, h, r: Math.round(h * 0.24), fill: TILE_FILL, ...(colors.dark ? {} : { stroke: colors.divider, strokeWidth: 2 }) },
  ];
  if (s.logoUrl) nodes.push({ type: "image", x: x + pad, y: y + pad, w: w - pad * 2, h: h - pad * 2, src: s.logoUrl });
  else {
    const fit = fitText(s.name, { font: "display", size: Math.round(h * 0.36), minSize: Math.max(10, Math.round(h * 0.24)), maxWidth: w - h * 0.4 });
    const lineHeight = Math.round(fit.size * 1.2);
    nodes.push({ type: "text", x: x + h * 0.2, y: y + (h - lineHeight) / 2, w: w - h * 0.4, lines: fit.lines, font: "display", size: fit.size, lineHeight, color: TILE_INK, align: "center", letterSpacing: 0 });
  }
  return nodes;
}

type TileRows = { h: number; gap: number; rows: { index: number[]; width: number }[]; widths: number[] };

/**
 * Vignettes réparties en lignes (retour à la ligne) dans `maxWidth` : la plus grande hauteur, de `size` à `minSize`,
 * pour laquelle tout tient en `maxRows` lignes (à la taille minimale, autant de lignes qu'il faut).
 */
function tileRows(list: readonly ShareSponsor[], maxWidth: number, o: { size: number; minSize: number; maxRows: number }): TileRows {
  let best: TileRows | null = null;
  for (let h = o.size; h >= o.minSize; h -= 2) {
    const gap = Math.round(h * 0.25);
    const widths = list.map((s) => tileWidth(s, h, maxWidth));
    const index = wrapTiles(widths, maxWidth, gap);
    best = { h, gap, widths, rows: index.map((r) => ({ index: r, width: r.reduce((sum, i) => sum + widths[i], 0) + gap * (r.length - 1) })) };
    if (index.length <= o.maxRows) break;
  }
  return best!;
}

/** Hauteur et nœuds des lignes de vignettes (alignées à gauche ou centrées). */
function placeTiles(list: readonly ShareSponsor[], layout: TileRows, x: number, y: number, maxWidth: number, align: "left" | "center", colors: ShareColors): SceneNode[] {
  const nodes: SceneNode[] = [];
  layout.rows.forEach((row, r) => {
    let cx = align === "center" ? x + (maxWidth - row.width) / 2 : x;
    const ry = y + r * (layout.h + layout.gap);
    for (const i of row.index) {
      nodes.push(...sponsorTile(list[i], cx, ry, layout.widths[i], layout.h, colors));
      cx += layout.widths[i] + layout.gap;
    }
  });
  return nodes;
}

const tilesHeight = (layout: TileRows) => layout.rows.length * layout.h + Math.max(0, layout.rows.length - 1) * layout.gap;

/**
 * Encart « AVEC LE SOUTIEN DE » : filet (facultatif), titre, vignettes. `place(y)` : nœuds à partir du haut `y`.
 * `fit(maxHeight)` réduit les vignettes jusqu'à tenir dans la hauteur donnée (de 1 à 12 sponsors).
 */
function supportBlock(
  sponsors: ShareSponsors | null,
  x: number,
  width: number,
  colors: ShareColors,
  o: { title: number; toTiles: number; tile: number; minTile: number; maxRows: number; padTop: number; padBottom: number; divider: boolean; align: "left" | "center"; titleColor?: string },
): { h: number; place: (y: number) => SceneNode[] } | null {
  if (!sponsors || !sponsors.others.length) return null;
  const list = sponsors.others;
  const layout = tileRows(list, width, { size: o.tile, minSize: o.minTile, maxRows: o.maxRows });
  const titleH = Math.round(o.title * 1.3);
  const h = (o.divider ? 2 : 0) + o.padTop + titleH + o.toTiles + tilesHeight(layout) + o.padBottom;
  return {
    h,
    place: (y) => {
      const nodes: SceneNode[] = [];
      if (o.divider) nodes.push({ type: "rect", x, y, w: width, h: 2, r: 0, fill: colors.divider });
      const ty = y + (o.divider ? 2 : 0) + o.padTop;
      const title = textBox(sponsors.supportTitle, x, ty, { font: "bodySemi", size: o.title, minSize: Math.round(o.title * 0.7), maxWidth: width, color: o.titleColor ?? colors.textMuted, align: o.align, letterSpacing: 4, lineHeight: 1.3 });
      nodes.push(title.node);
      nodes.push(...placeTiles(list, layout, x, ty + titleH + o.toTiles, width, o.align, colors));
      return nodes;
    },
  };
}

/** « Présenté par » + vignette du sponsor principal, sur une ligne. */
function presentedBy(
  sponsors: ShareSponsors | null,
  colors: ShareColors,
  o: { label: number; tile: number; gap: number; maxWidth: number; color?: string },
): { h: number; w: number; place: (x: number, y: number) => SceneNode[] } | null {
  if (!sponsors?.main) return null;
  const main = sponsors.main;
  const labelFit = fitText(sponsors.presentedBy, { font: "body", size: o.label, minSize: Math.round(o.label * 0.75), maxWidth: o.maxWidth * 0.4 });
  const labelW = textWidth(labelFit.lines[0], "body", labelFit.size);
  const tileW = tileWidth(main, o.tile, o.maxWidth - labelW - o.gap);
  const lineHeight = Math.round(labelFit.size * 1.3);
  return {
    h: o.tile,
    w: labelW + o.gap + tileW,
    place: (x, y) => [
      { type: "text", x, y: y + (o.tile - lineHeight) / 2, w: labelW + 2, lines: labelFit.lines, font: "body", size: labelFit.size, lineHeight, color: o.color ?? colors.textMuted, align: "left", letterSpacing: 0 },
      ...sponsorTile(main, x + labelW + o.gap, y, tileW, o.tile, colors),
    ],
  };
}

/* ---------- Résultat ---------- */

const RESULT_METRICS = {
  story: {
    pad: 90, top: 110, bottom: 90, circle: 104, initials: 34, name: 46, nameMin: 32, when: 30,
    toBadge: 150, badge: 32, badgePadX: 26, badgePadY: 12, toStage: 18, stage: 36, toCard: 70,
    cardPadY: 60, cardPadX: 56, cardRadius: 48, team: 64, teamMin: 38, tag: 28, cell: [96, 112, 72, 18], rowGap: 36, detail: 28,
    toJourney: 70, journeyTitle: 28, rowPad: 22, label: 40, rowDetail: 30, dot: 13,
    logo: 72, brandSize: 44, link: 28,
    presented: { gapTop: 34, label: 28, tile: 64, gap: 18, toBadge: 90 },
    support: { title: 24, toTiles: 20, tile: 56, minTile: 40, maxRows: 3, padTop: 30, padBottom: 34 },
  },
  square: {
    pad: 70, top: 70, bottom: 70, circle: 88, initials: 30, name: 40, nameMin: 28, when: 26,
    toBadge: 44, badge: 28, badgePadX: 22, badgePadY: 10, toStage: 12, stage: 30, toCard: 32,
    cardPadY: 40, cardPadX: 48, cardRadius: 40, team: 56, teamMin: 34, tag: 24, cell: [84, 100, 64, 14], rowGap: 26, detail: 26,
    toJourney: 34, journeyTitle: 24, rowPad: 16, label: 34, rowDetail: 26, dot: 11,
    logo: 60, brandSize: 38, link: 24,
    presented: { gapTop: 16, label: 22, tile: 46, gap: 14, toBadge: 26 },
    support: { title: 18, toTiles: 12, tile: 42, minTile: 30, maxRows: 2, padTop: 16, padBottom: 18 },
  },
} as const;

function layoutResult(content: ResultContent, format: ShareFormat, colors: ShareColors): Scene {
  const { width: W, height: H } = SHARE_SIZES[format];
  const m = RESULT_METRICS[format];
  const nodes: SceneNode[] = background(W, H, colors, H * 0.3, format === "story" ? 760 : 560);
  const inner = W - m.pad * 2;

  // En-tête : logo du tournoi (ou pastille des initiales), nom du tournoi, date et terrain.
  const colX = m.pad + m.circle + 22;
  const colW = W - m.pad - colX;
  const name = textBox(content.tournamentName, colX, 0, { font: "display", size: m.name, minSize: m.nameMin, maxWidth: colW, maxLines: 2, color: colors.text, lineHeight: 1.08 });
  const when = content.when ? textBox(content.when, colX, 0, { font: "body", size: m.when, minSize: Math.round(m.when * 0.75), maxWidth: colW, color: colors.textMuted, lineHeight: 1.3 }) : null;
  const colH = name.h + (when?.h ?? 0);
  const headerH = Math.max(m.circle, colH);
  const circleY = m.top + (headerH - m.circle) / 2;
  if (content.logoUrl) {
    // Logo du tournoi : rond blanc cerclé de la couleur du thème, image au centre (maquette Logo-Affiche).
    const ring = Math.round(m.circle * 0.035);
    nodes.push({ type: "circle", cx: m.pad + m.circle / 2, cy: circleY + m.circle / 2, r: m.circle / 2 - ring / 2, fill: "#FFFFFF", stroke: colors.accent, strokeWidth: ring });
    const size = Math.floor(m.circle * 0.68);
    nodes.push({ type: "image", x: m.pad + (m.circle - size) / 2, y: circleY + (m.circle - size) / 2, w: size, h: size, src: content.logoUrl });
  } else {
    nodes.push({ type: "circle", cx: m.pad + m.circle / 2, cy: circleY + m.circle / 2, r: m.circle / 2, fill: colors.accent });
    const initials = textBox(content.initials, m.pad + 8, 0, { font: "display", size: m.initials, minSize: 18, maxWidth: m.circle - 16, color: colors.onAccent, align: "center", lineHeight: 1.2 });
    nodes.push({ ...(initials.node as Extract<SceneNode, { type: "text" }>), y: circleY + (m.circle - initials.h) / 2 });
  }
  const colY = m.top + (headerH - colH) / 2;
  nodes.push({ ...(name.node as Extract<SceneNode, { type: "text" }>), y: colY });
  if (when) nodes.push({ ...(when.node as Extract<SceneNode, { type: "text" }>), y: colY + name.h });
  let y = m.top + headerH + m.toBadge;
  // « Présenté par » + sponsor principal sous l'en-tête (maquette Visuel-Sponsors-Story).
  const presented = presentedBy(content.sponsors, colors, { label: m.presented.label, tile: m.presented.tile, gap: m.presented.gap, maxWidth: inner });
  if (presented) {
    const py = m.top + headerH + m.presented.gapTop;
    nodes.push(...presented.place(m.pad, py));
    y = py + presented.h + m.presented.toBadge;
  }

  // Badge VICTOIRE, tableau · phase.
  const badge = pill(content.badge, m.pad, y, { font: "display", size: m.badge, minSize: 20, maxWidth: inner, padX: m.badgePadX, padY: m.badgePadY, fill: colors.accent, color: colors.onAccent, letterSpacing: 3 });
  nodes.push(...badge.nodes);
  y += badge.h + m.toStage;
  const stage = textBox(content.stage, m.pad, y, { font: "body", size: m.stage, minSize: Math.round(m.stage * 0.72), maxWidth: inner, maxLines: 2, color: colors.textMuted, lineHeight: 1.3 });
  nodes.push(stage.node);
  y += stage.h + m.toCard;

  // Bloc score.
  const cardX = m.pad;
  const cardY = y;
  const ix = cardX + m.cardPadX;
  const iw = inner - m.cardPadX * 2;
  const cellCount = Math.max(content.top.cells.length, content.bottom.cells.length);
  const [baseCellW, cellH, baseCellFont, baseGap] = m.cell;
  const shrink = cellCount >= 5 ? 0.78 : cellCount === 4 ? 0.88 : 1;
  const cellW = Math.round(baseCellW * shrink);
  const cellGap = Math.round(baseGap * shrink);
  const cellFont = Math.round(baseCellFont * shrink);
  const cellsW = cellCount ? cellCount * cellW + (cellCount - 1) * cellGap : 0;
  const cardNodes: SceneNode[] = [];
  let cy = cardY + m.cardPadY;
  const row = (line: ResultContent["top"], top: boolean) => {
    const nameW = iw - cellsW - (cellCount ? 28 : 0);
    const team = textBox(line.name, ix, 0, { font: "display", size: m.team, minSize: m.teamMin, maxWidth: nameW, maxLines: 2, color: line.winner ? colors.accent : colors.text, lineHeight: 1.05 });
    const tag = line.tag ? textBox(line.tag, ix, 0, { font: "body", size: m.tag, minSize: Math.round(m.tag * 0.8), maxWidth: nameW, color: colors.textMuted, lineHeight: 1.3 }) : null;
    const blockH = team.h + (tag?.h ?? 0);
    const rowH = Math.max(cellCount ? cellH : 0, blockH);
    const by = cy + (rowH - blockH) / 2;
    cardNodes.push({ ...(team.node as Extract<SceneNode, { type: "text" }>), y: by });
    if (tag) cardNodes.push({ ...(tag.node as Extract<SceneNode, { type: "text" }>), y: by + team.h });
    const cellsY = cy + (rowH - cellH) / 2;
    line.cells.forEach((value, i) => {
      const x = ix + iw - cellsW + i * (cellW + cellGap);
      const winnerCell = top && line.winner;
      cardNodes.push({ type: "rect", x, y: cellsY, w: cellW, h: cellH, r: Math.round(cellH * 0.2), fill: winnerCell ? colors.accent : colors.cellMuted });
      const fit = fitText(value, { font: "display", size: cellFont, minSize: Math.round(cellFont * 0.5), maxWidth: cellW - 10 });
      cardNodes.push({ type: "text", x, y: cellsY + (cellH - Math.round(fit.size * 1.2)) / 2, w: cellW, lines: fit.lines, font: "display", size: fit.size, lineHeight: Math.round(fit.size * 1.2), color: winnerCell ? colors.onAccent : colors.text, align: "center", letterSpacing: 0 });
    });
    cy += rowH;
  };
  row(content.top, true);
  cy += m.rowGap;
  cardNodes.push({ type: "rect", x: ix, y: cy, w: iw, h: 2, r: 0, fill: colors.divider });
  cy += 2 + m.rowGap;
  row(content.bottom, false);
  if (content.detail) {
    cy += m.rowGap;
    const detail = textBox(content.detail, ix, cy, { font: "body", size: m.detail, minSize: Math.round(m.detail * 0.8), maxWidth: iw, maxLines: 2, color: colors.textMuted, lineHeight: 1.3 });
    cardNodes.push(detail.node);
    cy += detail.h;
  }
  cy += m.cardPadY;
  nodes.push({ type: "rect", x: cardX, y: cardY, w: inner, h: cy - cardY, r: m.cardRadius, fill: colors.card }, ...cardNodes);
  y = cy;

  // Pied : logo et lien du tournoi.
  const footerY = H - m.bottom - m.logo;
  const b = brand(m.pad, footerY, m.logo, m.brandSize, colors, 16);
  nodes.push(...b.nodes);
  const linkW = inner - b.w - 30;
  const link = textBox(content.link, W - m.pad - linkW, 0, { font: "body", size: m.link, minSize: Math.round(m.link * 0.7), maxWidth: linkW, color: colors.textMuted, align: "right", lineHeight: 1.3 });
  nodes.push({ ...(link.node as Extract<SceneNode, { type: "text" }>), y: footerY + (m.logo - link.h) / 2 });

  // « AVEC LE SOUTIEN DE » au-dessus du pied, réduit pour tenir sous le bloc score.
  let support = supportBlock(content.sponsors, m.pad, inner, colors, { ...m.support, divider: true, align: "left" });
  for (let tile = m.support.tile - 2; support && footerY - support.h < y + 24 && tile >= Math.round(m.support.minTile * 0.75); tile -= 2) {
    support = supportBlock(content.sponsors, m.pad, inner, colors, { ...m.support, tile, minTile: Math.min(tile, m.support.minTile), maxRows: m.support.maxRows + 1, divider: true, align: "left" });
  }
  const supportY = support ? footerY - support.h : footerY;
  if (support) nodes.push(...support.place(supportY));

  // Parcours : autant d'étapes que la place le permet (les plus récentes, prochain match compris).
  const limit = supportY - 40;
  const titleH = Math.round(m.journeyTitle * 1.3) + 14;
  const rows = content.journey.map((step) => journeyRow(step, m, colors, W));
  let count = rows.length;
  const total = (n: number) => m.toJourney + titleH + rows.slice(rows.length - n).reduce((s, r) => s + r.h, 0);
  while (count > 0 && y + total(count) > limit) count--;
  if (count > 0) {
    y += m.toJourney;
    nodes.push({ type: "text", x: m.pad, y, w: inner, lines: [content.journeyTitle], font: "bodySemi", size: m.journeyTitle, lineHeight: Math.round(m.journeyTitle * 1.3), color: colors.accent, align: "left", letterSpacing: 4 });
    y += titleH;
    for (const r of rows.slice(rows.length - count)) {
      nodes.push(...r.nodes(y));
      y += r.h;
    }
  }
  return { width: W, height: H, background: colors.background, nodes };
}

function journeyRow(step: ResultContent["journey"][number], m: (typeof RESULT_METRICS)[ShareFormat], colors: ShareColors, W: number) {
  const left = m.pad + m.dot * 2 + 4 + 24;
  const right = W - m.pad;
  const avail = right - left;
  const labelNatural = textWidth(step.label, "display", m.label);
  const detailNatural = textWidth(step.detail, "body", m.rowDetail);
  const labelMax = labelNatural + 24 + detailNatural <= avail ? labelNatural : Math.max(avail * 0.45, Math.min(labelNatural, avail - detailNatural - 24));
  const label = textBox(step.label, left, 0, { font: "display", size: m.label, minSize: Math.round(m.label * 0.7), maxWidth: labelMax, color: colors.text, lineHeight: 1.2 });
  const detailW = avail - label.w - 24;
  const detail = textBox(step.detail, right - detailW, 0, { font: "body", size: m.rowDetail, minSize: Math.round(m.rowDetail * 0.75), maxWidth: detailW, maxLines: 2, color: colors.textMuted, align: "right", lineHeight: 1.3 });
  const contentH = Math.max(label.h, detail.h);
  const h = 2 + m.rowPad * 2 + contentH;
  return {
    h,
    nodes: (y: number): SceneNode[] => {
      const mid = y + 2 + m.rowPad + contentH / 2;
      return [
        { type: "rect", x: m.pad, y, w: W - m.pad * 2, h: 2, r: 0, fill: colors.divider },
        { type: "circle", cx: m.pad + m.dot + 2, cy: mid, r: m.dot, fill: step.done ? colors.accent : undefined, stroke: colors.accent, strokeWidth: 4 },
        { ...(label.node as Extract<SceneNode, { type: "text" }>), y: mid - label.h / 2 },
        { ...(detail.node as Extract<SceneNode, { type: "text" }>), y: mid - detail.h / 2 },
      ];
    },
  };
}

/* ---------- Palmarès ---------- */

const PALMARES_METRICS = {
  story: {
    pad: 90, top: 140, heading: 34, logo: 300, toLogo: 70, title: 64, titleSpacing: 8, toTitle: 40, champion: 120, championMin: 60, championLines: 3, final: 38, chip: 32, dates: 32, brandLogo: 72, brandSize: 44, link: 28,
    presented: { gapTop: 22, label: 28, tile: 64, gap: 18 },
    support: { title: 24, toTiles: 20, tile: 56, minTile: 40, maxRows: 3, padTop: 30, padBottom: 34 },
  },
  square: {
    pad: 80, top: 80, heading: 30, logo: 210, toLogo: 36, title: 54, titleSpacing: 6, toTitle: 26, champion: 104, championMin: 52, championLines: 2, final: 34, chip: 28, dates: 28, brandLogo: 54, brandSize: 36, link: 24,
    presented: { gapTop: 14, label: 24, tile: 50, gap: 14 },
    support: { title: 20, toTiles: 14, tile: 46, minTile: 32, maxRows: 2, padTop: 22, padBottom: 26 },
  },
} as const;

function layoutPalmares(content: PalmaresContent, format: ShareFormat, colors: ShareColors): Scene {
  const { width: W, height: H } = SHARE_SIZES[format];
  const m = PALMARES_METRICS[format];
  const inner = W - m.pad * 2;
  const cx = W / 2;
  const nodes: SceneNode[] = background(W, H, colors, format === "story" ? H * 0.36 : H * 0.38, format === "story" ? 700 : 520);

  // Pied : dates · lieu à gauche et logo à droite (carré) ; logo et lien, dates au-dessus (story).
  const footerY = H - m.pad - m.brandLogo;
  const footer: SceneNode[] = [];
  let bottomLimit: number;
  if (format === "square") {
    const bw = brand(0, 0, m.brandLogo, m.brandSize, colors, 12).w;
    const b = brand(W - m.pad - bw, footerY, m.brandLogo, m.brandSize, colors, 12);
    footer.push(...b.nodes);
    const datesW = inner - bw - 40;
    const dates = textBox(content.dates, m.pad, 0, { font: "body", size: m.dates, minSize: Math.round(m.dates * 0.7), maxWidth: datesW, maxLines: 2, color: colors.textMuted, lineHeight: 1.3 });
    footer.push({ ...(dates.node as Extract<SceneNode, { type: "text" }>), y: footerY + (m.brandLogo - dates.h) / 2 });
    bottomLimit = footerY - 30;
  } else {
    const b = brand(m.pad, footerY, m.brandLogo, m.brandSize, colors, 16);
    footer.push(...b.nodes);
    const linkW = inner - b.w - 30;
    const link = textBox(content.link, W - m.pad - linkW, 0, { font: "body", size: m.link, minSize: Math.round(m.link * 0.7), maxWidth: linkW, color: colors.textMuted, align: "right", lineHeight: 1.3 });
    footer.push({ ...(link.node as Extract<SceneNode, { type: "text" }>), y: footerY + (m.brandLogo - link.h) / 2 });
    bottomLimit = footerY - 60;
  }

  // « AVEC LE SOUTIEN DE » au-dessus du pied (maquette Visuel-Sponsors-Carre : centré).
  const support = supportBlock(content.sponsors, m.pad, inner, colors, { ...m.support, divider: true, align: "center" });
  if (support) {
    const supportY = footerY - support.h;
    footer.push(...support.place(supportY));
    bottomLimit = supportY - (format === "square" ? 24 : 40);
  }

  // Bloc central, réduit (logo d'abord) s'il ne tient pas.
  const presented = presentedBy(content.sponsors, colors, { label: m.presented.label, tile: m.presented.tile, gap: m.presented.gap, maxWidth: inner });
  const build = (logo: number, championSize: number) => {
    const list: { h: number; gap: number; place: (y: number) => SceneNode[] }[] = [];
    const heading = textBox(content.heading, m.pad, 0, { font: "bodySemi", size: m.heading, minSize: Math.round(m.heading * 0.7), maxWidth: inner, maxLines: 2, color: colors.accent, align: "center", letterSpacing: 4, lineHeight: 1.3 });
    list.push({ h: heading.h, gap: 0, place: (y) => [{ ...(heading.node as Extract<SceneNode, { type: "text" }>), y }] });
    if (presented) list.push({ h: presented.h, gap: m.presented.gapTop, place: (y) => presented.place(cx - presented.w / 2, y) });
    list.push({ h: logo, gap: m.toLogo * (logo / m.logo), place: (y) => [{ type: "logo", x: cx - logo / 2, y, size: logo, accent: colors.accent, ink: colors.text }] });
    const title = textBox(content.title, m.pad, 0, { font: "display", size: m.title, minSize: Math.round(m.title * 0.6), maxWidth: inner, color: colors.accent, align: "center", letterSpacing: m.titleSpacing, lineHeight: 1.2 });
    list.push({ h: title.h, gap: m.toTitle, place: (y) => [{ ...(title.node as Extract<SceneNode, { type: "text" }>), y }] });
    const champion = textBox(content.champion, m.pad, 0, { font: "display", size: championSize, minSize: m.championMin, maxWidth: inner, maxLines: m.championLines, color: colors.text, align: "center", lineHeight: 1.02 });
    list.push({ h: champion.h, gap: 8, place: (y) => [{ ...(champion.node as Extract<SceneNode, { type: "text" }>), y }] });
    if (content.final) {
      const final = textBox(content.final, m.pad, 0, { font: "body", size: m.final, minSize: Math.round(m.final * 0.72), maxWidth: inner, maxLines: 2, color: colors.textMuted, align: "center", lineHeight: 1.3 });
      list.push({ h: final.h, gap: 26, place: (y) => [{ ...(final.node as Extract<SceneNode, { type: "text" }>), y }] });
    }
    if (content.consolation) {
      const text = content.consolation;
      const probe = pill(text, cx, 0, { font: "bodySemi", size: m.chip, minSize: Math.round(m.chip * 0.7), maxWidth: inner, padX: 28, padY: 12, fill: colors.chip, color: colors.text, align: "center" });
      list.push({ h: probe.h, gap: 18, place: (y) => pill(text, cx, y, { font: "bodySemi", size: m.chip, minSize: Math.round(m.chip * 0.7), maxWidth: inner, padX: 28, padY: 12, fill: colors.chip, color: colors.text, align: "center" }).nodes });
    }
    if (format === "story") {
      const dates = textBox(content.dates, m.pad, 0, { font: "body", size: m.dates, minSize: Math.round(m.dates * 0.7), maxWidth: inner, maxLines: 2, color: colors.textMuted, align: "center", lineHeight: 1.3 });
      list.push({ h: dates.h, gap: 48, place: (y) => [{ ...(dates.node as Extract<SceneNode, { type: "text" }>), y }] });
    }
    return { list, height: list.reduce((s, e) => s + e.h + e.gap, 0) };
  };
  const available = bottomLimit - m.top;
  let block = build(m.logo, m.champion);
  for (let logo = m.logo; block.height > available && logo > m.logo * 0.45; logo -= 10) block = build(logo - 10, m.champion);
  for (let size = m.champion; block.height > available && size > m.championMin; size -= 4) block = build(Math.round(m.logo * 0.45), size - 4);
  // Story : bloc centré dans la hauteur disponible ; carré : en haut, comme la maquette.
  let y = format === "story" ? m.top + Math.max(0, (available - block.height) / 2) : m.top;
  for (const e of block.list) {
    y += e.gap;
    nodes.push(...e.place(y));
    y += e.h;
  }
  nodes.push(...footer);
  return { width: W, height: H, background: colors.background, nodes };
}

/* ---------- Avec ma photo ---------- */

const PHOTO_METRICS = {
  story: {
    pad: 70, top: 80, chip: 34, chipPadX: 24, chipPadY: 14, badge: 32, name: 92, nameMin: 52, versus: 34, score: 64, cardPad: [26, 30], gap: 26, logo: 68, brandSize: 42, footer: 28, hint: 36, camera: 1,
    presented: { gapTop: 18, label: 26, tile: 60, gap: 16 },
    support: { title: 22, toTiles: 14, tile: 50, minTile: 36, maxRows: 2, padTop: 0, padBottom: 0 },
  },
  square: {
    pad: 56, top: 56, chip: 28, chipPadX: 20, chipPadY: 12, badge: 26, name: 72, nameMin: 42, versus: 28, score: 52, cardPad: [20, 26], gap: 20, logo: 56, brandSize: 36, footer: 24, hint: 30, camera: 0.8,
    presented: { gapTop: 12, label: 22, tile: 46, gap: 14 },
    support: { title: 18, toTiles: 10, tile: 38, minTile: 28, maxRows: 2, padTop: 0, padBottom: 0 },
  },
} as const;

export type PhotoOptions = {
  /** Une photo est choisie (sinon : emplacement en pointillés avec `placeholder`). */
  hasPhoto: boolean;
  /** Texte de l'emplacement vide (« Ajoutez une photo… ») */
  placeholder?: string;
};

function layoutPhoto(photo: PhotoContent, tournamentName: string, sponsors: ShareSponsors | null, format: ShareFormat, colors: ShareColors, options: PhotoOptions): Scene {
  const { width: W, height: H } = SHARE_SIZES[format];
  const m = PHOTO_METRICS[format];
  const inner = W - m.pad * 2;
  const nodes: SceneNode[] = [];
  if (options.hasPhoto) {
    nodes.push({ type: "photo", x: 0, y: 0, w: W, h: H });
    nodes.push({
      type: "linear",
      x: 0,
      y: 0,
      w: W,
      h: H,
      stops: [
        { at: 0, color: colors.background, opacity: 0.25 },
        { at: 0.16, color: colors.background, opacity: 0 },
        { at: format === "story" ? 0.45 : 0.3, color: colors.background, opacity: 0 },
        { at: format === "story" ? 0.72 : 0.62, color: colors.background, opacity: 0.9 },
        { at: 1, color: colors.background, opacity: 1 },
      ],
    });
  } else {
    nodes.push(...background(W, H, colors, H * 0.32, format === "story" ? 700 : 520));
  }

  // Pastille du tournoi en haut.
  const chip = pill(tournamentName, m.pad, m.top, { font: "display", size: m.chip, minSize: Math.round(m.chip * 0.7), maxWidth: inner, padX: m.chipPadX, padY: m.chipPadY, fill: withAlpha(colors.background, 0.7), color: colors.text });
  nodes.push(...chip.nodes);
  let topEnd = m.top + chip.h;
  // « Présenté par » sous la pastille, sur un fond qui reste lisible sur la photo.
  const presented = presentedBy(sponsors, colors, { label: m.presented.label, tile: m.presented.tile, gap: m.presented.gap, maxWidth: inner - 24, color: colors.text });
  if (presented) {
    const py = topEnd + m.presented.gapTop;
    nodes.push({ type: "rect", x: m.pad, y: py, w: presented.w + 24, h: presented.h + 16, r: Math.round((presented.h + 16) * 0.3), fill: withAlpha(colors.background, 0.7) });
    nodes.push(...presented.place(m.pad + 12, py + 8));
    topEnd = py + presented.h + 16;
  }

  // Bloc du bas, empilé depuis le pied.
  const stack: SceneNode[] = [];
  let y = H - m.top;
  const footerY = y - m.logo;
  const b = brand(m.pad, footerY, m.logo, m.brandSize, colors, 16);
  stack.push(...b.nodes);
  if (photo.footer) {
    const fw = inner - b.w - 30;
    const footer = textBox(photo.footer, W - m.pad - fw, 0, { font: "body", size: m.footer, minSize: Math.round(m.footer * 0.75), maxWidth: fw, color: withAlpha(colors.text, 0.82), align: "right", lineHeight: 1.3 });
    stack.push({ ...(footer.node as Extract<SceneNode, { type: "text" }>), y: footerY + (m.logo - footer.h) / 2 });
  }
  y = footerY - 10 - m.gap;

  // « AVEC LE SOUTIEN DE » au-dessus du pied.
  const support = supportBlock(sponsors, m.pad, inner, colors, { ...m.support, divider: false, align: "left", titleColor: withAlpha(colors.text, 0.82) });
  if (support) {
    y -= support.h;
    stack.push(...support.place(y));
    y -= m.gap;
  }

  if (photo.versus || photo.score) {
    const [padY, padX] = m.cardPad;
    const iw = inner - padX * 2;
    const score = photo.score ? textBox(photo.score, 0, 0, { font: "display", size: m.score, minSize: Math.round(m.score * 0.6), maxWidth: iw * 0.6, color: colors.accent, align: "right", lineHeight: 1.1 }) : null;
    const versusW = iw - (score ? score.w + 22 : 0);
    const versus = photo.versus
      ? runsBox(
          [
            { text: photo.versus.before, font: "body", color: colors.text },
            { text: photo.versus.strong, font: "bodySemi", color: colors.text },
            { text: photo.versus.after, font: "body", color: colors.text },
          ].filter((r) => r.text) as TextRun[],
          m.pad + padX,
          0,
          { size: m.versus, minSize: Math.round(m.versus * 0.7), maxWidth: versusW, align: "left", lineHeight: 1.3 },
        )
      : null;
    const contentH = Math.max(score?.h ?? 0, versus?.h ?? 0);
    const cardH = contentH + padY * 2;
    const cardY = y - cardH;
    stack.push({ type: "rect", x: m.pad, y: cardY, w: inner, h: cardH, r: 30, fill: withAlpha(colors.background, 0.8) });
    if (versus) stack.push({ ...(versus.node as Extract<SceneNode, { type: "runs" }>), y: cardY + padY + (contentH - versus.h) / 2 });
    if (score) {
      const node = score.node as Extract<SceneNode, { type: "text" }>;
      stack.push({ ...node, x: m.pad + padX + iw - node.w, y: cardY + padY + (contentH - score.h) / 2 });
    }
    y = cardY - m.gap;
  }

  const name = textBox(photo.name, m.pad, 0, { font: "display", size: m.name, minSize: m.nameMin, maxWidth: inner, maxLines: 2, color: colors.text, lineHeight: 1.0 });
  y -= name.h;
  stack.push({ ...(name.node as Extract<SceneNode, { type: "text" }>), y });
  y -= m.gap;

  const badgeProbe = pill(photo.badge, m.pad, 0, { font: "display", size: m.badge, minSize: Math.round(m.badge * 0.65), maxWidth: inner, padX: 26, padY: 12, fill: colors.accent, color: colors.onAccent, letterSpacing: 3 });
  y -= badgeProbe.h;
  stack.push(...pill(photo.badge, m.pad, y, { font: "display", size: m.badge, minSize: Math.round(m.badge * 0.65), maxWidth: inner, padX: 26, padY: 12, fill: colors.accent, color: colors.onAccent, letterSpacing: 3 }).nodes);

  if (!options.hasPhoto) {
    // Emplacement de la photo (aperçu seulement : le visuel « avec ma photo » s'enregistre avec une photo).
    const top = topEnd + 40;
    const bottom = y - 40;
    const h = bottom - top;
    if (h > 160) {
      nodes.push({ type: "rect", x: m.pad, y: top, w: inner, h, r: 40, stroke: colors.accent, strokeWidth: 4, dashed: true });
      const s = m.camera;
      const ccx = W / 2;
      const hint = options.placeholder ? textBox(options.placeholder, m.pad + 40, 0, { font: "body", size: m.hint, minSize: Math.round(m.hint * 0.7), maxWidth: inner - 80, maxLines: 3, color: colors.text, align: "center", lineHeight: 1.3 }) : null;
      const groupH = 120 * s + (hint ? 30 + hint.h : 0);
      const gy = top + (h - groupH) / 2;
      nodes.push(
        { type: "rect", x: ccx - 24 * s, y: gy + 4 * s, w: 48 * s, h: 22 * s, r: 6 * s, fill: colors.accent },
        { type: "rect", x: ccx - 66 * s, y: gy + 20 * s, w: 132 * s, h: 96 * s, r: 18 * s, stroke: colors.accent, strokeWidth: 8 * s },
        { type: "circle", cx: ccx, cy: gy + 68 * s, r: 26 * s, stroke: colors.accent, strokeWidth: 8 * s },
      );
      if (hint) nodes.push({ ...(hint.node as Extract<SceneNode, { type: "text" }>), y: gy + 120 * s + 30 });
    }
  }
  nodes.push(...stack);
  return { width: W, height: H, background: colors.background, nodes };
}

/* ---------- Entrée ---------- */

/** Mise en page complète d'un visuel. */
export function shareScene(kind: ShareKind, content: ShareContent, format: ShareFormat, colors: ShareColors, photo: PhotoOptions = { hasPhoto: false }): Scene {
  if (kind === "photo") return layoutPhoto(content.photo, content.tournamentName, content.sponsors, format, colors, photo);
  if (content.kind === "palmares") return layoutPalmares(content, format, colors);
  return layoutResult(content, format, colors);
}

/** Recadrage « couvrir » d'une image de `iw`×`ih` dans un rectangle `w`×`h` : zone source à dessiner. */
export function coverCrop(iw: number, ih: number, w: number, h: number): { sx: number; sy: number; sw: number; sh: number } {
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  return { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
}

/**
 * Taille utile d'une photo choisie : assez grande pour couvrir une story 1080×1920 (le format le plus
 * exigeant), jamais agrandie. Évite de garder en mémoire des photos de 12 Mpx.
 */
export function photoTargetSize(width: number, height: number): { width: number; height: number } {
  const { width: W, height: H } = SHARE_SIZES.story;
  const scale = Math.min(1, Math.max(W / width, H / height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
