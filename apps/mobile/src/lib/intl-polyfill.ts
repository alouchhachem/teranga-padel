import { installPluralRules } from '@tournois/i18n/plural-rules';

/**
 * Hermes (Expo Go, iOS et Android) n'a pas Intl.PluralRules : sans lui, use-intl ne peut pas choisir
 * les formes du pluriel (« 1 équipe / 2 équipes », polonais « drużyna / drużyny / drużyn »).
 * Importé en tout premier par `app/_layout.tsx`, avant le moindre message. Sans effet sur le web.
 */
installPluralRules();
