/**
 * Messages des schémas zod : des clés traduisibles (`msg`), traduites à l'affichage
 * par `translateMessage` (web et mobile, dans la langue de l'utilisateur).
 */
import { z } from "zod";
import { msg } from "./i18n";

/** Nombre entier borné, avec le nom du champ dans les messages (« Sets gagnants : 3 maximum »). */
export function intField(min: number, max: number, fieldKey: string) {
  const field = `@${fieldKey}`;
  return z
    .number({ error: msg("errors.validation.numberExpected", { field }) })
    .int(msg("errors.validation.integerExpected", { field }))
    .min(min, msg("errors.validation.fieldMin", { field, min }))
    .max(max, msg("errors.validation.fieldMax", { field, max }));
}

/** « 80 caractères maximum » */
export const maxChars = (max: number) => msg("errors.validation.maxChars", { max });
/** « 2 caractères minimum » */
export const minChars = (min: number) => msg("errors.validation.minChars", { min });
