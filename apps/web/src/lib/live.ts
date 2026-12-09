"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { deviceId, LiveScorer, watchLiveScores, type LiveScores, type LiveStorage, type ScorerState } from "@tournois/supabase";
import { createClient } from "@/lib/supabase/client";

/*
 * LIVE scoring côté site (lot 5) : stockage de l'appareil (localStorage), saisie de l'arbitre
 * (`LiveScorer` : file hors connexion, envoi au retour du réseau) et direct des spectateurs
 * (`watchLiveScores` : Supabase Realtime + relecture toutes les 5 s si besoin).
 */

/** localStorage, sans erreur en navigation privée ou stockage bloqué. */
export const webStorage: LiveStorage = {
  getItem: (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // stockage plein ou bloqué : la file reste en mémoire
    }
  },
  removeItem: (key) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // rien
    }
  },
};

const EMPTY: ScorerState = { loaded: false, events: [], pending: 0, online: true, revision: 0, status: null, conflict: false, error: null, clockOffset: 0 };
const noop = () => () => undefined;

/** Saisie LIVE d'un match : état (journal, file, réseau) et actions. */
export function useLiveScorer(tournamentId: string, matchId: string): { state: ScorerState; scorer: LiveScorer | null } {
  // Créé dans le navigateur seulement (le rendu serveur affiche l'état vide).
  const scorer = useMemo(() => (typeof window === "undefined" ? null : new LiveScorer(createClient(), tournamentId, matchId, webStorage)), [tournamentId, matchId]);
  useEffect(() => {
    const s = scorer;
    if (!s) return;
    void s.start();
    const wake = () => s.wake();
    const visible = () => document.visibilityState === "visible" && s.wake();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", visible);
      s.stop();
    };
  }, [scorer]);
  const state = useSyncExternalStore(scorer?.subscribe ?? noop, scorer?.getState ?? (() => EMPTY), () => EMPTY);
  return { state, scorer };
}

/** Direct d'un tournoi (spectateurs, back-office, écran TV). */
export function useLiveScores(
  tournamentId: string | null,
  options: { matchId?: string | null; pollAlways?: boolean } = {},
): { scores: LiveScores | null; realtime: boolean; ok: boolean; receivedAt: number } {
  const [scores, setScores] = useState<LiveScores | null>(null);
  const [status, setStatus] = useState({ realtime: false, ok: true });
  const [receivedAt, setReceivedAt] = useState(0);
  const { matchId = null, pollAlways = false } = options;
  useEffect(() => {
    if (!tournamentId) return;
    return watchLiveScores(createClient(), tournamentId, {
      matchId,
      pollAlways,
      onData: (next) => {
        setScores(next);
        setReceivedAt(Date.now());
      },
      onStatus: setStatus,
    });
  }, [tournamentId, matchId, pollAlways]);
  return { scores, ...status, receivedAt };
}

/** Identifiant anonyme de l'appareil (réactions sans compte). */
export function useDeviceId(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void deviceId(webStorage).then((value) => alive && setId(value));
    return () => {
      alive = false;
    };
  }, []);
  return id;
}

/** Heure courante rafraîchie (chrono, « mis à jour il y a 4 s »). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
