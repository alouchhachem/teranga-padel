import { standingRulesOf } from "./standing-rules";
import { describe, expect, it } from "vitest";
import type { BoardMatch, TournamentBoard } from "./board";
import {
  DEFAULT_PUBLIC_PAGE,
  calendarFileName,
  contactLink,
  dayProgramme,
  defaultProgrammeDay,
  directionsUrl,
  drawProgress,
  drawStage,
  icsDate,
  icsEscape,
  icsFold,
  liveMatches,
  myTeamSummaries,
  needsLiveRefresh,
  parsePublicPage,
  programmeDays,
  publicPageSchema,
  publicSlugSchema,
  publicTabs,
  slugFromText,
  teamCalendar,
} from "./public-page";
import { i18nFr, testI18n } from "./test-i18n";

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

const board = (matches: BoardMatch[]): TournamentBoard => ({
  tournament: { id: "t", name: "Open de padel du Lac", sport: "padel", startsOn: "2026-11-16", endsOn: "2026-11-18", playerScoreEntry: false },
  courts: [
    { id: "c1", name: "Court 1" },
    { id: "c2", name: "Court 2" },
    { id: "c3", name: "Central" },
  ],
  days: ["2026-11-16", "2026-11-17", "2026-11-18"].map((day) => ({ day, first: 540, last: 1260 })),
  draws: [
    { id: "d1", name: "P500 Hommes", kind: "double", startsOn: "2026-11-16", endsOn: "2026-11-18", matchMinutes: 60, poolCount: 1, qualifiedCount: 2, points: standingRulesOf("padel", { win: 3, draw: 0, loss: 0 }, null), consolation: "none", formats: {}, consolationFormats: {} },
  ],
  pools: [{ id: "p1", drawId: "d1", position: 1, teamIds: ["t1", "t2", "t3"] }],
  teams: [
    { id: "t1", drawId: "d1", name: null, players: [{ fullName: "Paul Martin" }, { fullName: "Léo Roux" }], ts: 1, registeredBy: "u1" },
    { id: "t2", drawId: "d1", name: null, players: [{ fullName: "Hugo Leroy" }, { fullName: "Tom Dumas" }], ts: 2, registeredBy: null },
    { id: "t3", drawId: "d1", name: null, players: [{ fullName: "Ali Sy" }, { fullName: "Moussa Diop" }], ts: 3, registeredBy: null },
  ],
  matches,
});

describe("réglages de la page publique", () => {
  it("valeurs par défaut pour un jsonb vide ou invalide", () => {
    expect(parsePublicPage({})).toEqual(DEFAULT_PUBLIC_PAGE);
    expect(parsePublicPage(null)).toEqual(DEFAULT_PUBLIC_PAGE);
    expect(parsePublicPage({ theme: "rose", sections: { teams: "oui" }, description: 3 })).toEqual(DEFAULT_PUBLIC_PAGE);
  });

  it("garde les valeurs valides et complète les sections", () => {
    const page = parsePublicPage({ theme: "petrole", description: " Au bord du lac ", sections: { teams: false } });
    expect(page.theme).toBe("petrole");
    expect(page.description).toBe("Au bord du lac");
    expect(page.sections).toEqual({ ...DEFAULT_PUBLIC_PAGE.sections, teams: false });
  });

  it("schéma : longueur de la présentation et thème", () => {
    expect(publicPageSchema.safeParse({ ...DEFAULT_PUBLIC_PAGE, description: "x".repeat(1001) }).success).toBe(false);
    expect(publicPageSchema.safeParse({ ...DEFAULT_PUBLIC_PAGE, theme: "bordeaux" }).success).toBe(true);
    expect(publicPageSchema.safeParse({ ...DEFAULT_PUBLIC_PAGE, theme: "rose" }).success).toBe(false);
  });

  it("onglets selon les sections (Infos au minimum)", () => {
    expect(publicTabs(DEFAULT_PUBLIC_PAGE)).toEqual(["programme", "draws", "teams", "infos"]);
    expect(publicTabs({ sections: { programme: false, results: true, draws: false, teams: false, infos: false } })).toEqual(["programme"]);
    expect(publicTabs({ sections: { programme: false, results: false, draws: false, teams: false, infos: false } })).toEqual(["infos"]);
    expect(publicTabs(DEFAULT_PUBLIC_PAGE, { predictions: true })).toEqual(["programme", "draws", "predictions", "teams", "infos"]);
  });

  it("adresse de la page", () => {
    expect(slugFromText("Open du Lac — Été 2026 !")).toBe("open-du-lac-ete-2026-");
    expect(publicSlugSchema.safeParse(" Open-du-Lac ").data).toBe("open-du-lac");
    expect(publicSlugSchema.safeParse("lac").success).toBe(false);
    expect(publicSlugSchema.safeParse("open du lac").success).toBe(false);
  });

  it("contact : e-mail, téléphone, site ou texte", () => {
    expect(contactLink("contact@club.fr")).toEqual({ kind: "email", href: "mailto:contact@club.fr", label: "contact@club.fr" });
    expect(contactLink("+33 6 12 34 56 78")).toEqual({ kind: "phone", href: "tel:+33612345678", label: "+33 6 12 34 56 78" });
    expect(contactLink("www.padel-lac.fr")?.href).toBe("https://www.padel-lac.fr");
    expect(contactLink("https://padel-lac.fr/")).toEqual({ kind: "url", href: "https://padel-lac.fr/", label: "padel-lac.fr" });
    expect(contactLink("Accueil du club")).toEqual({ kind: "text", href: null, label: "Accueil du club" });
    expect(contactLink("  ")).toBeNull();
  });

  it("itinéraire : lieu, adresse et ville", () => {
    expect(directionsUrl(["Padel Club du Lac", "", "Annecy"])).toBe("https://www.google.com/maps/search/?api=1&query=Padel%20Club%20du%20Lac%2C%20Annecy");
  });
});

describe("programme du jour", () => {
  const b = board([
    match("m1", { day: "2026-11-17", start: 600, courtId: "c2", status: "finished", winner: "t1", score: { kind: "sets", sets: [[9, 3]] } }),
    match("m2", { day: "2026-11-17", start: 600, courtId: "c1", status: "finished", winner: "t2", score: { kind: "sets", sets: [[9, 7]] } }),
    match("m3", { day: "2026-11-17", start: 840, courtId: "c1", status: "in_progress" }),
    match("m4", { day: "2026-11-17", start: 960, courtId: "c3" }),
    match("m5", { day: "2026-11-18", start: 540, courtId: "c1", status: "in_progress" }),
    match("m6", { day: "2026-11-17", start: 990, courtId: "c2", status: "cancelled" }),
    match("m7"),
  ]);

  it("jours avec des matchs, jour par défaut", () => {
    expect(programmeDays(b)).toEqual(["2026-11-17", "2026-11-18"]);
    expect(defaultProgrammeDay(programmeDays(b), "2026-11-17")).toBe("2026-11-17");
    expect(defaultProgrammeDay(programmeDays(b), "2026-11-10")).toBe("2026-11-17");
    expect(defaultProgrammeDay(programmeDays(b), "2026-11-19")).toBe("2026-11-18");
    expect(defaultProgrammeDay([], "2026-11-19")).toBeNull();
  });

  it("en direct en tête, puis à venir et résultats ; annulés exclus", () => {
    const p = dayProgramme(b, "2026-11-17");
    expect(p.live.map((m) => m.id)).toEqual(["m3"]);
    expect(p.upcoming.map((m) => m.id)).toEqual(["m4"]);
    // Résultats : du plus récent au plus ancien, puis par terrain.
    expect(p.results.map((m) => m.id)).toEqual(["m2", "m1"]);
    expect(p.all.map((m) => m.id)).toEqual(["m2", "m1", "m3", "m4"]);
  });

  it("le jour par défaut montre tous les matchs en direct", () => {
    expect(dayProgramme(b, "2026-11-17", { allLive: true }).live.map((m) => m.id)).toEqual(["m3", "m5"]);
    expect(liveMatches(b).map((m) => m.id)).toEqual(["m3", "m5"]);
    expect(dayProgramme(b, null).all).toEqual([]);
  });

  it("relecture automatique : direct, ou matchs prévus aujourd'hui", () => {
    expect(needsLiveRefresh(b, "2026-11-20")).toBe(true);
    const calm = board([match("a", { day: "2026-11-17", start: 600, status: "finished" }), match("b", { day: "2026-11-18", start: 600 })]);
    expect(needsLiveRefresh(calm, "2026-11-17")).toBe(false);
    expect(needsLiveRefresh(calm, "2026-11-18")).toBe(true);
  });
});

describe("avancement des tableaux", () => {
  const base = { poolCount: 2, matchesTotal: 10, matchesDone: 0, knockoutStarted: false, finished: false };
  it("étapes", () => {
    expect(drawStage(base)).toBe("upcoming");
    expect(drawStage({ ...base, matchesDone: 3 })).toBe("pools");
    expect(drawStage({ ...base, poolCount: 0, matchesDone: 1 })).toBe("knockout");
    expect(drawStage({ ...base, matchesDone: 8, knockoutStarted: true })).toBe("knockout");
    expect(drawStage({ ...base, matchesDone: 10, knockoutStarted: true, finished: true })).toBe("finished");
  });
  it("part des matchs joués", () => {
    expect(drawProgress({ matchesTotal: 0, matchesDone: 0 })).toBe(0);
    expect(drawProgress({ matchesTotal: 8, matchesDone: 2 })).toBe(0.25);
  });
});

describe("Mes matchs", () => {
  const b = board([
    match("p1", { number: 1, day: "2026-11-16", start: 600, courtId: "c1", status: "finished", winner: "t1", score: { kind: "sets", sets: [[9, 3]] } }),
    match("p2", { number: 2, teamA: "t3", teamB: "t1", day: "2026-11-16", start: 720, courtId: "c2", status: "finished", winner: "t1", score: { kind: "sets", sets: [[5, 9]] } }),
    match("p3", { number: 3, teamA: "t2", teamB: "t3", day: "2026-11-16", start: 780, courtId: "c2", status: "finished", winner: "t2", score: { kind: "sets", sets: [[9, 4]] } }),
    match("f1", {
      number: 4,
      poolId: null,
      phase: "r2",
      teamA: "t1",
      teamB: null,
      sourceA: { type: "pool_rank", pool: 1, rank: 1 },
      sourceB: { type: "pool_rank", pool: 1, rank: 2 },
      day: "2026-11-17",
      start: 1080,
      courtId: "c3",
    }),
  ]);

  it("visiteur sans compte ou sans équipe : rien", () => {
    expect(myTeamSummaries(i18nFr, b, null, "2026-11-17")).toEqual([]);
    expect(myTeamSummaries(i18nFr, b, "u2", "2026-11-17")).toEqual([]);
  });

  it("équipe du visiteur : prochain match (place à venir) et parcours", () => {
    const [mine] = myTeamSummaries(i18nFr, b, "u1", "2026-11-17");
    expect(mine.teamName).toBe("Martin / Roux");
    expect(mine.drawName).toBe("P500 Hommes");
    expect(mine.live).toBeNull();
    expect(mine.upcoming).toHaveLength(1);
    expect(mine.upcoming[0].match.id).toBe("f1");
    expect(mine.upcoming[0].opponentKnown).toBe(false);
    expect(mine.upcoming[0].opponent).toBe("2e poule A");
    expect(mine.upcoming[0].stage).toBe("Finale");
    expect(mine.journey[0].label).toBe("Poule A");
    expect(mine.journey.at(-1)?.done).toBe(false);
    expect(mine.champion).toBe(false);
  });

  it("vainqueur du tableau", () => {
    const won = board([...b.matches.filter((x) => x.id !== "f1"), { ...b.matches[3], teamB: "t2", status: "finished", winner: "t1", score: { kind: "sets", sets: [[6, 4], [6, 4]] } }]);
    expect(myTeamSummaries(i18nFr, won, "u1", "2026-11-18")[0].champion).toBe(true);
  });
});

describe("agenda (.ics)", () => {
  it("échappement et repli des lignes", () => {
    expect(icsEscape("Court 1, Central; a\\b\nfin")).toBe("Court 1\\, Central\\; a\\\\b\\nfin");
    const folded = icsFold(`DESCRIPTION:${"é".repeat(60)}`);
    for (const line of folded.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").slice(1).every((l) => l.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(`DESCRIPTION:${"é".repeat(60)}`);
    expect(icsDate("2026-11-17T12:50:00.000Z")).toBe("20261117T125000Z");
  });

  it("un événement par match planifié de l'équipe, à l'heure du tournoi", () => {
    const b = board([
      match("m1", { day: "2026-11-17", start: 830, courtId: "c1", customDuration: 80 }),
      match("m2", { teamA: "t2", teamB: "t3", day: "2026-11-17", start: 900, courtId: "c2" }),
      match("m3", { teamA: "t3", teamB: "t1" }),
      match("m4", { teamA: "t1", teamB: "t3", day: "2026-11-18", start: 540, courtId: "c3", status: "cancelled" }),
    ]);
    const ics = teamCalendar(i18nFr, b, ["t1"], { url: "https://tournaone.com/t/open-du-lac", venue: "Padel Club du Lac", city: "Annecy", now: new Date("2026-11-16T08:00:00Z") }).replace(/\r\n /g, "");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    // 13:50 à Paris (UTC+1 en novembre) → 12:50 UTC ; 80 minutes.
    expect(ics).toContain("DTSTART:20261117T135000Z");
    expect(ics).toContain("DTEND:20261117T151000Z");
    expect(ics).toContain("UID:m1@tournaone.com");
    expect(ics).toContain("SUMMARY:Martin / Roux – Leroy / Dumas");
    expect(ics).toContain("LOCATION:Court 1 · Padel Club du Lac\\, Annecy");
    expect(ics).toContain("X-WR-CALNAME:Open de padel du Lac · mes matchs");
    expect(ics).toContain("DESCRIPTION:Open de padel du Lac · P500 Hommes · Poule A\\nhttps://tournaone.com/t/open-du-lac");
  });

  it("la séquence augmente à chaque téléchargement (mise à jour des horaires)", () => {
    const b = board([match("m1", { day: "2026-11-17", start: 830, courtId: "c1" })]);
    const seq = (now: string) => Number(/SEQUENCE:(\d+)/.exec(teamCalendar(i18nFr, b, ["t1"], { url: "u", venue: "v", city: "c", now: new Date(now) }))?.[1]);
    expect(seq("2026-11-17T10:00:00Z")).toBeGreaterThan(seq("2026-11-16T10:00:00Z"));
  });

  it("dans la langue du visiteur", () => {
    const b = board([match("m1", { day: "2026-11-17", start: 830, courtId: "c1" })]);
    const ics = teamCalendar(testI18n("en"), b, ["t1"], { url: "u", venue: "v", city: "c", now: new Date() });
    expect(ics).toContain("X-WR-CALNAME:Open de padel du Lac · my matches");
    expect(ics).toContain("Group A");
  });

  it("nom du fichier", () => {
    expect(calendarFileName("Open de padel du Lac")).toBe("open-de-padel-du-lac.ics");
    expect(calendarFileName("!!!")).toBe("tournaone.ics");
  });
});
