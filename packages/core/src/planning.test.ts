import { describe, expect, it } from "vitest";
import {
  absoluteMinutes,
  autoSchedule,
  conflictLabel,
  defaultPlanningDay,
  delayPlan,
  isoFromLocal,
  layoutLanes,
  localFromIso,
  planningScale,
  minutesToTime,
  placementConflicts,
  planningConflicts,
  planningRows,
  type PlanningContext,
  type PlanningMatch,
} from "./planning";
import { planDrawMatches } from "./generation";
import { i18nFr, testI18n } from "./test-i18n";

const match = (id: string, extra: Partial<PlanningMatch> = {}): PlanningMatch => ({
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
  status: "scheduled",
  placement: null,
  customDuration: null,
  ...extra,
});

const baseCtx = (matches: PlanningMatch[]): PlanningContext => ({
  courts: [{ id: "c1" }, { id: "c2" }],
  days: [
    { day: "2026-11-14", first: 9 * 60, last: 18 * 60 },
    { day: "2026-11-15", first: 9 * 60, last: 16 * 60 },
  ],
  draws: [{ id: "d1", startsOn: "2026-11-14", endsOn: "2026-11-15", matchMinutes: 60 }],
  pools: [
    { id: "p1", drawId: "d1", position: 1 },
    { id: "p2", drawId: "d1", position: 2 },
  ],
  matches,
});

describe("heures du tournoi (Africa/Dakar)", () => {
  it("convertit l'heure locale en ISO et retour, heure d'hiver et d'été", () => {
    // Dakar : UTC+0 toute l'année, pas d'heure d'été
    expect(isoFromLocal("2026-11-14", 17 * 60 + 15)).toBe("2026-11-14T17:15:00.000Z");
    expect(isoFromLocal("2026-07-04", 9 * 60)).toBe("2026-07-04T09:00:00.000Z");
    expect(localFromIso("2026-11-14T17:15:00.000Z")).toEqual({ day: "2026-11-14", minutes: 1035 });
    expect(localFromIso("2026-11-14T23:30:00Z")).toEqual({ day: "2026-11-14", minutes: 23 * 60 + 30 });
    expect(minutesToTime(1035)).toBe("17:15");
  });

  it("choisit le jour du planning : aujourd'hui, sinon le prochain, sinon le dernier", () => {
    const days = ["2026-11-14", "2026-11-15"];
    expect(defaultPlanningDay(days, "2026-11-15")).toBe("2026-11-15");
    expect(defaultPlanningDay(days, "2026-11-01")).toBe("2026-11-14");
    expect(defaultPlanningDay(days, "2026-12-01")).toBe("2026-11-15");
    expect(defaultPlanningDay([], "2026-12-01")).toBeNull();
  });

  it("frise toutes les 30 minutes jusqu'à la fin du dernier match", () => {
    const rows = planningRows({ day: "x", first: 9 * 60 + 15, last: 11 * 60 }, 60);
    expect(rows[0]).toBe(9 * 60);
    expect(rows.at(-1)).toBe(11 * 60 + 30);
    expect(rows).toHaveLength(6);
  });
});

describe("conflits", () => {
  const a = match("a", { teamA: "t1", teamB: "t2", placement: { courtId: "c1", day: "2026-11-14", start: 600 } });

  it("terrain occupé, équipe déjà en jeu, hors plage", () => {
    const ctx = baseCtx([a, match("b", { teamA: "t3", teamB: "t1" })]);
    expect(placementConflicts(ctx, "b", { courtId: "c1", day: "2026-11-14", start: 630 })).toEqual([
      { type: "court", other: "a" },
      { type: "team", other: "a", team: "t1" },
    ]);
    expect(placementConflicts(ctx, "b", { courtId: "c2", day: "2026-11-14", start: 630 })).toEqual([{ type: "team", other: "a", team: "t1" }]);
    expect(placementConflicts(ctx, "b", { courtId: "c2", day: "2026-11-14", start: 660 })).toEqual([]);
    expect(placementConflicts(ctx, "b", { courtId: "c2", day: "2026-11-14", start: 8 * 60 })).toEqual([{ type: "hours" }]);
    expect(placementConflicts(ctx, "b", { courtId: "c2", day: "2026-11-16", start: 600 })).toEqual([{ type: "day" }]);
    // Durée personnalisée : 30 min finit à 10:30 → pas de chevauchement à 10:30.
    expect(placementConflicts(ctx, "b", { courtId: "c1", day: "2026-11-14", start: 570 }, 30)).toEqual([]);
  });

  it("phase finale avant un match dont elle dépend", () => {
    const pool = match("p", { teamA: "t1", teamB: "t2", placement: { courtId: "c1", day: "2026-11-14", start: 600 } });
    const qf = match("qf", { phase: "r2", poolId: null, round: null, sourceA: { type: "pool_rank", pool: 1, rank: 1 }, sourceB: { type: "pool_rank", pool: 2, rank: 1 } });
    const ctx = baseCtx([pool, qf]);
    expect(placementConflicts(ctx, "qf", { courtId: "c2", day: "2026-11-14", start: 630 })).toEqual([{ type: "dependency", other: "p" }]);
    expect(placementConflicts(ctx, "qf", { courtId: "c2", day: "2026-11-14", start: 660 })).toEqual([]);
    // Un match non placé ne crée pas de conflit.
    expect(placementConflicts(baseCtx([match("p2"), qf]), "qf", { courtId: "c2", day: "2026-11-14", start: 540 })).toEqual([]);
  });

  it("liste tous les conflits et les décrit dans chaque langue", () => {
    const b = match("b", { teamA: "t1", teamB: "t3", placement: { courtId: "c1", day: "2026-11-14", start: 630 } });
    const all = planningConflicts(baseCtx([a, b]));
    expect([...all.keys()].sort()).toEqual(["a", "b"]);
    const helpers = {
      other: () => ({ court: "Court 1", start: "10:00", end: "11:00", number: 3 }),
      teamName: () => "Martin / Roux",
      day: { first: "09:00", last: "18:00" },
    };
    expect(conflictLabel(i18nFr, { type: "court", other: "a" }, helpers)).toBe("Court 1 est occupé de 10:00 à 11:00.");
    expect(conflictLabel(i18nFr, { type: "team", other: "a", team: "t1" }, helpers)).toBe("Martin / Roux joue déjà de 10:00 à 11:00.");
    for (const locale of ["en", "es", "de", "pl", "nl"] as const) {
      for (const c of [{ type: "hours" }, { type: "day" }, { type: "dependency", other: "a" }] as const) {
        expect(conflictLabel(testI18n(locale), c, helpers).length).toBeGreaterThan(5);
      }
    }
  });
});

describe("placement automatique", () => {
  // 2 poules de 3 : 6 matchs de poule + finale (1er A contre 1er B).
  const plan = planDrawMatches([["a1", "a2", "a3"], ["b1", "b2", "b3"]], 2);
  const matches = plan.map((m) =>
    match(`m${m.number}`, {
      number: m.number,
      phase: m.phase,
      poolId: m.pool === null ? null : `p${m.pool + 1}`,
      round: m.round,
      slot: m.slot,
      teamA: m.teamA,
      teamB: m.teamB,
      sourceA: m.sourceA,
      sourceB: m.sourceB,
    }),
  );

  it("remplit les terrains dans l'ordre, sans conflit, la finale après les poules", () => {
    const ctx = baseCtx(matches);
    const { placements, unplaced } = autoSchedule(ctx);
    expect(unplaced).toEqual([]);
    expect(placements).toHaveLength(7);
    const overrides = new Map(placements.map((p) => [p.matchId, p.placement] as const));
    expect(planningConflicts(ctx, overrides).size).toBe(0);
    // Premier créneau : 9:00 sur les deux terrains (journée 1 des deux poules).
    expect(placements.slice(0, 2).map((p) => [p.placement.courtId, p.placement.start])).toEqual([["c1", 540], ["c2", 540]]);
    const final = placements.find((p) => p.matchId === "m7")!.placement;
    const lastPool = Math.max(...placements.filter((p) => p.matchId !== "m7").map((p) => absoluteMinutes(p.placement.day, p.placement.start) + 60));
    expect(absoluteMinutes(final.day, final.start)).toBeGreaterThanOrEqual(lastPool);
  });

  it("ne déplace pas les matchs déjà placés, sauf « tout replanifier » (jamais un match commencé)", () => {
    const fixed = matches.map((m) => (m.id === "m1" ? { ...m, placement: { courtId: "c1", day: "2026-11-14", start: 540 } } : m));
    const ctx = baseCtx(fixed);
    const res = autoSchedule(ctx);
    expect(res.placements.map((p) => p.matchId)).not.toContain("m1");
    expect(res.placements.find((p) => p.placement.courtId === "c1" && p.placement.start === 540)).toBeUndefined();
    const started = fixed.map((m) => (m.id === "m1" ? { ...m, status: "in_progress" as const } : m));
    const all = autoSchedule(baseCtx(started), { replanAll: true });
    expect(all.placements.map((p) => p.matchId)).not.toContain("m1");
    expect(all.placements).toHaveLength(6);
  });

  it("périmètre (tableau, phase) et plage horaire pleine", () => {
    const ctx = baseCtx(matches);
    expect(autoSchedule(ctx, { scope: { phase: "r2" } }).placements.map((p) => p.matchId)).toEqual(["m7"]);
    const tiny: PlanningContext = { ...ctx, courts: [{ id: "c1" }], days: [{ day: "2026-11-14", first: 540, last: 600 }] };
    const res = autoSchedule(tiny);
    expect(res.placements).toHaveLength(2);
    expect(res.unplaced).toHaveLength(5);
  });
});

describe("affichage de la frise", () => {
  it("voies côte à côte pour les matchs qui se chevauchent, échelle selon le match le plus court", () => {
    const lanes = layoutLanes([
      { id: "a", start: 540, end: 565 },
      { id: "b", start: 550, end: 575 },
      { id: "c", start: 600, end: 625 },
    ]);
    expect(lanes.get("a")).toEqual({ lane: 0, lanes: 2 });
    expect(lanes.get("b")).toEqual({ lane: 1, lanes: 2 });
    expect(lanes.get("c")).toEqual({ lane: 0, lanes: 1 });
    expect(planningScale(80)).toBeCloseTo(32 / 30);
    expect(planningScale(25)).toBeCloseTo(46 / 25);
  });
});

describe("retard en un clic", () => {
  const m1 = match("m1", { teamA: "t1", teamB: "t2", placement: { courtId: "c1", day: "2026-11-14", start: 540 } });
  const m2 = match("m2", { teamA: "t3", teamB: "t4", placement: { courtId: "c1", day: "2026-11-14", start: 600 } });
  const m3 = match("m3", { teamA: "t5", teamB: "t6", placement: { courtId: "c2", day: "2026-11-14", start: 630 } });
  const m4 = match("m4", { teamA: "t1", teamB: "t7", placement: { courtId: "c2", day: "2026-11-14", start: 690 } });

  it("décale les matchs non commencés d'un terrain à partir d'une heure", () => {
    const ctx = baseCtx([{ ...m1, status: "in_progress" }, m2, m3, m4]);
    const { moved, created } = delayPlan(ctx, { day: "2026-11-14", from: 540, minutes: 15, courtId: "c1" });
    expect(moved).toEqual([{ matchId: "m2", placement: { courtId: "c1", day: "2026-11-14", start: 615 } }]);
    expect(created.size).toBe(0);
  });

  it("tout le tournoi, avec les conflits créés", () => {
    const ctx = baseCtx([m1, m2, m3, m4]);
    const { moved, created } = delayPlan(ctx, { day: "2026-11-14", from: 600, minutes: 30, courtId: null });
    expect(moved.map((m) => [m.matchId, m.placement.start])).toEqual([["m2", 630], ["m3", 660], ["m4", 720]]);
    expect(created.size).toBe(0);
    const late = delayPlan(baseCtx([m1, m2, m3, { ...m4, placement: { courtId: "c2", day: "2026-11-14", start: 1060 } }]), {
      day: "2026-11-14",
      from: 1000,
      minutes: 30,
      courtId: null,
    });
    expect(late.created.get("m4")).toEqual([{ type: "hours" }]);
  });
});
