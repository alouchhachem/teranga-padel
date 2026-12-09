import { standingRulesOf } from "./standing-rules";
import { describe, expect, it } from "vitest";
import type { BoardMatch, BoardTeam, TournamentBoard } from "./board";
import {
  canShareMatch,
  canSharePalmares,
  defaultShareTheme,
  formatPlayedMinutes,
  matchPlayedMinutes,
  palmaresContent,
  resultContent,
  shareColors,
  shareContent,
  shareDateRange,
  shareFileName,
  shareKinds,
  shareLink,
  shareSponsors,
  teamJourney,
  viewerTeam,
  type ShareKind,
} from "./share";
import { coverCrop, fitText, photoTargetSize, shareScene, textWidth, wrapText, type SceneNode } from "./share-layout";
import { SHARE_FORMATS, SHARE_SIZES } from "./share";
import { THEME_IDS } from "./brand";
import type { Sponsor } from "./sponsors";
import { i18nFr, testI18n } from "./test-i18n";

const m = (id: string, extra: Partial<BoardMatch> = {}): BoardMatch => ({
  id,
  drawId: "d1",
  number: 1,
  phase: "poules",
  bracket: "main",
  poolId: "p1",
  round: 1,
  slot: 1,
  teamA: null,
  teamB: null,
  sourceA: null,
  sourceB: null,
  status: "finished",
  finish: "played",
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

const team = (id: string, players: string[], ts: number, extra: Partial<BoardTeam> = {}): BoardTeam => ({
  id,
  drawId: "d1",
  name: null,
  players: players.map((fullName) => ({ fullName })),
  ts,
  registeredBy: null,
  ...extra,
});

const sets = (...s: [number, number][]) => ({ kind: "sets" as const, sets: s });

/** P500 Hommes : poule A (4 équipes) jouée, quart gagné par Lambert / Roche, demi à venir aujourd'hui 18:30 sur le Central. */
function padel(extra: { final?: Partial<BoardMatch>; consolationFinal?: Partial<BoardMatch> } = {}): TournamentBoard {
  const matches: BoardMatch[] = [
    m("p1", { teamA: "lr", teamB: "hm", winner: "lr", score: sets([6, 2], [6, 3]) }),
    m("p2", { teamA: "lr", teamB: "fl", winner: "lr", score: sets([6, 4], [6, 4]) }),
    m("p3", { teamA: "lr", teamB: "rm", winner: "lr", score: sets([7, 5], [6, 4]) }),
    m("p4", { teamA: "hm", teamB: "fl", winner: "hm", score: sets([6, 1], [6, 1]) }),
    m("p5", { teamA: "hm", teamB: "rm", winner: "rm", score: sets([6, 3], [6, 3]) }),
    m("p6", { teamA: "fl", teamB: "rm", winner: "rm", score: sets([6, 3], [6, 3]) }),
    m("qf", {
      poolId: null,
      phase: "r8",
      slot: 2,
      teamA: "lr",
      teamB: "hm",
      winner: "lr",
      score: { kind: "sets", sets: [[6, 3], [7, 6]] },
      courtId: "c1",
      day: "2026-11-17",
      start: 600,
      startedAt: "2026-11-17T09:00:00Z",
      scoredAt: "2026-11-17T10:32:00Z",
    }),
    m("sf", { poolId: null, phase: "r4", slot: 1, teamA: "lr", teamB: null, status: "scheduled", finish: null, courtId: "c2", day: "2026-11-17", start: 1110 }),
    m("f", { poolId: null, phase: "r2", slot: 1, status: "scheduled", finish: null, ...extra.final }),
    m("cf", { poolId: null, phase: "r2", slot: 1, bracket: "consolation", status: "scheduled", finish: null, ...extra.consolationFinal }),
  ];
  return {
    tournament: { id: "t", name: "Open de padel du Lac", sport: "padel", startsOn: "2026-11-09", endsOn: "2026-11-22", playerScoreEntry: false },
    courts: [
      { id: "c1", name: "Court 1" },
      { id: "c2", name: "Central" },
    ],
    days: [{ day: "2026-11-17", first: 540, last: 1260 }],
    draws: [
      { id: "d1", name: "P500 Hommes", kind: "double", startsOn: "2026-11-17", endsOn: "2026-11-18", matchMinutes: 90, poolCount: 1, qualifiedCount: 4, points: standingRulesOf("padel", { win: 3, draw: 1, loss: 0 }, null), consolation: "first_round_losers", formats: {}, consolationFormats: {} },
    ],
    pools: [{ id: "p1", drawId: "d1", position: 1, teamIds: ["lr", "hm", "fl", "rm"] }],
    teams: [
      team("lr", ["Paul Lambert", "Hugo Roche"], 1, { registeredBy: "joueur" }),
      team("hm", ["Karim Haddad", "Yanis Morel"], 6),
      team("fl", ["Théo Faure", "Max Leclerc"], 3),
      team("rm", ["Luis Ruiz", "Noé Marchand"], 2),
    ],
    matches,
  };
}

/** U13 football : finale aux tirs au but, consolante gagnée par FC Poisy. */
function football(): TournamentBoard {
  return {
    tournament: { id: "t2", name: "Tournoi des Jeunes du Lac", sport: "football", startsOn: "2026-12-05", endsOn: "2026-12-06", playerScoreEntry: false },
    courts: [{ id: "s1", name: "Terrain A" }],
    days: [],
    draws: [
      { id: "d1", name: "U13", kind: "team", startsOn: "2026-12-05", endsOn: "2026-12-06", matchMinutes: 30, poolCount: 1, qualifiedCount: 2, points: standingRulesOf("padel", { win: 3, draw: 1, loss: 0 }, null), consolation: "non_qualified", formats: {}, consolationFormats: {} },
    ],
    pools: [{ id: "p1", drawId: "d1", position: 1, teamIds: ["lac", "sev", "poi"] }],
    teams: [
      { id: "lac", drawId: "d1", name: "FC du Lac", players: [], ts: 1, registeredBy: null },
      { id: "sev", drawId: "d1", name: "AS Sévrier", players: [], ts: 2, registeredBy: "joueur" },
      { id: "poi", drawId: "d1", name: "Association Sportive Olympique de Poisy-Sillingy Football Club", players: [], ts: 3, registeredBy: null },
    ],
    matches: [
      m("g1", { teamA: "lac", teamB: "sev", winner: null, score: { kind: "goals", a: 2, b: 2 } }),
      m("g2", { teamA: "lac", teamB: "poi", winner: "lac", score: { kind: "goals", a: 3, b: 0 } }),
      m("g3", { teamA: "sev", teamB: "poi", winner: "sev", finish: "walkover", score: null }),
      m("fin", { poolId: null, phase: "r2", teamA: "lac", teamB: "sev", winner: "lac", score: { kind: "goals", a: 1, b: 1, shootout: [5, 4] }, courtId: "s1", day: "2026-12-06", start: 960 }),
      m("cons", { poolId: null, phase: "r2", bracket: "consolation", teamA: "poi", teamB: "lac", winner: "poi", score: { kind: "goals", a: 1, b: 0 } }),
    ],
  };
}

const tournament = { publicSlug: "open-du-lac", city: "Annecy" };
const today = "2026-11-17";

describe("couleurs et adresse", () => {
  it("thème du tournoi s'il est valide, sinon Vert stade", () => {
    expect(defaultShareTheme("bordeaux")).toBe("bordeaux");
    expect(defaultShareTheme(null)).toBe("stade");
    expect(defaultShareTheme("visitor")).toBe("stade");
  });
  it("couleurs des 4 thèmes", () => {
    for (const id of THEME_IDS) {
      const c = shareColors(id);
      expect(c.accent).toMatch(/^#/);
      expect(c.background).toMatch(/^#/);
    }
    expect(shareColors("craie").dark).toBe(false);
    expect(shareColors("stade").textMuted).toBe("rgba(242, 244, 238, 0.72)");
  });
  it("lien du tournoi sans https://", () => {
    expect(shareLink("open-du-lac")).toBe("tournaone.com/t/open-du-lac");
    expect(shareLink("abc", "https://exemple.fr/")).toBe("exemple.fr/t/abc");
  });
  it("nom de fichier", () => {
    expect(shareFileName("Open de padel du Lac", "result", "story")).toBe("open-de-padel-du-lac-result-story.png");
    expect(shareFileName("Été 2026 !", "palmares", "square")).toBe("ete-2026-palmares-square.png");
  });
});

describe("droits de partage", () => {
  const board = padel({ final: { teamA: "lr", teamB: "rm", winner: "lr", status: "finished", finish: "played", score: sets([6, 4], [3, 6], [10, 7]) } });
  const qf = board.matches.find((x) => x.id === "qf")!;
  const sf = board.matches.find((x) => x.id === "sf")!;
  it("organisation : tout match terminé", () => {
    expect(canShareMatch(board, qf, { role: "referee", userId: "x" })).toBe(true);
    expect(canShareMatch(board, sf, { role: "organizer", userId: "x" })).toBe(false);
  });
  it("joueur : seulement les matchs et le tableau de son équipe", () => {
    expect(canShareMatch(board, qf, { role: null, userId: "joueur" })).toBe(true);
    expect(canShareMatch(board, board.matches.find((x) => x.id === "p4"), { role: null, userId: "joueur" })).toBe(false);
    expect(canShareMatch(board, qf, { role: null, userId: null })).toBe(false);
    expect(canSharePalmares(board, "d1", { role: null, userId: "joueur" })).toBe(true);
    expect(canSharePalmares(board, "d1", { role: null, userId: "autre" })).toBe(false);
  });
  it("palmarès seulement quand la finale est jouée", () => {
    expect(canSharePalmares(padel(), "d1", { role: "organizer", userId: null })).toBe(false);
    expect(canSharePalmares(board, "d1", { role: "organizer", userId: null })).toBe(true);
  });
  it("visuels proposés", () => {
    const orga = { role: "organizer" as const, userId: null };
    expect(shareKinds(board, { matchId: "qf", drawId: null }, orga)).toEqual(["result", "photo", "palmares"]);
    expect(shareKinds(padel(), { matchId: "qf", drawId: null }, orga)).toEqual(["result", "photo"]);
    expect(shareKinds(board, { matchId: null, drawId: "d1" }, orga)).toEqual(["photo", "palmares"]);
    expect(shareKinds(padel(), { matchId: "sf", drawId: null }, orga)).toEqual([]);
  });
  it("équipe du joueur", () => {
    expect(viewerTeam(board, { matchId: "qf", drawId: null }, "joueur")).toBe("lr");
    expect(viewerTeam(board, { matchId: null, drawId: "d1" }, "joueur")).toBe("lr");
    expect(viewerTeam(board, { matchId: "p4", drawId: null }, "joueur")).toBeNull();
  });
});

describe("résultat d'un match", () => {
  const board = padel();
  const content = resultContent(i18nFr, board, tournament, "qf", { today })!;
  it("en-tête, badge, phase, score vu du vainqueur", () => {
    expect(content.tournamentName).toBe("Open de padel du Lac");
    expect(content.initials).toBe("OPL");
    expect(content.when).toBe("Mardi 17 novembre · Court 1");
    expect(content.badge).toBe("VICTOIRE");
    expect(content.stage).toBe("P500 Hommes · Quart de finale");
    expect(content.top).toEqual({ name: "Lambert / Roche", tag: "TS1 · vainqueurs", cells: ["6", "7"], winner: true });
    expect(content.bottom).toEqual({ name: "Haddad / Morel", tag: "TS6", cells: ["3", "6"], winner: false });
    expect(content.detail).toBe("6-3 · 7-6 · 1 h 32");
    expect(content.link).toBe("tournaone.com/t/open-du-lac");
  });
  it("parcours : poule (rang, V/D), tours gagnés, prochain match planifié", () => {
    expect(content.journeyTitle).toBe("LEUR PARCOURS");
    expect(content.journey).toEqual([
      { label: "Poule A", detail: "1ers · 3 victoires, 0 défaite", done: true },
      { label: "Quart de finale", detail: "6-3 · 7-6 contre Haddad / Morel", done: true },
      { label: "Demi-finale", detail: "aujourd'hui à 18:30 · Central", done: false },
    ]);
  });
  it("prochain match demain, à une date, ou pas encore planifié", () => {
    expect(teamJourney(i18nFr, board, "lr", "d1", "2026-11-16").at(-1)?.detail).toBe("demain à 18:30 · Central");
    expect(teamJourney(i18nFr, board, "lr", "d1", "2026-11-10").at(-1)?.detail).toBe("mardi 17 novembre à 18:30 · Central");
    const unplanned = { ...board, matches: board.matches.map((x) => (x.id === "sf" ? { ...x, day: null, start: null, courtId: null } : x)) };
    expect(teamJourney(i18nFr, unplanned, "lr", "d1", today).at(-1)).toEqual({ label: "Demi-finale", detail: "horaire à venir", done: false });
  });
  it("limite d'étapes : les plus récentes, prochain match compris", () => {
    expect(teamJourney(i18nFr, board, "lr", "d1", today, 2).map((s) => s.label)).toEqual(["Quart de finale", "Demi-finale"]);
    expect(teamJourney(i18nFr, board, "lr", "d1", today, 1).map((s) => s.label)).toEqual(["Demi-finale"]);
  });
  it("poule en cours : bilan sans rang", () => {
    const running = { ...board, matches: board.matches.map((x) => (x.id === "p6" ? { ...x, status: "scheduled" as const, winner: null, score: null } : x)) };
    expect(teamJourney(i18nFr, running, "lr", "d1", today)[0]).toEqual({ label: "Poule A", detail: "3 victoires, 0 défaite", done: false });
  });
  it("variante photo", () => {
    expect(content.photo.badge).toBe("VICTOIRE · QUART DE FINALE");
    expect(content.photo.name).toBe("Lambert / Roche");
    expect(content.photo.versus).toEqual({ before: "contre ", strong: "Haddad / Morel", after: "" });
    expect(content.photo.score).toBe("6-3 · 7-6");
    expect(content.photo.footer).toBe("P500 Hommes · 17 nov.");
  });
  it("match non terminé : pas de visuel", () => {
    expect(resultContent(i18nFr, board, tournament, "sf", { today })).toBeNull();
  });
});

describe("durée du match", () => {
  const board = padel();
  const qf = board.matches.find((x) => x.id === "qf")!;
  it("de « Démarrer le match » au score, si plausible", () => {
    expect(matchPlayedMinutes(board, qf)).toBe(92);
    expect(matchPlayedMinutes(board, { ...qf, startedAt: null })).toBeNull();
    // Score saisi sans démarrage (même instant) ou corrigé le lendemain : ignoré.
    expect(matchPlayedMinutes(board, { ...qf, scoredAt: qf.startedAt })).toBeNull();
    expect(matchPlayedMinutes(board, { ...qf, scoredAt: "2026-11-18T09:00:00Z" })).toBeNull();
  });
  it("libellés", () => {
    expect(formatPlayedMinutes(i18nFr, 92)).toBe("1 h 32");
    expect(formatPlayedMinutes(i18nFr, 65)).toBe("1 h 05");
    expect(formatPlayedMinutes(i18nFr, 45)).toBe("45 min");
  });
});

describe("forfait, abandon, tirs au but, nul", () => {
  it("forfait : pas de score, mention de l'équipe forfait", () => {
    const board = padel();
    board.matches.push(m("wo", { poolId: null, phase: "r8", slot: 3, teamA: "fl", teamB: "rm", winner: "rm", finish: "walkover", score: null }));
    const c = resultContent(i18nFr, board, tournament, "wo", { today })!;
    expect(c.top.cells).toEqual([]);
    expect(c.detail).toBe("Forfait de Faure / Leclerc");
    expect(c.photo.score).toBe("Forfait");
    expect(teamJourney(i18nFr, board, "rm", "d1", today).find((s) => s.label === "Quart de finale")?.detail).toBe("victoire par forfait contre Faure / Leclerc");
  });
  it("abandon : score partiel et mention", () => {
    const board = padel();
    board.matches.push(m("ab", { poolId: null, phase: "r8", slot: 3, teamA: "fl", teamB: "rm", winner: "fl", finish: "retired", score: sets([6, 3], [2, 1]) }));
    const c = resultContent(i18nFr, board, tournament, "ab", { today })!;
    expect(c.top.cells).toEqual(["6", "2"]);
    expect(c.detail).toBe("6-3 · 2-1 · abandon de Ruiz / Marchand");
  });
  it("tirs au but et équipe B gagnante : score vu du vainqueur", () => {
    const board = football();
    board.matches.push(m("tab", { poolId: null, phase: "r4", teamA: "poi", teamB: "sev", winner: "sev", score: { kind: "goals", a: 1, b: 1, shootout: [3, 4] } }));
    const c = resultContent(i18nFr, board, { publicSlug: "jeunes", city: "Annecy" }, "tab", { today })!;
    expect(c.top.name).toBe("AS Sévrier");
    expect(c.top.tag).toBe("vainqueurs");
    expect(c.top.cells).toEqual(["1"]);
    expect(c.detail).toBe("1 – 1 · tirs au but 4-3");
  });
  it("match nul de poule : badge MATCH NUL, équipe du joueur en haut", () => {
    const board = football();
    const c = resultContent(i18nFr, board, tournament, "g1", { today, focusTeamId: "sev" })!;
    expect(c.badge).toBe("MATCH NUL");
    expect(c.top.name).toBe("AS Sévrier");
    expect(c.top.winner).toBe(false);
    expect(c.journey[0]).toEqual({ label: "Poule A", detail: "2es · 1 victoire, 1 nul, 0 défaite", done: true });
  });
});

describe("palmarès", () => {
  it("avec consolante (tirs au but en finale)", () => {
    const c = palmaresContent(i18nFr, football(), { publicSlug: "jeunes", city: "Annecy" }, "d1")!;
    expect(c.heading).toBe("TOURNOI DES JEUNES DU LAC · U13");
    expect(c.title).toBe("VAINQUEURS");
    expect(c.champion).toBe("FC du Lac");
    expect(c.final).toBe("Finale : 1 – 1 · tirs au but 5-4 face à AS Sévrier");
    expect(c.consolation).toBe("Consolante : Association Sportive Olympique de Poisy-Sillingy Football Club");
    expect(c.dates).toBe("5 – 6 décembre 2026 · Annecy");
    expect(c.photo.badge).toBe("VAINQUEURS · U13");
    expect(c.photo.footer).toBe("U13 · 6 déc.");
  });
  it("sans consolante, finale gagnée par l'équipe B", () => {
    const board = padel({ final: { teamA: "rm", teamB: "lr", winner: "lr", status: "finished", finish: "played", score: sets([4, 6], [6, 3], [7, 10]) } });
    const c = palmaresContent(i18nFr, board, tournament, "d1")!;
    expect(c.champion).toBe("Lambert / Roche");
    expect(c.final).toBe("Finale : 6-4 · 3-6 · 10-7 face à Ruiz / Marchand");
    expect(c.consolation).toBeNull();
    expect(c.dates).toBe("17 – 18 novembre 2026 · Annecy");
  });
  it("finale par forfait", () => {
    const board = padel({ final: { teamA: "rm", teamB: "lr", winner: "lr", status: "finished", finish: "walkover", score: null } });
    expect(palmaresContent(i18nFr, board, tournament, "d1")!.final).toBe("Finale : forfait de Ruiz / Marchand");
  });
  it("pas de palmarès sans finale jouée ; photo d'un tableau = palmarès", () => {
    expect(palmaresContent(i18nFr, padel(), tournament, "d1")).toBeNull();
    expect(shareContent(i18nFr, football(), tournament, { matchId: null, drawId: "d1" }, "photo", { today })?.kind).toBe("palmares");
    expect(shareContent(i18nFr, football(), tournament, { matchId: "fin", drawId: null }, "photo", { today })?.kind).toBe("result");
  });
  it("périodes", () => {
    expect(shareDateRange(i18nFr, "2026-11-17", "2026-11-17")).toBe("17 novembre 2026");
    expect(shareDateRange(i18nFr, "2026-11-30", "2026-12-01")).toBe("30 nov. – 1 déc. 2026");
    expect(shareDateRange(testI18n("en"), "2026-11-17", "2026-11-18")).toBe("17 – 18 November 2026");
  });
});

describe("autres langues", () => {
  it("anglais, allemand, polonais", () => {
    const board = padel();
    const en = resultContent(testI18n("en"), board, tournament, "qf", { today })!;
    expect(en.badge).toBe("VICTORY");
    expect(en.journey[0].detail).toBe("1st · 3 wins, 0 losses");
    expect(en.journey.at(-1)?.detail).toBe("today at 18:30 · Central");
    expect(resultContent(testI18n("de"), board, tournament, "qf", { today })!.journey[0].detail).toBe("Platz 1 · 3 Siege, 0 Niederlagen");
    expect(resultContent(testI18n("pl"), board, tournament, "qf", { today })!.journeyTitle).toBe("ICH DROGA");
  });
});

/* ---------- Mise en page ---------- */

const texts = (nodes: SceneNode[]) => nodes.filter((n): n is Extract<SceneNode, { type: "text" }> => n.type === "text");

/** Aucun texte ne sort de sa boîte ni de l'image ; rien ne dépasse en bas. */
function expectInside(scene: ReturnType<typeof shareScene>) {
  for (const n of scene.nodes) {
    if (n.type === "text") {
      for (const line of n.lines) expect(textWidth(line, n.font, n.size, n.letterSpacing), line).toBeLessThanOrEqual(n.w + 0.5);
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x + n.w).toBeLessThanOrEqual(scene.width + 0.5);
      expect(n.y + n.lineHeight * n.lines.length, n.lines.join(" ")).toBeLessThanOrEqual(scene.height);
    }
    if (n.type === "runs") expect(n.runs.reduce((s, r) => s + textWidth(r.text, r.font, n.size), 0)).toBeLessThanOrEqual(n.w + 0.5);
  }
}

describe("ajustement du texte", () => {
  it("taille réduite puis retour à la ligne entre les mots, jamais de débordement", () => {
    expect(fitText("Lambert / Roche", { font: "display", size: 64, minSize: 40, maxWidth: 600, maxLines: 2 })).toEqual({ size: 64, lines: ["Lambert / Roche"], letterSpacing: 0 });
    const long = fitText("Association Sportive Olympique de Poisy-Sillingy Football Club", { font: "display", size: 64, minSize: 40, maxWidth: 600, maxLines: 2 });
    expect(long.lines.length).toBeLessThanOrEqual(2);
    for (const l of long.lines) expect(textWidth(l, "display", long.size)).toBeLessThanOrEqual(600);
    expect(long.lines.at(-1)).toMatch(/…$/);
  });
  it("mot plus long que la ligne : coupé entre deux lettres", () => {
    const lines = wrapText("Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "display", 64, 300);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, "display", 64)).toBeLessThanOrEqual(300);
  });
  it("largeurs mesurées (Saira 900)", () => {
    expect(Math.round(textWidth("Lambert / Roche", "display", 1000))).toBe(7799);
  });
});

describe("scènes", () => {
  const kinds: ShareKind[] = ["result", "photo", "palmares"];
  const boards = {
    padel: padel({ final: { teamA: "lr", teamB: "rm", winner: "lr", status: "finished", finish: "played", score: sets([6, 4], [3, 6], [10, 7]) }, consolationFinal: { teamA: "fl", teamB: "hm", winner: "fl", status: "finished", finish: "played", score: sets([6, 4], [6, 4]) } }),
    football: football(),
  };
  it("toutes les combinaisons tiennent dans l'image (2 formats, 4 thèmes, noms longs)", () => {
    for (const [name, board] of Object.entries(boards)) {
      const matchId = name === "padel" ? "qf" : "cons";
      for (const kind of kinds) {
        const content = shareContent(i18nFr, board, tournament, { matchId: kind === "palmares" ? null : matchId, drawId: "d1" }, kind, { today })!;
        expect(content, `${name} ${kind}`).not.toBeNull();
        for (const format of SHARE_FORMATS) {
          for (const theme of THEME_IDS) {
            const scene = shareScene(kind, content, format, shareColors(theme), { hasPhoto: theme === "craie", placeholder: "Ajoutez une photo" });
            expect(scene.width).toBe(SHARE_SIZES[format].width);
            expect(scene.height).toBe(SHARE_SIZES[format].height);
            expectInside(scene);
          }
        }
      }
    }
  });
  it("story résultat : parcours complet ; carré : seulement ce qui tient", () => {
    const content = resultContent(i18nFr, padel(), tournament, "qf", { today })!;
    const story = texts(shareScene("result", content, "story", shareColors("stade")).nodes).map((n) => n.lines.join(" "));
    expect(story).toEqual(expect.arrayContaining(["LEUR PARCOURS", "Poule A", "Quart de finale", "Demi-finale", "aujourd'hui à 18:30 · Central", "tournaone.com/t/open-du-lac"]));
    const square = texts(shareScene("result", content, "square", shareColors("stade")).nodes).map((n) => n.lines.join(" "));
    expect(square).toContain("Demi-finale");
    expect(square).not.toContain("Poule A");
  });
  it("photo : la photo couvre l'image, emplacement vide sinon", () => {
    const content = resultContent(i18nFr, padel(), tournament, "qf", { today })!;
    expect(shareScene("photo", content, "story", shareColors("stade"), { hasPhoto: true }).nodes[0]).toEqual({ type: "photo", x: 0, y: 0, w: 1080, h: 1920 });
    const empty = shareScene("photo", content, "square", shareColors("stade"), { hasPhoto: false, placeholder: "Ajoutez une photo" });
    expect(empty.nodes.some((n) => n.type === "rect" && n.dashed)).toBe(true);
    expect(empty.nodes.some((n) => n.type === "photo")).toBe(false);
  });
  it("recadrage et taille utile de la photo", () => {
    expect(coverCrop(4000, 3000, 1080, 1920)).toEqual({ sx: 1156.25, sy: 0, sw: 1687.5, sh: 3000 });
    expect(photoTargetSize(4000, 3000)).toEqual({ width: 2560, height: 1920 });
    expect(photoTargetSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("visuel à partager : logo dans le rond", () => {
  it("logo à la place des initiales, dans un rond blanc cerclé de la couleur du thème", () => {
    const board = padel();
    const colors = shareColors("stade");
    const without = resultContent(i18nFr, board, { publicSlug: "open-du-lac", city: "Annecy" }, "qf", { today: "2026-11-17" })!;
    const withLogo = resultContent(i18nFr, board, { publicSlug: "open-du-lac", city: "Annecy", logoUrl: "https://x/logo.png" }, "qf", { today: "2026-11-17" })!;
    expect(without.logoUrl).toBeNull();
    for (const format of ["story", "square"] as const) {
      const a = shareScene("result", without, format, colors);
      const b = shareScene("result", withLogo, format, colors);
      expect(a.nodes.some((n) => n.type === "text" && n.lines.includes("OPL"))).toBe(true);
      expect(b.nodes.some((n) => n.type === "text" && n.lines.includes("OPL"))).toBe(false);
      const image = b.nodes.find((n) => n.type === "image");
      expect(image).toMatchObject({ type: "image", src: "https://x/logo.png" });
      const ring = b.nodes.find((n) => n.type === "circle" && n.fill === "#FFFFFF");
      expect(ring).toMatchObject({ stroke: colors.accent });
      // L'image tient dans le rond (carré inscrit).
      if (image?.type === "image" && ring?.type === "circle") {
        expect(image.w).toBe(image.h);
        expect(Math.hypot(image.w / 2, image.h / 2)).toBeLessThanOrEqual(ring.r + 1);
        expect(image.x + image.w / 2).toBeCloseTo(ring.cx, 5);
      }
    }
  });
});

describe("visuels à partager : sponsors", () => {
  const board = padel({ final: { teamA: "lr", teamB: "rm", winner: "lr", status: "finished", finish: "played", score: sets([6, 4], [3, 6], [10, 7]) } });
  const NAMES = ["Teranga Sport", "Café Baobab", "Garage du Lac", "Pharmacie du Port", "Imprimerie Sahel", "Boulangerie Dakaroise", "Assurances Atlantique", "Hôtel de la Corniche", "Transports Ndiaye & Fils", "Radio Lac FM", "Banque Régionale du Sénégal", "Clinique du Plateau"];
  const sponsors = (count: number, mainIndex: number | null = 0): Sponsor[] =>
    NAMES.slice(0, count).map((name, i) => ({
      id: `s${i}`,
      name,
      url: null,
      // Un logo sur deux (large, carré ou haut) ; sinon le nom.
      logoUrl: i % 2 === 0 ? `https://x/sponsor-${i}.png` : null,
      logoPath: null,
      ratio: [3.2, 1, 0.7][i % 3],
      isMain: i === mainIndex,
      position: i,
    }));
  /** Vignettes : rectangles blancs (cerclés d'un filet sur un thème clair, où la carte du score est aussi blanche). */
  const isTile = (n: SceneNode, colors = shareColors("stade")) => n.type === "rect" && n.fill === "#FFFFFF" && (colors.dark || n.stroke === colors.divider);
  const tiles = (nodes: SceneNode[], colors = shareColors("stade")) => nodes.filter((n): n is Extract<SceneNode, { type: "rect" }> => isTile(n, colors));
  type Box = { x: number; y: number; w: number; h: number };
  const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5;
  const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
  const box = (n: SceneNode): Box | null => {
    if (n.type === "text") return { x: n.x, y: n.y, w: n.w, h: n.lineHeight * n.lines.length };
    if (n.type === "runs") return { x: n.x, y: n.y, w: n.w, h: n.lineHeight };
    if (n.type === "logo") return { x: n.x, y: n.y, w: n.size, h: n.size };
    if (n.type === "rect" || n.type === "image") return { x: n.x, y: n.y, w: n.w, h: n.h };
    if (n.type === "circle") return { x: n.cx - n.r, y: n.cy - n.r, w: n.r * 2, h: n.r * 2 };
    return null;
  };
  /** Vignettes dans l'image, sans chevauchement entre elles ni avec le reste (textes, carte du score, pied). */
  function expectClean(scene: ReturnType<typeof shareScene>, colors: ReturnType<typeof shareColors>, label: string) {
    expectInside(scene);
    const list = tiles(scene.nodes, colors);
    for (const t of list) {
      expect(t.x, label).toBeGreaterThanOrEqual(0);
      expect(t.x + t.w, label).toBeLessThanOrEqual(scene.width + 0.5);
      expect(t.y + t.h, label).toBeLessThanOrEqual(scene.height);
      for (const o of list) if (o !== t) expect(overlap(t, o), `${label} : deux vignettes`).toBe(false);
      for (const n of scene.nodes) {
        const b = box(n);
        if (!b || n === t || isTile(n, colors) || inside(b, t) || inside(t, b)) continue;
        expect(overlap(t, b), `${label} : vignette sur ${n.type} ${n.type === "text" ? n.lines.join(" ") : ""}`).toBe(false);
      }
    }
    return list;
  }

  it("de 1 à 12 sponsors : tout tient, sans chevauchement (3 visuels, 2 formats, 2 thèmes)", () => {
    for (const count of [1, 2, 4, 7, 12]) {
      for (const main of [0, null]) {
        const t = { ...tournament, sponsors: sponsors(count, main) };
        for (const kind of ["result", "photo", "palmares"] as const) {
          const content = shareContent(i18nFr, board, t, { matchId: kind === "palmares" ? null : "qf", drawId: "d1" }, kind, { today })!;
          for (const format of SHARE_FORMATS) {
            for (const theme of ["stade", "craie"] as const) {
              const label = `${count} sponsors, principal ${main}, ${kind} ${format} ${theme}`;
              const colors = shareColors(theme);
              const scene = shareScene(kind, content, format, colors, { hasPhoto: kind === "photo" });
              expect(expectClean(scene, colors, label).length, label).toBe(count);
              const lines = texts(scene.nodes).map((n) => n.lines.join(" "));
              if (main === 0) expect(lines, label).toContain("Présenté par");
              else expect(lines, label).not.toContain("Présenté par");
              if (count > (main === 0 ? 1 : 0)) expect(lines, label).toContain("AVEC LE SOUTIEN DE");
              else expect(lines, label).not.toContain("AVEC LE SOUTIEN DE");
            }
          }
        }
      }
    }
  });

  it("logos contenus dans leur vignette, nom à la place du logo manquant", () => {
    const content = resultContent(i18nFr, board, { ...tournament, sponsors: sponsors(4) }, "qf", { today })!;
    const scene = shareScene("result", content, "story", shareColors("stade"));
    const images = scene.nodes.filter((n): n is Extract<SceneNode, { type: "image" }> => n.type === "image" && n.src.includes("sponsor"));
    expect(images).toHaveLength(2);
    for (const image of images) expect(tiles(scene.nodes).some((t) => inside(image, t))).toBe(true);
    expect(texts(scene.nodes).map((n) => n.lines.join(" "))).toEqual(expect.arrayContaining(["Café Baobab", "Pharmacie du Port"]));
  });

  it("story résultat : encart des sponsors sous la carte du score, au-dessus du pied (maquette)", () => {
    const content = resultContent(i18nFr, board, { ...tournament, sponsors: sponsors(5) }, "qf", { today })!;
    const scene = shareScene("result", content, "story", shareColors("stade"));
    const card = scene.nodes.find((n): n is Extract<SceneNode, { type: "rect" }> => n.type === "rect" && n.fill === shareColors("stade").card)!;
    const logo = scene.nodes.find((n): n is Extract<SceneNode, { type: "logo" }> => n.type === "logo")!;
    const support = tiles(scene.nodes).filter((t) => t.y > card.y);
    expect(support).toHaveLength(4);
    for (const t of support) {
      expect(t.y).toBeGreaterThan(card.y + card.h);
      expect(t.y + t.h).toBeLessThan(logo.y);
    }
  });

  it("options : en-tête désactivé (principal dans l'encart), visuels désactivés (aucun sponsor)", () => {
    const list = sponsors(3);
    const noHeader = shareSponsors(i18nFr, { sponsors: list, sponsorDisplay: { header: false, visuals: true } })!;
    expect(noHeader.main).toBeNull();
    expect(noHeader.others.map((s) => s.name)).toEqual(["Teranga Sport", "Café Baobab", "Garage du Lac"]);
    expect(shareSponsors(i18nFr, { sponsors: list, sponsorDisplay: { header: true, visuals: false } })).toBeNull();
    expect(shareSponsors(i18nFr, { sponsors: [] })).toBeNull();
    const withMain = shareSponsors(i18nFr, { sponsors: sponsors(3, 2) })!;
    expect(withMain.main?.name).toBe("Garage du Lac");
    expect(withMain.others.map((s) => s.name)).toEqual(["Teranga Sport", "Café Baobab"]);
    expect(withMain.supportTitle).toBe("AVEC LE SOUTIEN DE");
  });
});
