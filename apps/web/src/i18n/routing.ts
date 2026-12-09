import { defineRouting } from "next-intl/routing";
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALES } from "@tournois/i18n";

/**
 * Langues du site : le français (langue d'origine) n'a pas de préfixe, les autres en ont un
 * (« /tarifs », « /en/tarifs », « /de/mon-espace/… ») ; les segments restent ceux du français.
 * Le choix manuel est mémorisé dans le cookie NEXT_LOCALE (un an).
 */
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "as-needed",
  localeCookie: { name: LOCALE_COOKIE, maxAge: 60 * 60 * 24 * 365, sameSite: "lax" },
});
