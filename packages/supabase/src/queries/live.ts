import {
  LIVE_POLL_SECONDS,
  applyLiveOps,
  emptyReactions,
  liveUndoTarget,
  parseLiveEvents,
  randomId,
  LIVE_REACTIONS,
  type LiveEvent,
  type LiveEventInput,
  type LiveOp,
  type LiveReaction,
} from "@tournois/core";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { TypedSupabaseClient } from "../client";
import { toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * LIVE scoring (lot 5) : lecture du direct (`get_live_scores`), écriture du journal (`live_push`),
 * réactions (`react_to_match`), et deux objets partagés par le site et l'app :
 * - `watchLiveScores` : direct d'un tournoi pour les spectateurs (temps réel Supabase + relecture toutes
 *   les 5 s quand le temps réel n'est pas disponible) ;
 * - `LiveScorer` : saisie de l'arbitre avec file d'attente hors connexion (stockage de l'appareil),
 *   envoi automatique dans l'ordre au retour du réseau et avertissement si un autre appareil a modifié le
 *   match (stratégie : opérations appliquées dans l'ordre d'arrivée, la dernière reçue fait foi).
 */

export type LiveStatus = "scheduled" | "in_progress" | "finished" | "cancelled";

export type LiveSnapshot = {
  matchId: string;
  revision: number;
  events: LiveEvent[];
  /** Appareil qui a écrit en dernier */
  device: string | null;
  updatedAt: string;
  status: LiveStatus;
};

export type LiveScores = {
  /** Écart entre l'heure du serveur et celle de l'appareil (ms) : chrono identique sur tous les écrans */
  clockOffset: number;
  /** Point en or de chaque tableau visible */
  goldenPoint: Record<string, boolean>;
  live: Record<string, LiveSnapshot>;
  reactions: Record<string, Record<LiveReaction, number>>;
};

const STATUSES = ["scheduled", "in_progress", "finished", "cancelled"] as const;
const asStatus = (v: unknown): LiveStatus => ((STATUSES as readonly unknown[]).includes(v) ? (v as LiveStatus) : "in_progress");

function parseSnapshot(raw: Record<string, unknown>): LiveSnapshot {
  return {
    matchId: String(raw.match_id),
    revision: Number(raw.revision) || 0,
    events: parseLiveEvents(raw.events),
    device: typeof raw.device === "string" ? raw.device : null,
    updatedAt: String(raw.updated_at ?? ""),
    status: asStatus(raw.status),
  };
}

const isReaction = (v: unknown): v is LiveReaction => (LIVE_REACTIONS as readonly unknown[]).includes(v);

/** Lecture brute de `get_live_scores` (null : tournoi introuvable ou pas publié). */
export function parseLiveScores(raw: unknown, localNow = Date.now()): LiveScores | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: LiveScores = { clockOffset: 0, goldenPoint: {}, live: {}, reactions: {} };
  if (typeof r.now === "number") out.clockOffset = r.now - localNow;
  for (const d of Array.isArray(r.draws) ? r.draws : []) {
    const x = d as Record<string, unknown>;
    out.goldenPoint[String(x.id)] = x.golden_point === true;
  }
  for (const l of Array.isArray(r.live) ? r.live : []) {
    const snap = parseSnapshot(l as Record<string, unknown>);
    out.live[snap.matchId] = snap;
  }
  for (const c of Array.isArray(r.reactions) ? r.reactions : []) {
    const x = c as Record<string, unknown>;
    if (!isReaction(x.emoji)) continue;
    const id = String(x.match_id);
    out.reactions[id] ??= emptyReactions();
    out.reactions[id][x.emoji] = Number(x.count) || 0;
  }
  return out;
}

/** Direct d'un tournoi : journaux des matchs en cours (et du match demandé), réactions. */
export async function getLiveScores(supabase: TypedSupabaseClient, tournamentId: string, matchId?: string | null): Promise<LiveScores | null> {
  const sentAt = Date.now();
  const { data, error } = await supabase.rpc("get_live_scores", matchId ? { p_tournament_id: tournamentId, p_match_id: matchId } : { p_tournament_id: tournamentId });
  if (error) throw toDataError(error);
  // L'heure du serveur est prise au milieu de l'aller-retour.
  return parseLiveScores(data, sentAt + (Date.now() - sentAt) / 2);
}

/** Applique des opérations au journal d'un match (organisateur, co-organisateurs, arbitres). */
export async function pushLiveOps(
  supabase: TypedSupabaseClient,
  matchId: string,
  device: string,
  ops: readonly LiveOp[],
): Promise<LiveSnapshot & { clockOffset: number }> {
  const sentAt = Date.now();
  const { data, error } = await supabase.rpc("live_push", { p_match_id: matchId, p_device: device, p_ops: ops as unknown as Json });
  if (error) throw toDataError(error);
  const raw = (data ?? {}) as Record<string, unknown>;
  const now = typeof raw.now === "number" ? raw.now : null;
  return { ...parseSnapshot(raw), clockOffset: now === null ? 0 : now - (sentAt + (Date.now() - sentAt) / 2) };
}

export type ReactionResult = { ok: boolean; reason: "cooldown" | "limit" | null; retryIn: number; counts: Record<LiveReaction, number> };

/** Réagit à un match (sans compte : identifiant de l'appareil ; avec compte : limite par utilisateur). */
export async function reactToMatch(supabase: TypedSupabaseClient, matchId: string, emoji: LiveReaction, device: string): Promise<ReactionResult> {
  const { data, error } = await supabase.rpc("react_to_match", { p_match_id: matchId, p_emoji: emoji, p_device: device });
  if (error) throw toDataError(error);
  const raw = (data ?? {}) as Record<string, unknown>;
  const counts = emptyReactions();
  const rawCounts = raw.counts && typeof raw.counts === "object" ? (raw.counts as Record<string, unknown>) : {};
  for (const [key, value] of Object.entries(rawCounts)) if (isReaction(key)) counts[key] = Number(value) || 0;
  const reason = raw.reason === "cooldown" || raw.reason === "limit" ? raw.reason : null;
  return { ok: raw.ok === true, reason, retryIn: Number(raw.retry_in) || 0, counts };
}

/* ---------- Stockage de l'appareil ---------- */

/** Stockage clé / valeur de l'appareil (localStorage sur le site, AsyncStorage dans l'app). */
export type LiveStorage = {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem(key: string): Promise<void> | void;
};

const DEVICE_KEY = "tournaone.device";

/** Identifiant anonyme de l'appareil (créé au premier usage, gardé sur l'appareil). */
export async function deviceId(storage: LiveStorage): Promise<string> {
  try {
    const existing = await storage.getItem(DEVICE_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
    const id = `d${randomId()}`;
    await storage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return `d${randomId()}`;
  }
}

/* ---------- Spectateurs : direct d'un tournoi ---------- */

export type LiveWatchOptions = {
  /** Match affiché : son journal est lu même s'il est terminé (historique) */
  matchId?: string | null;
  /** Relire toutes les 5 s même avec le temps réel (tournoi privé ouvert par son lien : la RLS ne diffuse rien) */
  pollAlways?: boolean;
  onData: (scores: LiveScores) => void;
  /** État de la connexion : temps réel actif, dernière lecture réussie */
  onStatus?: (status: { realtime: boolean; ok: boolean }) => void;
};

/**
 * Suit le direct d'un tournoi : lecture immédiate, puis Supabase Realtime (journaux et réactions du
 * tournoi) ; relecture toutes les 5 s tant que le temps réel n'est pas connecté (ou toujours avec
 * `pollAlways`), et toutes les 30 s par sécurité. Renvoie la fonction d'arrêt.
 */
export function watchLiveScores(supabase: TypedSupabaseClient, tournamentId: string, options: LiveWatchOptions): () => void {
  let stopped = false;
  let current: LiveScores | null = null;
  let realtime = false;
  let ok = true;
  let inflight = false;
  let again = false;
  let lastFetch = 0;

  const status = () => options.onStatus?.({ realtime, ok });
  const emit = () => {
    if (current && !stopped) options.onData({ ...current, live: { ...current.live }, reactions: { ...current.reactions } });
  };

  const refetch = async () => {
    if (stopped) return;
    if (inflight) {
      again = true;
      return;
    }
    inflight = true;
    lastFetch = Date.now();
    try {
      const next = await getLiveScores(supabase, tournamentId, options.matchId);
      if (next && !stopped) {
        current = next;
        emit();
      }
      ok = true;
    } catch {
      ok = false;
    } finally {
      inflight = false;
      status();
      if (again) {
        again = false;
        void refetch();
      }
    }
  };

  let debounce: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => void refetch(), 120);
  };

  const channel: RealtimeChannel = supabase
    .channel(`live-${tournamentId}-${randomId()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "match_live", filter: `tournament_id=eq.${tournamentId}` }, (payload) => {
      const row = payload.new as Record<string, unknown> | undefined;
      const known = row && current ? current.live[String(row.match_id)] : undefined;
      // Nouveau point : appliqué tout de suite ; statut du match changé (même révision) : relecture.
      if (row && current && known && Array.isArray(row.events) && Number(row.revision) > known.revision) {
        current.live[known.matchId] = { ...known, revision: Number(row.revision), events: parseLiveEvents(row.events), device: (row.device as string) ?? null, updatedAt: String(row.updated_at) };
        emit();
      } else {
        soon();
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "match_reaction_counts", filter: `tournament_id=eq.${tournamentId}` }, (payload) => {
      const row = payload.new as Record<string, unknown> | undefined;
      if (row && current && isReaction(row.emoji)) {
        const id = String(row.match_id);
        current.reactions[id] = { ...(current.reactions[id] ?? emptyReactions()), [row.emoji]: Number(row.count) || 0 };
        emit();
      } else soon();
    })
    .subscribe((state) => {
      const was = realtime;
      realtime = state === "SUBSCRIBED";
      if (realtime && !was) void refetch();
      status();
    });

  const timer = setInterval(() => {
    const every = realtime && !options.pollAlways ? 30_000 : LIVE_POLL_SECONDS * 1000;
    if (Date.now() - lastFetch >= every - 250) void refetch();
  }, 1000);
  void refetch();

  return () => {
    stopped = true;
    clearInterval(timer);
    if (debounce) clearTimeout(debounce);
    void supabase.removeChannel(channel);
  };
}

/* ---------- Arbitre : saisie avec file d'attente hors connexion ---------- */

export type ScorerState = {
  loaded: boolean;
  /** Journal affiché : celui du serveur + les opérations en attente */
  events: LiveEvent[];
  /** Opérations pas encore envoyées */
  pending: number;
  /** Dernier envoi ou lecture réussi */
  online: boolean;
  revision: number;
  status: LiveStatus | null;
  /** Le match a été modifié depuis un autre appareil (avertissement à fermer) */
  conflict: boolean;
  /** Erreur bloquante (droits, match terminé…) : clé traduisible */
  error: string | null;
  /** Écart heure du serveur − heure de l'appareil (ms) */
  clockOffset: number;
};

type Stored = { revision: number; events: LiveEvent[]; removed: string[]; pending: LiveOp[] };

/**
 * Saisie LIVE d'un match par l'arbitre. Chaque action devient une opération mise en file sur l'appareil
 * (stockage persistant) puis envoyée dans l'ordre ; sans réseau, le score continue de s'afficher et
 * l'envoi reprend tout seul (nouvel essai toutes les 2 à 15 s, et dès que le réseau revient).
 *
 * Deux appareils sur le même match : la base applique les opérations dans l'ordre d'arrivée (la dernière
 * reçue fait foi) ; un appareil qui voit la révision avancer sans lui affiche « le score a été modifié sur
 * un autre appareil » et adopte le journal du serveur (ses propres opérations en attente passent après).
 */
export class LiveScorer {
  private state: ScorerState = { loaded: false, events: [], pending: 0, online: true, revision: 0, status: null, conflict: false, error: null, clockOffset: 0 };
  private server: { revision: number; events: LiveEvent[]; removed: string[] } = { revision: 0, events: [], removed: [] };
  private queue: LiveOp[] = [];
  private listeners = new Set<() => void>();
  private sending = false;
  private synced = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private delay = 2000;
  private channel: RealtimeChannel | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private realtime = false;
  private stopped = false;
  private device = "";
  private updatedAt = 0;
  private generation = 0;
  private readonly key: string;

  constructor(
    private readonly supabase: TypedSupabaseClient,
    private readonly tournamentId: string,
    private readonly matchId: string,
    private readonly storage: LiveStorage,
  ) {
    this.key = `tournaone.live.${matchId}`;
  }

  getState = (): ScorerState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<ScorerState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  private recompute() {
    const { events } = applyLiveOps(this.server.events, this.queue, this.server.removed);
    this.set({ events, pending: this.queue.length, revision: this.server.revision });
  }

  private async persist() {
    const data: Stored = { ...this.server, pending: this.queue };
    try {
      await this.storage.setItem(this.key, JSON.stringify(data));
    } catch {
      // Stockage indisponible (navigation privée) : la file reste en mémoire.
    }
  }

  /** Charge la file de l'appareil, ouvre le LIVE (le match « à venir » passe « en cours »), s'abonne au temps réel. */
  async start(): Promise<void> {
    this.stopped = false;
    const generation = ++this.generation;
    this.device = await deviceId(this.storage);
    try {
      const raw = await this.storage.getItem(this.key);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Stored>;
        this.server = {
          revision: Number(saved.revision) || 0,
          events: parseLiveEvents(saved.events),
          removed: Array.isArray(saved.removed) ? saved.removed.map(String) : [],
        };
        this.queue = Array.isArray(saved.pending) ? (saved.pending as LiveOp[]) : [];
      }
    } catch {
      this.queue = [];
    }
    // Arrêté (ou relancé) pendant la lecture du stockage : ce démarrage-ci est abandonné.
    if (this.stopped || generation !== this.generation) return;
    this.recompute();
    this.set({ loaded: true });
    this.subscribeRealtime();
    await this.flush();
    this.poll = setInterval(() => {
      if (this.queue.length) void this.flush();
      else if (!this.realtime) void this.refresh();
    }, LIVE_POLL_SECONDS * 1000);
  }

  stop() {
    this.stopped = true;
    this.generation++;
    if (this.retry) clearTimeout(this.retry);
    if (this.poll) clearInterval(this.poll);
    if (this.channel) void this.supabase.removeChannel(this.channel);
    this.channel = null;
    this.poll = null;
    this.retry = null;
  }

  /** Ajoute un événement (point, but, chrono…) à l'heure du serveur. */
  add(input: LiveEventInput) {
    const event = { ...input, id: randomId(), at: Math.max(0, Math.round(Date.now() + this.state.clockOffset)) } as LiveEvent;
    this.enqueue({ op: "add", event });
  }

  /** Annule le dernier événement (hors départs / pauses du chrono). */
  undo() {
    const target = liveUndoTarget(this.state.events);
    if (target) this.enqueue({ op: "remove", id: target.id });
  }

  dismissConflict() {
    this.set({ conflict: false });
  }

  /** À appeler quand le réseau revient (événement `online`, retour au premier plan). */
  wake() {
    this.delay = 2000;
    if (this.queue.length) void this.flush();
    else void this.refresh();
  }

  private enqueue(op: LiveOp) {
    if (this.state.error) return;
    this.queue.push(op);
    this.recompute();
    void this.persist();
    void this.flush();
  }

  /** Adopte le journal du serveur ; `expected` : révision attendue si personne d'autre n'a écrit. */
  private adopt(snap: Pick<LiveSnapshot, "revision" | "events" | "status" | "updatedAt">, expected: number) {
    const other = this.synced && snap.revision > expected;
    this.updatedAt = Date.parse(snap.updatedAt) || this.updatedAt;
    this.synced = true;
    this.server = { revision: snap.revision, events: snap.events, removed: this.server.removed };
    this.set({ status: snap.status, conflict: this.state.conflict || other });
    this.recompute();
  }

  /** Envoie la file dans l'ordre (la première fois sans opération : ouvre le LIVE). */
  async flush(): Promise<void> {
    if (this.sending || this.stopped || this.state.error) return;
    if (this.retry) {
      clearTimeout(this.retry);
      this.retry = null;
    }
    this.sending = true;
    const batch = this.queue.slice(0, 200);
    const sentRevision = this.server.revision;
    try {
      const snap = await pushLiveOps(this.supabase, this.matchId, this.device, batch);
      this.queue = this.queue.slice(batch.length);
      // Les annulations envoyées restent mémorisées : un ajout rejoué plus tard reste annulé.
      for (const op of batch) if (op.op === "remove" && !this.server.removed.includes(op.id)) this.server.removed.push(op.id);
      this.set({ online: true, clockOffset: snap.clockOffset });
      this.adopt(snap, sentRevision + (batch.length ? 1 : 0));
      this.delay = 2000;
      await this.persist();
    } catch (error) {
      this.fail(error);
    } finally {
      this.sending = false;
    }
    if (this.queue.length && this.state.online && !this.stopped && !this.state.error) void this.flush();
  }

  /** Relit le journal sans rien écrire (temps réel absent, statut du match changé). */
  async refresh(): Promise<void> {
    if (this.sending || this.stopped || this.state.error) return;
    try {
      const scores = await getLiveScores(this.supabase, this.tournamentId, this.matchId);
      const snap = scores?.live[this.matchId];
      this.set({ online: true });
      if (snap && !this.queue.length && !this.sending) {
        this.adopt(snap, this.server.revision);
        await this.persist();
      }
    } catch (error) {
      this.fail(error);
    }
  }

  private fail(error: unknown) {
    const e = toDataError(error);
    if (e.kind === "network" || e.kind === "unknown") {
      this.set({ online: false });
      if (!this.retry) {
        this.retry = setTimeout(() => {
          this.retry = null;
          void this.flush();
        }, this.delay);
        this.delay = Math.min(this.delay * 2, 15_000);
      }
      return;
    }
    // Refus définitif (droits, match terminé) : la file est abandonnée.
    this.queue = [];
    this.recompute();
    void this.persist();
    this.set({ online: true, error: e.message });
  }

  /** Efface la copie locale (après la validation du résultat). */
  async clear() {
    try {
      await this.storage.removeItem(this.key);
    } catch {
      // rien à faire
    }
  }

  private subscribeRealtime() {
    this.channel = this.supabase
      .channel(`scorer-${this.matchId}-${randomId()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_live", filter: `match_id=eq.${this.matchId}` }, (payload) => {
        if (this.sending) return;
        const row = payload.new as Record<string, unknown> | undefined;
        const revision = Number(row?.revision);
        if (!row || !Number.isFinite(revision) || this.queue.length) {
          if (this.queue.length) void this.flush();
          return;
        }
        if (revision === this.server.revision) {
          // Même journal touché ensuite : statut du match changé (résultat validé ailleurs…).
          if ((Date.parse(String(row.updated_at)) || 0) > this.updatedAt + 1) void this.refresh();
          return;
        }
        if (revision < this.server.revision) return;
        this.adopt({ revision, events: parseLiveEvents(row.events), status: this.state.status ?? "in_progress", updatedAt: String(row.updated_at) }, this.server.revision);
        void this.persist();
      })
      .subscribe((state) => {
        this.realtime = state === "SUBSCRIBED";
      });
  }
}
