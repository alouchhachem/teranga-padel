import { standingRulesOf } from "./standing-rules";
import { describe, expect, it } from "vitest";
import type { BoardMatch, TournamentBoard } from "./board";
import {
  DEFAULT_DISPLAY_SETTINGS,
  bandDurationSeconds,
  courtsScroll,
  displayCourts,
  displayDay,
  displayPath,
  displayScreens,
  displaySettingsSchema,
  parseDisplaySettings,
  publicTournamentPath,
  qrCode,
  recentResults,
  resultView,
  rotationAt,
  rotationCycleSeconds,
  scoreColumns,
  standingsDraws,
  stepScreenSeconds,
  tickerContent,
  tournamentInitials,
  upcomingMatches,
  type DisplaySettings,
} from "./display";
import { i18nFr } from "./test-i18n";

const match = (id: string, extra: Partial<BoardMatch> = {}): BoardMatch => ({
  id,
  drawId: "d1",
  number: 1,
  phase: "poules",
  bracket: "main",
  poolId: "p1",
  round: 1,
  slot: 1,
  teamA: "t1",
  teamB: "t2",
  sourceA: null,
  sourceB: null,
  status: "scheduled",
  finish: null,
  winner: null,
  score: null,
  courtId: null,
  day: null,
  start: null,
  customDuration: null,
  startedAt: null,
  report: null,
  ...extra,
});

const board = (matches: BoardMatch[], courts = 6): TournamentBoard => ({
  tournament: { id: "t", name: "Open de padel du Lac", sport: "padel", startsOn: "2026-11-16", endsOn: "2026-11-18", playerScoreEntry: false },
  courts: Array.from({ length: courts }, (_, i) => ({ id: `c${i + 1}`, name: `Court ${i + 1}` })),
  days: ["2026-11-16", "2026-11-17", "2026-11-18"].map((day) => ({ day, first: 540, last: 1260 })),
  draws: [
    { id: "d1", name: "P500 Hommes", kind: "double", startsOn: "2026-11-16", endsOn: "2026-11-18", matchMinutes: 60, poolCount: 2, qualifiedCount: 4, points: standingRulesOf("padel", { win: 3, draw: 1, loss: 0 }, null), consolation: "none", formats: {}, consolationFormats: {} },
    { id: "d2", name: "P100 Femmes", kind: "double", startsOn: "2026-11-16", endsOn: "2026-11-18", matchMinutes: 60, poolCount: 0, qualifiedCount: 4, points: standingRulesOf("padel", { win: 3, draw: 1, loss: 0 }, null), consolation: "none", formats: {}, consolationFormats: {} },
    { id: "d3", name: "P250 Mixte", kind: "double", startsOn: "2026-11-16", endsOn: "2026-11-18", matchMinutes: 60, poolCount: 1, qualifiedCount: 2, points: standingRulesOf("padel", { win: 3, draw: 1, loss: 0 }, null), consolation: "none", formats: {}, consolationFormats: {} },
  ],
  pools: [
    { id: "p1", drawId: "d1", position: 1, teamIds: ["t1", "t2"] },
    { id: "p2", drawId: "d1", position: 2, teamIds: ["t3", "t4"] },
    { id: "p3", drawId: "d3", position: 1, teamIds: [] },
  ],
  teams: [
    { id: "t1", drawId: "d1", name: null, players: [{ fullName: "Paul Martin" }, { fullName: "Léo Roux" }], ts: 1, registeredBy: null },
    { id: "t2", drawId: "d1", name: null, players: [{ fullName: "Hugo Leroy" }, { fullName: "Tom Dumas" }], ts: 2, registeredBy: null },
  ],
  matches,
});

const settings = (extra: Partial<DisplaySettings> = {}): DisplaySettings => ({ ...DEFAULT_DISPLAY_SETTINGS, ...extra });

describe("réglages de l'affichage", () => {
  it("valeurs par défaut pour un jsonb vide ou invalide", () => {
    expect(parseDisplaySettings({})).toEqual(DEFAULT_DISPLAY_SETTINGS);
    expect(parseDisplaySettings(null)).toEqual(DEFAULT_DISPLAY_SETTINGS);
    expect(DEFAULT_DISPLAY_SETTINGS.theme).toBe("stade");
    expect(DEFAULT_DISPLAY_SETTINGS.screens).toEqual({ courts: true, standings: true, schedule: false, results: false, predictions: false, partners: true, poster: false });
  });

  it("garde les valeurs valides et remplace chaque valeur invalide", () => {
    const parsed = parseDisplaySettings({ screens: { courts: false, poster: true, schedule: "oui" }, screenSeconds: 3, theme: "bordeaux", scrollSpeed: "fast", announcement: "  Buvette ouverte  " });
    expect(parsed.screens).toEqual({ courts: false, standings: true, schedule: false, results: false, predictions: false, partners: true, poster: true });
    expect(parsed.screenSeconds).toBe(20);
    expect(parsed.theme).toBe("bordeaux");
    expect(parsed.scrollSpeed).toBe("fast");
    expect(parsed.announcement).toBe("Buvette ouverte");
  });

  it("schéma d'enregistrement : annonce limitée, durée bornée", () => {
    expect(displaySettingsSchema.safeParse(DEFAULT_DISPLAY_SETTINGS).success).toBe(true);
    expect(displaySettingsSchema.safeParse({ ...DEFAULT_DISPLAY_SETTINGS, announcement: "x".repeat(281) }).success).toBe(false);
    expect(displaySettingsSchema.safeParse({ ...DEFAULT_DISPLAY_SETTINGS, screenSeconds: 200 }).success).toBe(false);
    expect(displaySettingsSchema.safeParse({ ...DEFAULT_DISPLAY_SETTINGS, theme: "rose" }).success).toBe(false);
  });

  it("durée : pas de 5 s entre 5 et 120 s", () => {
    expect(stepScreenSeconds(20, 1)).toBe(25);
    expect(stepScreenSeconds(5, -1)).toBe(5);
    expect(stepScreenSeconds(120, 1)).toBe(120);
    expect(stepScreenSeconds(22, -1)).toBe(15);
  });
});

describe("rotation des écrans", () => {
  const b = board([]);

  it("ordre fixe, un écran Classements par tableau avec des poules", () => {
    const all = settings({ screens: { courts: true, standings: true, schedule: true, results: true, predictions: true, partners: true, poster: true } });
    expect(displayScreens(all, b)).toEqual([
      { kind: "courts" },
      { kind: "standings", drawId: "d1" },
      { kind: "standings", drawId: "d3" },
      { kind: "schedule" },
      { kind: "results" },
      { kind: "poster" },
    ]);
    // Top 5 des pronostiqueurs : un écran par tableau ouvert aux pronostics, avant l'affiche.
    expect(displayScreens(all, b, ["d1"]).map((s) => s.kind)).toEqual(["courts", "standings", "standings", "schedule", "results", "predictions", "poster"]);
    expect(displayScreens(all, b, ["d1"])[5]).toEqual({ kind: "predictions", drawId: "d1" });
    // Partenaires : seulement s'il y a des sponsors, avant l'affiche.
    expect(displayScreens(all, b, [], 3).map((s) => s.kind)).toEqual(["courts", "standings", "standings", "schedule", "results", "partners", "poster"]);
    const off = settings({ screens: { ...all.screens, partners: false } });
    expect(displayScreens(off, b, [], 3).map((s) => s.kind)).not.toContain("partners");
    expect(parseDisplaySettings({}).screens.partners).toBe(true);
    expect(parseDisplaySettings({ screens: { partners: false } }).screens).toMatchObject({ courts: true, partners: false });
  });

  it("tableaux choisis seulement (un tableau sans poule est ignoré)", () => {
    expect(standingsDraws(b, { standingsDrawIds: ["d3", "d2"] })).toEqual(["d3"]);
    expect(standingsDraws(b, { standingsDrawIds: null })).toEqual(["d1", "d3"]);
    expect(standingsDraws(b, { standingsDrawIds: [] })).toEqual([]);
  });

  it("aucun écran utilisable : l'écran Terrains seul", () => {
    const none = settings({ screens: { courts: false, standings: true, schedule: false, results: false, predictions: false, partners: true, poster: false }, standingsDrawIds: [] });
    expect(displayScreens(none, b)).toEqual([{ kind: "courts" }]);
  });

  it("suit l'horloge : même écran partout, délai jusqu'au suivant", () => {
    expect(rotationAt(3, 20, 0)).toEqual({ index: 0, nextInMs: 20_000 });
    expect(rotationAt(3, 20, 25_000)).toEqual({ index: 1, nextInMs: 15_000 });
    expect(rotationAt(3, 20, 61_000)).toEqual({ index: 0, nextInMs: 19_000 });
    expect(rotationCycleSeconds(3, 20)).toBe(60);
  });

  it("un seul écran : pas de rotation", () => {
    expect(rotationAt(1, 20, 123_456)).toEqual({ index: 0, nextInMs: null });
  });
});

describe("terrains", () => {
  const day = "2026-11-17";
  const matches = [
    match("m1", { courtId: "c1", day, start: 540, status: "finished", winner: "t1" }),
    match("m2", { courtId: "c1", day, start: 1080 }),
    match("m3", { courtId: "c3", day, start: 600, status: "in_progress" }),
    match("m4", { courtId: "c2", day: "2026-11-18", start: 540 }),
    match("m5", { courtId: "c5", day, start: 660, status: "in_progress" }),
    match("m6", { courtId: "c4", day, start: 1020 }),
    match("m7", { courtId: "c4", day, start: 960 }),
  ];
  const b = board(matches);

  it("terrains en direct d'abord, puis prochain match ou libre, dans l'ordre des terrains", () => {
    const cards = displayCourts(b, day);
    expect(cards.map((c) => [c.courtId, c.state, c.match?.id ?? null])).toEqual([
      ["c3", "live", "m3"],
      ["c5", "live", "m5"],
      ["c1", "next", "m2"],
      ["c2", "free", null],
      ["c4", "next", "m7"],
      ["c6", "free", null],
    ]);
  });

  it("défilement au-delà de 4 terrains, grille fixe sinon", () => {
    expect(courtsScroll(3)).toBe(false);
    expect(courtsScroll(4)).toBe(false);
    expect(courtsScroll(5)).toBe(true);
    expect(courtsScroll(12)).toBe(true);
  });

  it("durée d'un tour de bande selon la vitesse", () => {
    expect(bandDurationSeconds(6, 20, "normal")).toBe(24);
    expect(bandDurationSeconds(6, 20, "slow")).toBe(40);
    expect(bandDurationSeconds(6, 20, "fast")).toBe(15);
    expect(bandDurationSeconds(1, 20, "fast")).toBe(10);
  });

  it("jour affiché : aujourd'hui pendant le tournoi, sinon le prochain jour, sinon le dernier", () => {
    expect(displayDay(b, "2026-11-17")).toBe("2026-11-17");
    expect(displayDay(b, "2026-11-01")).toBe("2026-11-16");
    expect(displayDay(b, "2026-12-01")).toBe("2026-11-18");
  });
});

describe("programme et résultats", () => {
  const day = "2026-11-17";
  const b = board([
    match("a", { courtId: "c2", day, start: 600, number: 1 }),
    match("b", { courtId: "c1", day, start: 600, number: 2 }),
    match("c", { courtId: "c1", day: "2026-11-16", start: 600, number: 3 }),
    match("d", { courtId: "c1", day: "2026-11-18", start: 540, number: 4 }),
    match("e", { courtId: "c1", day, start: 700, status: "in_progress", number: 5 }),
    match("f", { day: null, start: null, number: 6 }),
    match("r1", { courtId: "c1", day: "2026-11-16", start: 540, status: "finished", winner: "t2", score: { kind: "sets", sets: [[4, 6], [3, 6]] }, finish: "played", number: 7 }),
    match("r2", { courtId: "c1", day, start: 540, status: "finished", winner: "t1", score: { kind: "sets", sets: [[6, 4], [7, 5]] }, finish: "played", number: 8 }),
    match("r3", { status: "finished", winner: "t1", finish: "walkover", number: 9 }),
  ]);

  it("prochains matchs : pas commencés, jour affiché puis suivants, par heure puis terrain", () => {
    expect(upcomingMatches(b, day).map((m) => m.id)).toEqual(["b", "a", "d"]);
    expect(upcomingMatches(b, null)).toEqual([]);
  });

  it("derniers résultats : du plus récent au plus ancien, non planifiés à la fin", () => {
    expect(recentResults(b).map((m) => m.id)).toEqual(["r2", "r1", "r3"]);
  });

  it("résultat vu du vainqueur", () => {
    const name = (id: string | null) => (id === "t1" ? "Martin / Roux" : "Leroy / Dumas");
    const r1 = resultView(i18nFr, b, b.matches.find((m) => m.id === "r1")!, name);
    expect(r1).toMatchObject({ winner: "Leroy / Dumas", loser: "Martin / Roux", score: "6-4 · 6-3", drawn: false });
    const wo = resultView(i18nFr, b, b.matches.find((m) => m.id === "r3")!, name);
    expect(wo).toMatchObject({ winner: "Martin / Roux", score: "", finish: "walkover" });
  });

  it("bandeau : en direct et derniers résultats seulement si l'option est cochée", () => {
    const on = tickerContent(b, { announcement: " Buvette ", tickerResults: true }, 2);
    expect(on.live.map((m) => m.id)).toEqual(["e"]);
    expect(on.results.map((m) => m.id)).toEqual(["r2", "r1"]);
    expect(on.announcement).toBe("Buvette");
    const off = tickerContent(b, { announcement: "", tickerResults: false });
    expect(off).toEqual({ live: [], results: [], announcement: "" });
  });
});

describe("score en direct (emplacement du lot 5)", () => {
  it("colonnes de jeux, buts, points du jeu", () => {
    expect(scoreColumns(null)).toEqual({ a: [], b: [] });
    expect(scoreColumns({ kind: "sets", sets: [[6, 3], [3, 2]] }, ["30", "15"])).toEqual({ a: ["6", "3", "30"], b: ["3", "2", "15"] });
    expect(scoreColumns({ kind: "goals", a: 2, b: 1 })).toEqual({ a: ["2"], b: ["1"] });
  });
});

describe("en-tête et adresses", () => {
  it("initiales sans les petits mots", () => {
    expect(tournamentInitials("Open de padel du Lac")).toBe("OPL");
    expect(tournamentInitials("Tournoi des Jeunes du Lac")).toBe("TJL");
    expect(tournamentInitials("U11")).toBe("U");
    expect(tournamentInitials("de la")).toBe("DL");
  });

  it("chemins publics", () => {
    expect(publicTournamentPath("abc123")).toBe("/t/abc123");
    expect(displayPath("abc123")).toBe("/t/abc123/ecran");
  });

  it("QR code : carré de modules, chemin SVG non vide, stable", () => {
    const qr = qrCode("https://tournaone.com/t/7d3beaacc4");
    expect(qr.size).toBeGreaterThanOrEqual(21);
    expect((qr.size - 17) % 4).toBe(0);
    expect(qr.path).toMatch(/^M0 0h7v1h-7z/);
    expect(qrCode("https://tournaone.com/t/7d3beaacc4")).toEqual(qr);
  });
});
