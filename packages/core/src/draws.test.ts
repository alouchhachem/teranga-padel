import { describe, expect, it } from "vitest";
import { i18nFr as fr, trFr } from "./test-i18n";
import {
  bracketSize,
  defaultPhaseFormats,
  drawPhases,
  estimateMatches,
  knockoutSummary,
  maxPools,
  parseSeed,
  poolSummary,
  qualificationRule,
  qualificationText,
  rankTeams,
  teamDisplayName,
  teamWeight,
  formatNumber,
  drawKindsFor,
  defaultDrawKind,
  participantNoun,
} from "./draws";

describe("qualificationRule", () => {
  it("16 équipes, 4 poules, 8 qualifiés : les 2 premiers de chaque poule", () => {
    const rule = qualificationRule({ teams: 16, pools: 4, qualified: 8 });
    expect(rule).toMatchObject({ perPool: 2, best: 0 });
    expect(qualificationText(fr, { teams: 16, pools: 4, qualified: 8 })).toBe("Les 2 premiers de chaque poule");
  });

  it("4 poules, 10 qualifiés : + les 2 meilleurs 3es", () => {
    expect(qualificationText(fr, { teams: 16, pools: 4, qualified: 10 })).toBe(
      "Les 2 premiers de chaque poule + les 2 meilleurs 3es",
    );
  });

  it("singulier : le premier + le meilleur 2e", () => {
    expect(qualificationText(fr, { teams: 12, pools: 3, qualified: 4 })).toBe(
      "Le premier de chaque poule + le meilleur 2e",
    );
  });

  it("moins de qualifiés que de poules", () => {
    expect(qualificationText(fr, { teams: 24, pools: 8, qualified: 4 })).toBe("Les 4 meilleurs premiers de poule");
  });

  it("une seule poule", () => {
    expect(qualificationText(fr, { teams: 6, pools: 1, qualified: 4 })).toBe("Les 4 premiers de la poule");
  });
});

describe("phases et matchs", () => {
  it("bracketSize : plus grande puissance de 2", () => {
    expect([2, 3, 8, 10, 16, 33].map(bracketSize)).toEqual([2, 2, 8, 8, 16, 32]);
  });

  it("drawPhases(8) → poules, quarts, demies, finale", () => {
    expect(drawPhases(8)).toEqual(["poules", "r8", "r4", "r2"]);
  });

  it("drawPhases(10) ajoute des barrages", () => {
    expect(drawPhases(10)).toEqual(["poules", "barrages", "r8", "r4", "r2"]);
  });

  it("drawPhases(32) commence aux 16es", () => {
    expect(drawPhases(32)).toEqual(["poules", "r32", "r16", "r8", "r4", "r2"]);
  });

  it("estimateMatches : 16 équipes / 4 poules / 8 qualifiés", () => {
    const m = estimateMatches({ teams: 16, pools: 4, qualified: 8 });
    expect(m.pools).toBe(24);
    expect(m.knockout).toBe(7);
    expect(m.total).toBe(31);
    expect(m.byPhase).toEqual({ poules: 24, r8: 4, r4: 2, r2: 1 });
  });

  it("estimateMatches : poules inégales et barrages", () => {
    const m = estimateMatches({ teams: 18, pools: 4, qualified: 10 });
    // 2 poules de 5 (10 matchs chacune) + 2 poules de 4 (6 chacune)
    expect(m.pools).toBe(32);
    expect(m.playoffs).toBe(2);
    expect(m.knockout).toBe(9);
    expect(m.byPhase.barrages).toBe(2);
  });

  it("poolSummary et knockoutSummary", () => {
    expect(poolSummary(fr, { teams: 18, pools: 4, qualified: 8 })).toBe("18 équipes · 2 poules de 4 et 2 de 5");
    expect(poolSummary(fr, { teams: 16, pools: 4, qualified: 8 }, "double")).toBe("16 paires · 4 poules de 4");
    expect(knockoutSummary(fr, { teams: 16, pools: 4, qualified: 8 })).toBe(
      "Les 2 premiers de chaque poule, puis des quarts de finale.",
    );
    expect(knockoutSummary(fr, { teams: 16, pools: 4, qualified: 10 })).toMatch(/barrages/);
  });

  it("maxPools : au moins 3 équipes par poule", () => {
    expect(maxPools(16)).toBe(5);
    expect(maxPools(4)).toBe(1);
  });

  it("formats par défaut selon le sport et la phase", () => {
    // Formats officiels : padel FFT (2 sets, point décisif, super tie-break), football 2 × 45, basket FIBA 4 × 10.
    const padel = defaultPhaseFormats("padel", drawPhases(8));
    expect(padel.poules).toEqual({ type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak", decisivePoint: true });
    expect(padel.r2).toEqual(padel.poules);
    const foot = defaultPhaseFormats("football", drawPhases(4));
    expect(foot.poules).toEqual({ type: "timed", periods: 2, minutes: 45, tiebreak: "none" });
    expect(foot.r4).toEqual({ type: "timed", periods: 2, minutes: 45, tiebreak: "extra_time_penalties", extraTimeMinutes: 15, extraTimePeriods: 2 });
    const basket = defaultPhaseFormats("basketball", drawPhases(4));
    expect(basket.poules).toEqual({ type: "timed", periods: 4, minutes: 10, tiebreak: "extra_time", extraTimeMinutes: 5 });
    // Option « Foot à 5 » : tirs au but directs en phase finale.
    expect(defaultPhaseFormats("football", drawPhases(4), 1).r2).toEqual({ type: "timed", periods: 1, minutes: 10, tiebreak: "penalties" });
  });
});

describe("types de tableau", () => {
  it("raquette : simple ou double ; collectif : équipe", () => {
    expect(drawKindsFor("padel")).toEqual(["single", "double"]);
    expect(drawKindsFor("football")).toEqual(["team"]);
    expect(defaultDrawKind("tennis")).toBe("double");
    expect(defaultDrawKind("rugby")).toBe("team");
    expect(participantNoun(fr, "double")).toBe("paires");
    expect(participantNoun(fr, "single", 1)).toBe("joueur");
    expect(participantNoun(fr, "team")).toBe("équipes");
  });
});

describe("poids et têtes de série", () => {
  it("double : somme des seeds, ou le seul renseigné, sinon aucun", () => {
    expect(teamWeight("double", { playerSeeds: [312, 455] })).toBe(767);
    expect(teamWeight("double", { playerSeeds: [null, 2210] })).toBe(2210);
    expect(teamWeight("double", { playerSeeds: [null, null] })).toBeNull();
  });

  it("simple : le seed du joueur", () => {
    expect(teamWeight("single", { playerSeeds: [640] })).toBe(640);
    expect(teamWeight("single", { playerSeeds: [null] })).toBeNull();
  });

  it("équipe : le seed de l'équipe, les seeds des joueurs sont ignorés", () => {
    expect(teamWeight("team", { seed: 3, playerSeeds: [1, 2] })).toBe(3);
    expect(teamWeight("team", { seed: null })).toBeNull();
  });

  it("classement : poids croissant, sans poids en fin dans l'ordre d'ajout", () => {
    const teams = [
      { id: "a", position: 1, weight: 767 },
      { id: "b", position: 2, weight: 2085 },
      { id: "c", position: 3, weight: null },
      { id: "d", position: 4, weight: 1342 },
      { id: "e", position: 5, weight: null },
      { id: "f", position: 6, weight: 767 },
    ];
    const ranked = rankTeams(teams);
    expect(ranked.map((t) => `${t.ts}:${t.id}`)).toEqual(["1:a", "2:f", "3:d", "4:b", "5:c", "6:e"]);
  });

  it("collectif : même tri avec le classement de l'équipe", () => {
    const ranked = rankTeams([
      { position: 1, weight: null, name: "FC Lac" },
      { position: 2, weight: 2, name: "AS Ville" },
      { position: 3, weight: 1, name: "US Mont" },
    ]);
    expect(ranked.map((t) => `TS${t.ts} ${t.name}`)).toEqual(["TS1 US Mont", "TS2 AS Ville", "TS3 FC Lac"]);
  });

  it("nom affiché", () => {
    expect(teamDisplayName(fr, { name: "FC Lac", players: [] })).toBe("FC Lac");
    expect(teamDisplayName(fr, { name: null, players: [{ full_name: "Léo Martin" }, { full_name: "Paul Roux" }] })).toBe(
      "Léo Martin / Paul Roux",
    );
  });

  it("saisie et affichage des seeds", () => {
    expect(parseSeed("1 250")).toBe(1250);
    expect(parseSeed("")).toBeNull();
    expect(parseSeed("12a")).toBeNaN();
    expect(formatNumber("fr", 1250)).toBe("1\u202f250");
    expect(formatNumber("en", 1250)).toBe("1,250");
    expect(formatNumber("de", 1250)).toBe("1.250");
    expect(parseSeed("1,250")).toBe(1250);
    expect(parseSeed("1.250")).toBe(1250);
    expect(parseSeed(formatNumber("fr", 12500))).toBe(12500);
    expect(formatNumber("fr", null)).toBe("—");
  });
});
