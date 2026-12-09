import { describe, expect, it } from "vitest";
import { participantCount, qualificationText } from "./draws";
import { formatDateRange } from "./dates";
import { knockoutMatchLabel, poolLabel, sourceLabel } from "./generation";
import { formatPlanPrice, PLANS } from "./pricing";
import { ALL_LOCALES, testI18n } from "./test-i18n";

const pl = testI18n("pl");
const en = testI18n("en");
const de = testI18n("de");
const nl = testI18n("nl");
const es = testI18n("es");

describe("libellés traduits", () => {
  it("pluriels polonais : one / few / many", () => {
    expect(participantCount(pl, "team", 1)).toBe("1 drużyna");
    expect(participantCount(pl, "team", 3)).toBe("3 drużyny");
    expect(participantCount(pl, "team", 5)).toBe("5 drużyn");
    expect(participantCount(pl, "team", 12)).toBe("12 drużyn");
    expect(participantCount(pl, "team", 22)).toBe("22 drużyny");
    expect(participantCount(pl, "double", 2)).toBe("2 deble");
    expect(participantCount(pl, "double", 25)).toBe("25 debli");
  });

  it("pluriels anglais et néerlandais", () => {
    expect(participantCount(en, "single", 1)).toBe("1 player");
    expect(participantCount(en, "single", 4)).toBe("4 players");
    expect(participantCount(nl, "double", 6)).toBe("6 dubbels");
  });

  it("noms de poules stockés traduits à l'affichage", () => {
    expect(poolLabel(en, 1)).toBe("Group A");
    expect(poolLabel(de, 2)).toBe("Gruppe B");
    expect(poolLabel(pl, 3)).toBe("Grupa C");
    expect(poolLabel(nl, 4)).toBe("Poule D");
    expect(poolLabel(es, 1)).toBe("Grupo A");
  });

  it("libellés de places et de matchs à élimination", () => {
    expect(sourceLabel(de, { type: "pool_rank", pool: 1, rank: 2 })).toBe("2. Gruppe A");
    expect(sourceLabel(pl, { type: "pool_rank", pool: 2, rank: 1 })).toBe("1. miejsce gr. B");
    expect(sourceLabel(en, { type: "winner", phase: "r4", slot: 1 })).toMatch(/1/);
    expect(knockoutMatchLabel(en, "r2", 1)).toBe("Final");
    expect(knockoutMatchLabel(pl, "r8", 3)).toBe("Ćwierćfinał 3");
  });

  it("règle de qualification et dates en plusieurs langues", () => {
    expect(qualificationText(pl, { teams: 16, pools: 4, qualified: 8 })).toBe("Pierwsze 2 miejsca w każdej grupie");
    expect(qualificationText(en, { teams: 16, pools: 4, qualified: 8 })).toMatch(/2/);
    expect(formatDateRange(de, "2026-06-13", "2026-06-14")).toMatch(/Juni 2026/);
    expect(formatDateRange(en, "2026-06-13", "2026-06-14")).toMatch(/June 2026/);
  });

  it("prix formatés selon la langue", () => {
    const competition = PLANS.find((p) => p.id === "competition")!;
    expect(formatPlanPrice(en, competition)).toBe("€35");
    expect(formatPlanPrice(de, competition).replace(/\s/g, " ")).toBe("35 €");
  });

  it("chaque langue traduit les libellés du cœur sans erreur", () => {
    for (const locale of ALL_LOCALES) {
      const i18n = testI18n(locale);
      for (let n = 0; n <= 30; n++) {
        expect(participantCount(i18n, "team", n)).toContain(String(n));
      }
      expect(poolLabel(i18n, 1)).toMatch(/A$/);
    }
  });
});
