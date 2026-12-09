/**
 * Traduction des libellés produits par @tournois/core.
 *
 * Le paquet ne contient plus aucune phrase : il renvoie des clés de `@tournois/i18n` (format ICU)
 * et reçoit la fonction de traduction de l'app (`useTranslations()` de next-intl ou de use-intl,
 * sans espace de noms) avec la langue courante, pour les dates, nombres et prix.
 */
import { intlLocale } from "@tournois/i18n";

export type TranslationValues = Record<string, string | number | Date>;
/** Fonction de traduction « racine » : `t("core.phases.r8")`. */
export type Translate = (key: string, values?: TranslationValues) => string;

/** Traduction + langue (« fr », « en »…), passées aux fonctions de libellés. */
export type CoreI18n = { t: Translate; locale: string };

/** Locale Intl de la langue (« fr-FR », « en-GB »…). */
export function intlTag(i18n: Pick<CoreI18n, "locale"> | string): string {
  return intlLocale(typeof i18n === "string" ? i18n : i18n.locale);
}

const KEY = /^[A-Za-z][\w-]*(\.[\w-]+)+$/;

/**
 * Message traduisible sous forme de texte (messages zod, erreurs renvoyées par une server action) :
 * « errors.validation.required » ou « errors.validation.min|{"min":3} ».
 * Une valeur qui commence par « @ » est elle-même une clé, traduite à l'affichage
 * (`{ field: "@core.fields.setsToWin" }`).
 */
export function msg(key: string, values?: Record<string, string | number>): string {
  return values && Object.keys(values).length ? `${key}|${JSON.stringify(values)}` : key;
}

/** Décode un message produit par `msg` ; null si le texte n'en est pas un. */
export function parseMsg(text: string): { key: string; values?: Record<string, string | number> } | null {
  const bar = text.indexOf("|");
  const key = bar < 0 ? text : text.slice(0, bar);
  if (!KEY.test(key)) return null;
  if (bar < 0) return { key };
  try {
    const values = JSON.parse(text.slice(bar + 1)) as unknown;
    if (!values || typeof values !== "object" || Array.isArray(values)) return null;
    return { key, values: values as Record<string, string | number> };
  } catch {
    return null;
  }
}

/** Traduit un message produit par `msg` ; un texte qui n'est pas une clé est rendu tel quel. */
export function translateMessage(t: Translate, text: string | null | undefined): string {
  if (!text) return "";
  const parsed = parseMsg(text);
  if (!parsed) return text;
  const values: TranslationValues = {};
  for (const [name, value] of Object.entries(parsed.values ?? {})) {
    values[name] = typeof value === "string" && value.startsWith("@") && KEY.test(value.slice(1)) ? t(value.slice(1)) : value;
  }
  return t(parsed.key, values);
}

/** Première lettre en capitale, selon la langue. */
export function capitalize(text: string, locale = "fr"): string {
  return text.charAt(0).toLocaleUpperCase(intlLocale(locale)) + text.slice(1);
}
