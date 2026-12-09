import {
  AUTO_DARK_THEME,
  DEFAULT_THEME,
  THEME_IDS,
  THEME_STORAGE_KEY,
  themes,
  type ThemeColors,
} from "@tournois/core";

/** Variable CSS associée à chaque rôle de couleur (mappées vers Tailwind dans globals.css). */
const CSS_VARS: Record<keyof ThemeColors, string> = {
  background: "--brand-background",
  backgroundDeep: "--brand-background-deep",
  glow: "--brand-glow",
  card: "--brand-card",
  accent: "--brand-accent",
  onAccent: "--brand-on-accent",
  text: "--brand-text",
  textMuted: "--brand-text-muted",
  border: "--brand-border",
  fieldBorder: "--brand-field-border",
  borderSubtle: "--brand-border-subtle",
  placeholder: "--brand-placeholder",
  danger: "--brand-danger",
  live: "--brand-live",
  warning: "--brand-warning",
  warningSurface: "--brand-warning-surface",
  warningBorder: "--brand-warning-border",
};

/**
 * Feuille de style des thèmes, générée depuis @tournois/core :
 * `[data-theme="<id>"] { --brand-…: … }` pour chacun des thèmes.
 */
export const themeStyles = THEME_IDS.map((id) => {
  const { scheme, colors } = themes[id];
  const vars = (Object.keys(CSS_VARS) as (keyof ThemeColors)[])
    .map((key) => `${CSS_VARS[key]}:${colors[key]};`)
    .join("");
  return `[data-theme="${id}"]{color-scheme:${scheme};${vars}}`;
}).join("\n");

/**
 * Script bloquant placé dans <head> : lit la préférence (localStorage), résout `auto`
 * avec le mode clair/sombre du système et pose `data-theme` sur <html> avant le premier
 * rendu (pas de flash). Même logique que `resolveTheme` de @tournois/core.
 */
export const themeScript = `(function(){try{var p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}),ids=${JSON.stringify(THEME_IDS)},t=${JSON.stringify(DEFAULT_THEME)};if(p==="auto"){if(window.matchMedia("(prefers-color-scheme: dark)").matches)t=${JSON.stringify(AUTO_DARK_THEME)}}else if(ids.indexOf(p)>=0){t=p}document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
