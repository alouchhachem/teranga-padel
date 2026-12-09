import { describe, expect, it } from "vitest";
import { applyLiveOps, type LiveEvent, type LiveOp } from "@tournois/core";
import type { TypedSupabaseClient } from "./client";
import { LiveScorer, parseLiveScores, type LiveStorage } from "./queries/live";

/** Faux client : `live_push` applique les opérations comme la base ; le réseau peut être coupé. */
function fakeServer() {
  const server = { revision: 0, events: [] as LiveEvent[], removed: [] as string[], device: null as string | null, offline: false, calls: 0 };
  const channel = { on: () => channel, subscribe: () => channel };
  const client = {
    rpc: async (name: string, args: { p_ops: LiveOp[]; p_device: string }) => {
      server.calls++;
      if (server.offline) throw new TypeError("Failed to fetch");
      if (name !== "live_push") return { data: null, error: null };
      const before = JSON.stringify(server.events);
      const next = applyLiveOps(server.events, args.p_ops, server.removed);
      server.removed = next.removed;
      if (JSON.stringify(next.events) !== before) {
        server.events = next.events;
        server.revision++;
        server.device = args.p_device;
      }
      return { data: { match_id: "m", revision: server.revision, events: server.events, device: server.device, updated_at: new Date().toISOString(), status: "in_progress", now: Date.now() }, error: null };
    },
    channel: () => channel,
    removeChannel: async () => undefined,
  };
  return { server, client: client as unknown as TypedSupabaseClient };
}

function memoryStorage(): LiveStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("saisie LIVE de l'arbitre", () => {
  it("envoie les points dans l'ordre et garde la file hors connexion", async () => {
    const { server, client } = fakeServer();
    const storage = memoryStorage();
    const scorer = new LiveScorer(client, "t", "m", storage);
    await scorer.start();
    scorer.add({ type: "point", side: "a" });
    await tick();
    expect(server.events).toHaveLength(1);

    server.offline = true;
    scorer.add({ type: "point", side: "b" });
    scorer.add({ type: "point", side: "a" });
    await tick();
    expect(scorer.getState().online).toBe(false);
    expect(scorer.getState().pending).toBe(2);
    expect(scorer.getState().events.map((e) => e.type === "point" && e.side)).toEqual(["a", "b", "a"]);
    // File gardée sur l'appareil : un nouvel écran la retrouve.
    expect(JSON.parse(storage.data.get("tournaone.live.m")!).pending).toHaveLength(2);

    server.offline = false;
    scorer.wake();
    await tick();
    await tick();
    expect(server.events.map((e) => e.type === "point" && e.side)).toEqual(["a", "b", "a"]);
    expect(scorer.getState().pending).toBe(0);
    expect(scorer.getState().online).toBe(true);
    expect(scorer.getState().conflict).toBe(false);
    scorer.stop();
  });

  it("annule le dernier point et prévient si un autre appareil a écrit", async () => {
    const { server, client } = fakeServer();
    const a = new LiveScorer(client, "t", "m", memoryStorage());
    const b = new LiveScorer(client, "t", "m", memoryStorage());
    await a.start();
    await b.start();
    a.add({ type: "point", side: "a" });
    await tick();
    b.add({ type: "point", side: "b" });
    await tick();
    expect(b.getState().conflict).toBe(true);
    b.dismissConflict();
    b.undo();
    await tick();
    expect(server.events.map((e) => e.type === "point" && e.side)).toEqual(["a"]);
    a.stop();
    b.stop();
  });

  it("lecture du direct : réactions et décalage d'horloge", () => {
    const scores = parseLiveScores(
      {
        now: 10_000,
        draws: [{ id: "d", golden_point: true }],
        live: [{ match_id: "m", revision: 3, events: [{ id: "x", at: 1, type: "point", side: "a" }], device: "dabcdefgh", updated_at: "2026-01-01", status: "in_progress" }],
        reactions: [{ match_id: "m", emoji: "🔥", count: 4 }, { match_id: "m", emoji: "nope", count: 9 }],
      },
      9_000,
    )!;
    expect(scores.clockOffset).toBe(1000);
    expect(scores.goldenPoint.d).toBe(true);
    expect(scores.live.m.events).toHaveLength(1);
    expect(scores.reactions.m["🔥"]).toBe(4);
    expect(Object.values(scores.reactions.m).reduce((s, n) => s + n, 0)).toBe(4);
  });
});
