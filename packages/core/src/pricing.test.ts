import { describe, expect, it } from "vitest";
import { i18nFr as fr, trFr } from "./test-i18n";
import { formatPlanPrice, PLANS, plansFor } from "./pricing";

describe("offres", () => {
  it("3 offres par événement et 2 annuelles, aux bons prix", () => {
    expect(plansFor("event").map((p) => formatPlanPrice(fr, p))).toEqual(["Gratuit", "35\u00a0€", "100\u00a0€"]);
    expect(plansFor("year").map((p) => formatPlanPrice(fr, p))).toEqual(["300\u00a0€", "Sur demande"]);
  });
  it("identifiants uniques", () => {
    expect(new Set(PLANS.map((p) => p.id)).size).toBe(PLANS.length);
  });
});
