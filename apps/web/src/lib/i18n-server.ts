import "server-only";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { DEFAULT_SITE_URL, translateMessage, type CoreI18n, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";

/** Traduction et langue pour les libellés de @tournois/core, dans un composant serveur asynchrone. */
export async function getCoreI18n(): Promise<CoreI18n> {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  return { t: t as unknown as Translate, locale };
}

/** Traduit un message d'erreur (clé produite par `msg`) dans un composant serveur asynchrone. */
export async function getErrorText(): Promise<(message: string | null | undefined) => string> {
  const t = (await getTranslations()) as unknown as Translate;
  return (message) => translateMessage(t, message);
}

/** Adresse publique du site (liens absolus des métadonnées : canonique, hreflang). */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");

/**
 * Métadonnées d'une page publique : titre traduit, adresse canonique dans la langue courante et
 * versions dans les autres langues (`<link rel="alternate" hreflang>` ; x-default = français).
 */
export async function pageMetadata(path: string, title: string, description?: string): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const languages: Record<string, string> = {};
  for (const l of LOCALES) languages[l] = localizedPath(l, path);
  languages["x-default"] = localizedPath("fr", path);
  return {
    title,
    description,
    alternates: { canonical: localizedPath(locale, path), languages },
  };
}
