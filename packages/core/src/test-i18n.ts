/**
 * Traducteurs pour les tests : les vrais messages de @tournois/i18n, formatés par use-intl
 * (même moteur ICU que le site et l'application). Une clé absente fait échouer le test.
 */
import { createTranslator } from "use-intl/core";
import { LOCALES, type Locale } from "@tournois/i18n";
import de from "@tournois/i18n/messages/de.json";
import en from "@tournois/i18n/messages/en.json";
import es from "@tournois/i18n/messages/es.json";
import fr from "@tournois/i18n/messages/fr.json";
import nl from "@tournois/i18n/messages/nl.json";
import pl from "@tournois/i18n/messages/pl.json";
import { translateMessage, type CoreI18n, type Translate } from "./i18n";

const MESSAGES: Record<Locale, unknown> = { fr, en, es, de, pl, nl };

export function testI18n(locale: Locale = "fr"): CoreI18n {
  const translator = createTranslator({
    locale,
    messages: MESSAGES[locale] as Record<string, unknown>,
    timeZone: "Europe/Paris",
    onError: (error) => {
      throw error;
    },
  });
  const t: Translate = (key, values) => (translator as unknown as Translate)(key, values);
  return { t, locale };
}

export const i18nFr = testI18n("fr");

/** Traduit un message d'erreur (clé produite par `msg`) en français. */
export const trFr = (text: string | undefined) => translateMessage(i18nFr.t, text);

export const ALL_LOCALES = LOCALES;
