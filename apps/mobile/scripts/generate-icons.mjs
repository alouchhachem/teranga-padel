// Génère les icônes et les images de démarrage de l'app (et le favicon du web) à partir du logo
// de @tournois/core (logoMark), aux couleurs des thèmes Craie (clair) et Vert stade (sombre).
// Usage (depuis apps/mobile) : node scripts/generate-icons.mjs
// Nécessite Node 22.18+ (lecture directe du TypeScript) et Playwright (Chromium).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { logoColors, logoMark, themes } from '../../../packages/core/src/brand.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../assets/images');
const webApp = resolve(here, '../../web/src/app');

const LIGHT = { ...logoColors(themes.craie), background: themes.craie.colors.background };
const DARK = { ...logoColors(themes.stade), background: themes.stade.colors.background };
const WHITE = { accent: '#FFFFFF', ink: '#FFFFFF' };

/** Le logo seul, en <svg> imbriqué (sans fond), à placer dans un cadre. */
function mark({ accent, ink }, x, y, size) {
  const a = logoMark.accent.map((d) => `<path d="${d}" fill="${accent}"/>`).join('');
  const i = logoMark.ink.map((d) => `<path d="${d}" fill="${ink}"/>`).join('');
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${logoMark.viewBox}">${a}${i}</svg>`;
}

/** SVG carré : `scale` = part du côté occupée par le logo (0 = fond seul). */
function svg({ size, colors, background, scale, radius = 0 }) {
  const inner = size * scale;
  const offset = (size - inner) / 2;
  const bg = background ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${background}"/>` : '';
  const logo = scale > 0 ? mark(colors, offset, offset, inner) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${bg}${logo}</svg>`;
}

const ASSETS = [
  // Icône iOS (et repli) : logo Craie sur fond Craie ; variante sombre Vert stade (iOS 18+).
  { dir: out, file: 'icon.png', size: 1024, colors: LIGHT, background: LIGHT.background, scale: 0.74 },
  { dir: out, file: 'icon-dark.png', size: 1024, colors: DARK, background: DARK.background, scale: 0.74 },
  // Icône adaptative Android : premier plan dans la zone sûre (≈ 61 % centraux).
  { dir: out, file: 'android-icon-foreground.png', size: 1024, colors: LIGHT, scale: 0.5 },
  { dir: out, file: 'android-icon-background.png', size: 1024, colors: LIGHT, background: LIGHT.background, scale: 0 },
  { dir: out, file: 'android-icon-monochrome.png', size: 1024, colors: WHITE, scale: 0.5 },
  // Écran de démarrage : logo seul, fond transparent (couleur de fond dans app.json), clair et sombre.
  { dir: out, file: 'splash-icon.png', size: 512, colors: LIGHT, scale: 1 },
  { dir: out, file: 'splash-icon-dark.png', size: 512, colors: DARK, scale: 1 },
  // Favicon de la version web de l'app.
  { dir: out, file: 'favicon.png', size: 48, colors: LIGHT, background: LIGHT.background, scale: 0.86, radius: 10 },
  // Site Next.js : icône Apple (écran d'accueil) et favicon PNG de repli.
  { dir: webApp, file: 'apple-icon.png', size: 180, colors: LIGHT, background: LIGHT.background, scale: 0.74 },
  { dir: webApp, file: 'icon.png', size: 64, colors: LIGHT, background: LIGHT.background, scale: 0.86, radius: 14 },
];

// Favicon SVG du site : suit le mode clair / sombre du navigateur (Craie / Vert stade).
function adaptiveFavicon() {
  const a = logoMark.accent.map((d) => `<path class="a" d="${d}"/>`).join('');
  const i = logoMark.ink.map((d) => `<path class="i" d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${logoMark.viewBox}"><style>.a{fill:${LIGHT.accent}}.i{fill:${LIGHT.ink}}@media (prefers-color-scheme:dark){.a{fill:${DARK.accent}}.i{fill:${DARK.ink}}}</style>${a}${i}</svg>\n`;
}

mkdirSync(out, { recursive: true });
writeFileSync(resolve(webApp, 'icon.svg'), adaptiveFavicon());
console.log('web icon.svg');
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const asset of ASSETS) {
  await page.setViewportSize({ width: asset.size, height: asset.size });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg(asset)}</body></html>`);
  await page.locator('svg').first().screenshot({ path: resolve(asset.dir, asset.file), omitBackground: true });
  console.log(`${asset.file} (${asset.size}×${asset.size})`);
}
await browser.close();
