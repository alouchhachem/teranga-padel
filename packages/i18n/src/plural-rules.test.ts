import { describe, expect, it } from "vitest";
import { LOCALES } from "./index";
import { TournaPluralRules, installPluralRules } from "./plural-rules";

const SAMPLES = [
  ...Array.from({ length: 1201 }, (_, i) => i),
  0.5, 1.5, 2.25, 3.1, 22.5, 101.5,
  1_000_000, 2_000_000, 1_000_001, 1_500_000, 21_000_000,
];

describe("Intl.PluralRules de secours (Hermes)", () => {
  for (const locale of LOCALES) {
    for (const type of ["cardinal", "ordinal"] as const) {
      it(`${locale} ${type} : identique à ICU`, () => {
        const native = new Intl.PluralRules(locale, { type });
        const ours = new TournaPluralRules(locale, { type });
        for (const n of SAMPLES) expect(ours.select(n), `${locale} ${type} ${n}`).toBe(native.select(n));
        expect(new Set(ours.resolvedOptions().pluralCategories)).toEqual(new Set(native.resolvedOptions().pluralCategories));
      });
    }
  }

  it("polonais : one, few, many", () => {
    const pl = new TournaPluralRules("pl-PL");
    expect([1, 2, 4, 5, 12, 14, 21, 22, 25, 112, 122].map((n) => pl.select(n))).toEqual([
      "one", "few", "few", "many", "many", "many", "many", "few", "many", "many", "few",
    ]);
  });

  it("ne remplace pas un Intl.PluralRules existant", () => {
    expect(installPluralRules()).toBe(false);
  });
});
