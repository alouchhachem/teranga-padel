#!/usr/bin/env node
/**
 * Change le nom de l'application partout (code, textes des 6 langues, e-mails).
 * Usage : node scripts/rename-brand.mjs "Ancien Nom" "Nouveau Nom"
 * Puis mettre à jour BRAND_NAME dans packages/core/src/brand.ts (découpe start/end pour le logo).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error('Usage : node scripts/rename-brand.mjs "Ancien Nom" "Nouveau Nom"');
  process.exit(1);
}
const roots = ["apps", "packages", "supabase/templates", "README.md"];
const exts = /\.(ts|tsx|js|mjs|json|html|md|sql)$/;
let files = 0;
function walk(path) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    if (/node_modules|\.next|\.expo|dist/.test(path)) return;
    for (const entry of readdirSync(path)) walk(join(path, entry));
  } else if (exts.test(path)) {
    const text = readFileSync(path, "utf8");
    if (text.includes(from)) {
      writeFileSync(path, text.split(from).join(to));
      files++;
    }
  }
}
roots.forEach(walk);
console.log(`${files} fichier(s) mis à jour : « ${from} » → « ${to} »`);
