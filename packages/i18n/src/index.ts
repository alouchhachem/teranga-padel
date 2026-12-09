/**
 * Langues de Teranga Padel, partagées par le site (next-intl) et l'application (use-intl).
 * Les textes vivent dans `messages/<langue>.json` (format ICU, mêmes clés dans les 6 fichiers).
 */
import type fr from "../messages/fr.json";

/** Langues proposées, dans l'ordre du sélecteur. Le français est la langue d'origine. */
export const LOCALES = ["fr", "en", "es", "de", "pl", "nl"] as const;
export type Locale = (typeof LOCALES)[number];

/** Langue d'origine du site : ses adresses n'ont pas de préfixe (`/tarifs`, `/en/tarifs`). */
export const DEFAULT_LOCALE: Locale = "fr";
/** Langue utilisée quand celle du navigateur ou de l'appareil n'est pas prise en charge. */
export const FALLBACK_LOCALE: Locale = "en";

/** Cookie du choix de langue (site) — nom attendu par next-intl. */
export const LOCALE_COOKIE = "NEXT_LOCALE";
/** Clé AsyncStorage du choix de langue (application), comme le thème. */
export const LOCALE_STORAGE_KEY = "tournaone-locale";

/** Nom de chaque langue dans cette langue (sélecteurs). */
export const LOCALE_NAMES: Record<Locale, string> = {
  fr: "Français",
  en: "English",
  es: "Español",
  de: "Deutsch",
  pl: "Polski",
  nl: "Nederlands",
};

/**
 * Locale Intl utilisée pour les dates, nombres et prix : formats européens
 * (anglais britannique : « 22 November 2026 », « €35 »).
 */
export const INTL_LOCALES: Record<Locale, string> = {
  fr: "fr-FR",
  en: "en-GB",
  es: "es-ES",
  de: "de-DE",
  pl: "pl-PL",
  nl: "nl-NL",
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Locale Intl d'une langue (inconnue : celle de la langue de repli). */
export function intlLocale(locale: string): string {
  return isLocale(locale) ? INTL_LOCALES[locale] : INTL_LOCALES[FALLBACK_LOCALE];
}

/**
 * Langue à utiliser pour une liste de préférences (« de-CH », « pt-BR »…), dans l'ordre :
 * la première langue prise en charge l'emporte, sinon l'anglais.
 */
export function matchLocale(preferences: readonly (string | null | undefined)[]): Locale {
  for (const tag of preferences) {
    const language = tag?.trim().toLowerCase().split(/[-_]/)[0];
    if (isLocale(language)) return language;
  }
  return FALLBACK_LOCALE;
}

/** Préférences d'un en-tête Accept-Language, triées par qualité (« de-DE,de;q=0.9,en;q=0.8 »). */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const quality = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim(), quality: Number.isFinite(quality) ? quality : 0, index };
    })
    .filter((entry) => entry.tag && entry.tag !== "*" && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map((entry) => entry.tag);
}

/** Langue d'un en-tête Accept-Language (langue non prise en charge : anglais). */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  return matchLocale(parseAcceptLanguage(header));
}

/** Chemin d'une page dans une langue : le français n'a pas de préfixe (`/en/tarifs`, `/tarifs`). */
export function localizedPath(locale: Locale, path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return clean;
  return clean === "/" ? `/${locale}` : `/${locale}${clean}`;
}

/** Retire le préfixe de langue d'un chemin : « /de/mon-espace » → { locale: "de", path: "/mon-espace" }. */
export function splitLocalePath(pathname: string): { locale: Locale | null; path: string } {
  const match = /^\/([a-z]{2})(?=\/|$)(.*)$/.exec(pathname);
  if (match && isLocale(match[1])) return { locale: match[1], path: match[2] || "/" };
  return { locale: null, path: pathname || "/" };
}

/** Structure des messages (celle du français, langue d'origine). */
export type Messages = typeof fr;
