import { useLocale, useTranslations } from "next-intl";
import { translateMessage, type CoreI18n, type Translate } from "@tournois/core";

/*
 * Traductions côté composants (serveur synchrones et client). Pour les composants serveur
 * asynchrones : `getCoreI18n` dans `i18n-server.ts`.
 */

/** Traduction « racine » sous la forme attendue par @tournois/core (clés construites dynamiquement). */
export function asTranslate(t: ReturnType<typeof useTranslations>): Translate {
  return t as unknown as Translate;
}

/** Traduction et langue pour les libellés de @tournois/core (`phaseLabel(i18n, "r8")`…). */
export function useCoreI18n(): CoreI18n {
  const t = useTranslations();
  const locale = useLocale();
  return { t: asTranslate(t), locale };
}

/** Traduit un message d'erreur (clé produite par `msg`, erreurs zod, DataError, erreurs d'authentification). */
export function useErrorText(): (message: string | null | undefined) => string {
  const t = useTranslations();
  return (message) => translateMessage(asTranslate(t), message);
}
