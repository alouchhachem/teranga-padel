import { describe, expect, it } from "vitest";
import {
  closingDateFromInput,
  closingDateToInput,
  registrationPath,
  registrationState,
  registrationUrl,
  validateRegistration,
} from "./registration";

const draw = { registrationLink: true, registrationOpen: true, registrationClosesAt: null as string | null, teamCount: 8, confirmedTeams: 3 };

describe("inscriptions par lien", () => {
  it("adresse publique du formulaire", () => {
    expect(registrationPath("abc123", "d1")).toBe("/t/abc123/inscription/d1");
    expect(registrationUrl("https://tournaone.com/", "abc123", "d1")).toBe("https://tournaone.com/t/abc123/inscription/d1");
  });

  it("état : ouvert, fermé, clos par la date, complet, non publié, désactivé", () => {
    const now = new Date("2026-11-16T12:00:00Z");
    expect(registrationState(draw, true, now)).toBe("open");
    expect(registrationState({ ...draw, registrationOpen: false }, true, now)).toBe("closed");
    expect(registrationState({ ...draw, registrationClosesAt: "2026-11-16T11:00:00Z" }, true, now)).toBe("expired");
    expect(registrationState({ ...draw, registrationClosesAt: "2026-11-17T11:00:00Z" }, true, now)).toBe("open");
    expect(registrationState({ ...draw, confirmedTeams: 8 }, true, now)).toBe("full");
    expect(registrationState(draw, false, now)).toBe("unpublished");
    expect(registrationState({ ...draw, registrationLink: false }, true, now)).toBe("disabled");
  });

  it("date de clôture saisie à l'heure de Dakar (UTC+0)", () => {
    expect(closingDateFromInput("2026-11-20T18:00")).toBe("2026-11-20T18:00:00.000Z");
    expect(closingDateFromInput("2026-07-01T18:00")).toBe("2026-07-01T18:00:00.000Z");
    expect(closingDateToInput("2026-11-20T18:00:00.000Z")).toBe("2026-11-20T18:00");
    expect(closingDateFromInput("")).toBeNull();
  });

  it("formulaire : double avec téléphone facultatif", () => {
    const ok = validateRegistration("double", {
      name: "",
      seed: "",
      players: [{ name: "Léo Martin", seed: "640" }, { name: "Paul Roux", seed: "" }],
      contactPhone: "06 12 34 56 78",
    });
    expect(ok.success && ok.data).toMatchObject({ contactPhone: "06 12 34 56 78", players: [{ seed: 640 }, { seed: null }] });
    const bad = validateRegistration("double", { name: "", seed: "", players: [{ name: "Léo", seed: "" }, { name: "", seed: "" }], contactPhone: "abc" });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(Object.keys(bad.errors)).toEqual(expect.arrayContaining(["players.1.name", "contactPhone"]));
  });

  it("formulaire : équipe nommée, joueurs facultatifs", () => {
    const ok = validateRegistration("team", { name: "FC du Lac", seed: "", players: [], contactPhone: "" });
    expect(ok.success && ok.data).toMatchObject({ name: "FC du Lac", seed: null, contactPhone: null, players: [] });
    expect(validateRegistration("team", { name: "", seed: "", players: [], contactPhone: "" }).success).toBe(false);
  });
});
