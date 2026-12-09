/**
 * Intl.PluralRules minimal pour les 6 langues de Teranga Padel (règles CLDR, cardinales et ordinales).
 *
 * Hermes (le moteur JavaScript d'Expo Go et des apps React Native) fournit Intl.NumberFormat,
 * DateTimeFormat et Collator, mais pas Intl.PluralRules : sans lui, les messages ICU
 * (`{count, plural, one {…} few {…} many {…} other {…}}`) ne peuvent pas choisir la bonne forme,
 * notamment les quatre formes du polonais. Les polyfills génériques (@formatjs) s'appuient sur
 * Intl.Locale, absent lui aussi : ce module ne dépend que de l'arithmétique.
 * `installPluralRules()` ne fait rien si le moteur a déjà un Intl.PluralRules.
 * Le test `plural-rules.test.ts` le compare à l'implémentation ICU de Node.
 */
import { FALLBACK_LOCALE, isLocale, type Locale } from "./index";

type Category = "zero" | "one" | "two" | "few" | "many" | "other";

/** Opérandes CLDR d'un nombre : n (absolu), i (partie entière), v (nb de décimales visibles). */
function operands(value: number, minimumFractionDigits = 0) {
  const n = Math.abs(value);
  const [int, frac = ""] = String(n).split(".");
  const fraction = frac.padEnd(minimumFractionDigits, "0");
  return { n, i: Number(int), v: fraction.length };
}

const CARDINAL: Record<Locale, (o: ReturnType<typeof operands>) => Category> = {
  en: ({ i, v }) => (i === 1 && v === 0 ? "one" : "other"),
  de: ({ i, v }) => (i === 1 && v === 0 ? "one" : "other"),
  nl: ({ i, v }) => (i === 1 && v === 0 ? "one" : "other"),
  es: ({ n, i, v }) => (n === 1 ? "one" : i !== 0 && i % 1_000_000 === 0 && v === 0 ? "many" : "other"),
  fr: ({ i, v }) => (i === 0 || i === 1 ? "one" : i !== 0 && i % 1_000_000 === 0 && v === 0 ? "many" : "other"),
  pl: ({ i, v }) => {
    if (v !== 0) return "other";
    if (i === 1) return "one";
    const d = i % 10;
    const h = i % 100;
    if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return "few";
    return "many";
  },
};

const ORDINAL: Record<Locale, (o: ReturnType<typeof operands>) => Category> = {
  en: ({ n }) => {
    const d = n % 10;
    const h = n % 100;
    if (d === 1 && h !== 11) return "one";
    if (d === 2 && h !== 12) return "two";
    if (d === 3 && h !== 13) return "few";
    return "other";
  },
  fr: ({ n }) => (n === 1 ? "one" : "other"),
  es: () => "other",
  de: () => "other",
  nl: () => "other",
  pl: () => "other",
};

const CATEGORIES: Record<"cardinal" | "ordinal", Record<Locale, Category[]>> = {
  cardinal: {
    en: ["one", "other"],
    de: ["one", "other"],
    nl: ["one", "other"],
    es: ["one", "many", "other"],
    fr: ["one", "many", "other"],
    pl: ["one", "few", "many", "other"],
  },
  ordinal: {
    en: ["few", "one", "two", "other"],
    fr: ["one", "other"],
    es: ["other"],
    de: ["other"],
    nl: ["other"],
    pl: ["other"],
  },
};

function pickLocale(locales?: string | readonly string[]): Locale {
  const list = locales === undefined ? [] : typeof locales === "string" ? [locales] : locales;
  for (const tag of list) {
    const language = tag.toLowerCase().split(/[-_]/)[0];
    if (isLocale(language)) return language;
  }
  return FALLBACK_LOCALE;
}

type Options = { type?: "cardinal" | "ordinal"; minimumFractionDigits?: number };

/** Sous-ensemble de Intl.PluralRules utilisé par intl-messageformat et use-intl. */
export class TournaPluralRules {
  private readonly locale: Locale;
  private readonly type: "cardinal" | "ordinal";
  private readonly minimumFractionDigits: number;

  constructor(locales?: string | readonly string[], options: Options = {}) {
    this.locale = pickLocale(locales);
    this.type = options.type ?? "cardinal";
    this.minimumFractionDigits = options.minimumFractionDigits ?? 0;
  }

  select(value: number): Category {
    if (!Number.isFinite(value)) return "other";
    const o = operands(value, this.minimumFractionDigits);
    return (this.type === "ordinal" ? ORDINAL : CARDINAL)[this.locale](o);
  }

  resolvedOptions() {
    return {
      locale: this.locale,
      type: this.type,
      minimumIntegerDigits: 1,
      minimumFractionDigits: this.minimumFractionDigits,
      maximumFractionDigits: Math.max(3, this.minimumFractionDigits),
      pluralCategories: [...CATEGORIES[this.type][this.locale]],
    };
  }

  static supportedLocalesOf(locales?: string | readonly string[]): string[] {
    const list = locales === undefined ? [] : typeof locales === "string" ? [locales] : [...locales];
    return list.filter((tag) => isLocale(tag.toLowerCase().split(/[-_]/)[0]));
  }
}

/** Installe le polyfill si le moteur n'a pas d'Intl.PluralRules (Hermes) ; renvoie vrai s'il l'a installé. */
export function installPluralRules(): boolean {
  const intl = globalThis.Intl as unknown as Record<string, unknown> | undefined;
  if (!intl || typeof intl.PluralRules === "function") return false;
  intl.PluralRules = TournaPluralRules;
  return true;
}
