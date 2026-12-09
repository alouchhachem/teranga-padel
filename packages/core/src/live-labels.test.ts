import { describe, expect, it } from "vitest";
import { liveState, type LiveConfig, type LiveEvent, type LiveEventInput } from "./live";
import { liveHistoryLines, livePeriodLabel, liveStatusText } from "./live-labels";
import type { ScoreFormat } from "./score-formats";
import { i18nFr, testI18n } from "./test-i18n";

const padel: ScoreFormat = { type: "sets_games", setsToWin: 2, gamesPerSet: 6, decidingSet: "super_tiebreak" };
const foot: ScoreFormat = { type: "timed", periods: 2, minutes: 10, tiebreak: "penalties" };
const cfg = (format: ScoreFormat, over: Partial<LiveConfig> = {}): LiveConfig => ({ format, goldenPoint: false, knockout: true, allowsDraw: false, ...over });

function journal() {
  let n = 0;
  let clock = 1_000_000;
  const events: LiveEvent[] = [];
  const add = (e: LiveEventInput, advanceMs = 1000) => {
    clock += advanceMs;
    events.push({ id: `e${++n}`, at: clock, ...e } as LiveEvent);
  };
  return {
    events,
    serve: (side: "a" | "b") => add({ type: "serve", side }),
    point: (side: "a" | "b", times = 1) => {
      for (let i = 0; i < times; i++) add({ type: "point", side });
    },
    game: (side: "a" | "b", times = 1) => {
      for (let i = 0; i < times * 4; i++) add({ type: "point", side });
    },
    goal: (side: "a" | "b", advanceMs = 1000) => add({ type: "goal", side }, advanceMs),
    run: () => add({ type: "clock", run: true }, 0),
    end: (segment: number, advanceMs = 0) => add({ type: "period", end: segment }, advanceMs),
  };
}

describe("libellés du LIVE (français)", () => {
  const names = { a: "Sy / Diop", b: "Zaiat / Saint-Martin" };

  it("situation du jeu et historique des points", () => {
    const j = journal();
    j.serve("a");
    j.game("a", 3);
    j.game("b", 2);
    j.point("a", 3);
    j.point("b", 3);
    expect(liveStatusText(i18nFr, liveState(cfg(padel, { goldenPoint: true }), j.events), names, padel, "padel")).toBe("Set 1 · jeu 6 · point décisif");
    expect(liveStatusText(i18nFr, liveState(cfg(padel), j.events), names, padel, "padel")).toBe("Set 1 · jeu 6 · égalité");
    j.point("b");
    const s = liveState(cfg(padel), j.events);
    expect(liveStatusText(i18nFr, s, names, padel, "padel")).toBe("Set 1 · jeu 6 · avantage Zaiat / Saint-Martin");
    expect(liveHistoryLines(i18nFr, s, names, padel, "padel", 3).map((l) => `${l.text} ${l.score}`)).toEqual([
      "Point Zaiat / Saint-Martin 40-AV",
      "Point Zaiat / Saint-Martin 40-40",
      "Point Zaiat / Saint-Martin 40-30",
    ]);
    j.point("b");
    expect(liveHistoryLines(i18nFr, liveState(cfg(padel), j.events), names, padel, "padel", 1)[0]).toMatchObject({ text: "Jeu Zaiat / Saint-Martin", score: "3-3", strong: true });
    // Anglais : avantage « AD ».
    expect(liveHistoryLines(testI18n("en"), s, names, padel, "padel", 1)[0].score).toBe("40-AD");
  });

  it("avant le premier point : choisir le service", () => {
    expect(liveStatusText(i18nFr, liveState(cfg(padel), []), names, padel, "padel")).toBe("Choisissez l'équipe au service pour commencer.");
  });

  it("fil du match et périodes", () => {
    const j = journal();
    j.run();
    j.goal("a", 6 * 60_000);
    j.end(0, 60_000);
    const teams = { a: "AS Annecy", b: "FC du Lac" };
    const s = liveState(cfg(foot), j.events);
    expect(liveStatusText(i18nFr, s, teams, foot, "football")).toBe("Pause · 2e mi-temps");
    expect(liveHistoryLines(i18nFr, s, teams, foot, "football").map((l) => `${l.minute} ${l.text} ${l.score}`.trim())).toEqual([
      "⏱ Fin · 1re mi-temps 1-0",
      "7' ⚽ But AS Annecy 1-0",
      "⏱ Début · 1re mi-temps",
    ]);
    expect(livePeriodLabel(i18nFr, { kind: "shootout", number: 1, minutes: 0 }, foot, "handball")).toBe("Jets de 7 m");
    expect(livePeriodLabel(i18nFr, { kind: "regular", number: 3, minutes: 10 }, { ...foot, periods: 4 }, "basketball")).toBe("3e quart-temps");
  });
});
