#!/usr/bin/env node
/**
 * Cherche du texte d'interface écrit en dur (hors messages) dans le site, l'app et les paquets :
 * - texte JSX entre balises (`<p>Bonjour</p>`) ;
 * - attributs textuels (`aria-label="…"`, `placeholder="…"`, `title="…"`, `label="…"`…) ;
 * - chaînes qui ressemblent à une phrase française (accents ou mots outils : « le », « des », « pour »…).
 * Les commentaires sont ignorés, ainsi que les exceptions listées dans ALLOWED.
 * Usage : node packages/i18n/scripts/check-hardcoded.mjs  (code de sortie 1 si quelque chose est trouvé)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const DIRS = ["apps/web/src", "apps/mobile/src", "packages/core/src", "packages/supabase/src"];
const SKIP_FILE = /(\.test\.ts|test-i18n\.ts|database\.types\.ts|global\.d\.ts)$/;

/** Textes autorisés : marque, symboles, données de démonstration, noms techniques. */
const ALLOWED = [
  /^Teranga Padel$/, /^[×→←↗↻—–·•+\-−…:%/|()\s\d]+$/, /^(LYO|NAN|A|B|C|D)$/, /^🟨 🟥$/,
  /^(Lyon|Nantes|Lille|Rennes)$/,
];
/** Fichiers où des phrases françaises sont des données (messages SQL reconnus, modèles de test…). */
const DATA_FILES = [/packages\/supabase\/src\/data-errors\.ts$/];

const FRENCH = /[àâçéèêëîïôûùüœ]|\b(le|la|les|des|du|une|et|pour|avec|sur|vos|votre|vous|aucun|aucune|est|sont)\b/i;

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) continue;
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/\.(tsx?|mjs)$/.test(name) && !SKIP_FILE.test(name)) out.push(path);
  }
  return out;
}

/** Retire les commentaires en gardant les numéros de ligne. */
function stripComments(code) {
  return code
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, (m, p) => p + " ".repeat(m.length - p.length));
}

const allowed = (text) => ALLOWED.some((re) => re.test(text.trim()));
const findings = [];

for (const dir of DIRS) {
  for (const file of files(join(ROOT, dir))) {
    const rel = relative(ROOT, file);
    if (DATA_FILES.some((re) => re.test(rel))) continue;
    const code = stripComments(readFileSync(file, "utf8"));
    const lines = code.split("\n");
    lines.forEach((line, i) => {
      const report = (text) => findings.push(`${rel}:${i + 1}  ${text.trim()}`);
      if (/^\s*import\s|from\s+["']|require\(|console\.|throw new Error|new Error\(/.test(line)) return;
      if (/\.tsx$/.test(file)) {
        // Texte JSX : « >Texte< » ou ligne qui n'est que du texte entre deux balises.
        for (const m of line.matchAll(/>([^<>{}`=]*[A-Za-zÀ-ÿ]{2,}[^<>{}`=]*)(?=<|$)/g)) {
          const text = m[1];
          if (/^\s*[)&|?:]/.test(text) || /=>/.test(line.slice(m.index - 2, m.index + 1))) continue;
          if (/[;=?]|^\s*\(/.test(text)) continue;
          if (!allowed(text)) report(text);
        }
        // Ligne de texte JSX seule (texte long coupé sur plusieurs lignes).
        if (/^\s*[A-Za-zÀ-ÿ][^{}<>;=()`"']*$/.test(line) && /\s\S/.test(line.trim()) && FRENCH.test(line) && !/[,:]\s*$/.test(line)) {
          report(line);
        }
        for (const m of line.matchAll(/\b(aria-label|accessibilityLabel|placeholder|title|label|hint|alt|text|kicker|aside)="([^"]*[A-Za-zÀ-ÿ]{2,}[^"]*)"/g)) {
          if (!allowed(m[2])) report(`${m[1]}="${m[2]}"`);
        }
      }
      for (const m of line.matchAll(/(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
        const text = m[2];
        if (text.length < 4 || !/\s/.test(text) || allowed(text)) continue;
        if (/^[\w.-]+(\|.*)?$/.test(text) || /[{}<>]|className|\$\{|https?:|^[a-z-]+(\s[a-z-:/[\]\d.%()#,]+)+$/.test(text)) continue;
        if (FRENCH.test(text)) report(text);
      }
    });
  }
}

if (findings.length) {
  console.log(`Texte d'interface en dur (${findings.length}) :\n${findings.join("\n")}`);
  process.exit(1);
}
console.log("Aucun texte d'interface en dur trouvé.");
