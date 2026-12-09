import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { TOURNAMENT_TIME_ZONE } from "@tournois/core";
import { routing } from "./routing";

/**
 * Langue et messages de la requête. La langue vient du segment `[locale]` (paramètre racine, connu
 * au prérendu : la vitrine reste statique) ; à défaut (server actions, routes hors `[locale]`), de
 * l'en-tête posé par le proxy.
 */
export default getRequestConfig(async ({ requestLocale }) => {
  let requested: string | undefined;
  try {
    requested = await rootLocale();
  } catch {
    requested = undefined;
  }
  requested ??= await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return {
    locale,
    messages: (await import(`@tournois/i18n/messages/${locale}.json`)).default,
    // Les dates de clôture et horaires des tournois s'entendent à l'heure de Paris.
    timeZone: TOURNAMENT_TIME_ZONE,
  };
});
