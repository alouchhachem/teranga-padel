import { describe, expect, it } from "vitest";
import {
  checkMenPair,
  checkWomenPair,
  computeRanking,
  matchPlayerByName,
  normalizePlayerName,
  pointsForPlacings,
  pointsForRank,
  pointsForTiedGroup,
  windowStart,
  womanAssimilatedRank,
} from "./index";

describe("barème 2026", () => {
  it("lit les colonnes selon le nombre de paires", () => {
    expect(pointsForRank("P500", 16, 1)).toBe(500);
    expect(pointsForRank("P500", 16, 2)).toBe(350);
    expect(pointsForRank("P250", 8, 2)).toBe(150);
    expect(pointsForRank("P100", 30, 4)).toBe(72);
    expect(pointsForRank("P50", 20, 20)).toBe(1);
  });
  it("applique la ligne « 32 & + » au-delà", () => {
    expect(pointsForRank("P100", 40, 40)).toBe(1);
    expect(pointsForRank("P250", 48, 35)).toBe(3);
  });
  it("refuse les cas hors barème", () => {
    expect(pointsForRank("P500", 8, 1)).toBeNull();
    expect(pointsForRank("P50", 3, 1)).toBeNull();
    expect(pointsForRank("P50", 10, 11)).toBeNull();
  });
  it("donne aux ex æquo les points de la place la plus basse du groupe", () => {
    // P100, 17-20 paires : perdants de quarts (5-8) → rang 8 = 40, groupe 9-12 → rang 12 = 23
    expect(pointsForTiedGroup("P100", 18, 5, 8)).toBe(40);
    expect(pointsForTiedGroup("P100", 18, 9, 12)).toBe(23);
    expect(pointsForTiedGroup("P100", 18, 9, 12, "highest-place")).toBe(35);
  });
  it("calcule un tableau final complet", () => {
    const placings = [
      { teamId: "a", fromRank: 1, toRank: 1 },
      { teamId: "b", fromRank: 2, toRank: 2 },
      { teamId: "c", fromRank: 3, toRank: 4 },
      { teamId: "d", fromRank: 3, toRank: 4 },
    ];
    expect(pointsForPlacings("P50", placings).map((p) => p.points)).toEqual([50, 30, 18, 18]);
  });
});

describe("classement glissant", () => {
  it("calcule le début de la fenêtre de 12 mois", () => {
    expect(windowStart("2026-11-24", 12)).toBe("2025-11-24");
    expect(windowStart("2028-02-29", 12)).toBe("2027-02-28");
  });
  it("garde les 7 meilleurs résultats des 12 derniers mois et fait sortir les anciens", () => {
    const results = [
      // Olympique du 17 au 23/11/2025 : sort à l'arrêté du 24/11/2026
      { playerId: "p1", tournamentId: "old", date: "2025-11-23", points: 500 },
      ...[100, 90, 80, 70, 60, 50, 40, 30].map((points, i) => ({ playerId: "p1", tournamentId: `t${i}`, date: "2026-06-01", points })),
      { playerId: "p2", tournamentId: "x", date: "2026-11-22", points: 490 },
      { playerId: "p3", tournamentId: "y", date: "2026-11-22", points: 490 },
    ];
    const ranking = computeRanking(["p1", "p2", "p3", "p4"], results, "2026-11-24");
    expect(ranking.map((r) => [r.playerId, r.rank, r.points])).toEqual([
      ["p1", 1, 490],
      ["p2", 1, 490],
      ["p3", 1, 490],
      ["p4", 4, 0],
    ]);
    expect(ranking[0]!.tournamentsPlayed).toBe(8);
    expect(ranking[0]!.countedTournamentIds).toHaveLength(7);
  });
});

describe("participation", () => {
  it("contrôle le poids et les restrictions d'élite messieurs", () => {
    expect(checkMenPair("P100", [40, 200]).issues).toEqual([{ code: "banned_top", playerIndex: 0, limit: 50 }]);
    expect(checkMenPair("P100", [60, 80]).issues).toEqual([{ code: "weight_too_low", weight: 140, min: 151 }]);
    expect(checkMenPair("P500", [60, 70]).issues).toEqual([{ code: "weight_too_high", weight: 130, max: 120 }]);
    expect(checkMenPair("P250", [30, 40]).issues).toEqual([]);
  });
  it("contrôle les paires dames", () => {
    expect(checkWomenPair("P500", [1, 2]).issues[0]!.code).toBe("category_closed_to_women");
    expect(checkWomenPair("P50", [25, 60]).issues).toHaveLength(1);
  });
  it("assimile les joueuses dans les tournois messieurs", () => {
    expect(womanAssimilatedRank("P250", 3, null)).toBe(150);
    expect(womanAssimilatedRank("P100", 2, 90)).toBe(90);
    expect(womanAssimilatedRank("P100", 12, null)).toBe(200);
    expect(womanAssimilatedRank("P500", 1, null)).toBeNull();
  });
});

describe("rattachement par nom", () => {
  const players = [
    { id: "1", fullName: "Célia Aboukhalil", linked: false },
    { id: "2", fullName: "Hachem Hachem", linked: false },
    { id: "3", fullName: "Hachem  Hachem", linked: false },
    { id: "4", fullName: "Omar Ka", linked: true },
  ];
  it("ignore accents, casse et espaces", () => {
    expect(normalizePlayerName("  CÉLIA   aboukhalil ")).toBe("celia aboukhalil");
    expect(matchPlayerByName("celia ABOUKHALIL", players)).toMatchObject({ status: "linked", player: { id: "1" } });
  });
  it("signale homonymes, fiches déjà prises et noms inconnus", () => {
    expect(matchPlayerByName("Hachem Hachem", players).status).toBe("ambiguous");
    expect(matchPlayerByName("Omar Ka", players).status).toBe("already_linked");
    expect(matchPlayerByName("Inconnu Total", players).status).toBe("not_found");
  });
});
