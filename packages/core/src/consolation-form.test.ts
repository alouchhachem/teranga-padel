import { describe, expect, it } from "vitest";
import { drawInputFrom, drawPreview, initialDrawValues, normalizeDrawValues } from "./draw-form";
import { drawSchema, validateFields } from "./tournament-schemas";
import { i18nFr } from "./test-i18n";

const context = { sport: "padel" as const, startsOn: "2026-11-16", endsOn: "2026-11-22" };

describe("option consolante du formulaire de tableau", () => {
  it("désactivée par défaut, formats ajoutés pour chaque phase de la consolante", () => {
    const values = initialDrawValues(context);
    expect(values.consolation).toBe("none");
    expect(drawPreview(i18nFr, values, "padel", 4).consolationPhases).toEqual([]);
    const withLosers = normalizeDrawValues({ ...values, name: "P500", consolation: "first_round_losers" }, "padel");
    // 16 équipes, 8 qualifiés : quarts → 4 perdants → demies et finale de consolante.
    expect(Object.keys(withLosers.consolationFormats ?? {})).toEqual(["r4", "r2"]);
    expect(drawPreview(i18nFr, withLosers, "padel", 4).consolationPhases.map((p) => p.label)).toEqual(["Demi-finales", "Finale"]);
    expect(validateFields(drawSchema(context), drawInputFrom(withLosers)).success).toBe(true);
  });

  it("un format manquant est refusé", () => {
    const values = normalizeDrawValues({ ...initialDrawValues(context), name: "P500", consolation: "non_qualified" }, "padel");
    const input = { ...drawInputFrom(values), consolationFormats: {} };
    const result = validateFields(drawSchema(context), input);
    expect(result.success).toBe(false);
  });
});
