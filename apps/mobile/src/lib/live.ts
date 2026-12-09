import AsyncStorage from '@react-native-async-storage/async-storage';
import { deviceId, LiveScorer, watchLiveScores, type LiveScores, type LiveStorage, type ScorerState } from '@tournois/supabase';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/*
 * LIVE scoring dans l'app (lot 5) : file des points de l'arbitre gardée dans AsyncStorage (envoi au retour du
 * réseau, au retour au premier plan, et par nouvel essai automatique), direct des spectateurs par Supabase
 * Realtime avec relecture toutes les 5 s si le temps réel n'est pas disponible.
 */

export const appStorage: LiveStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

const EMPTY: ScorerState = { loaded: false, events: [], pending: 0, online: true, revision: 0, status: null, conflict: false, error: null, clockOffset: 0 };

/** Saisie LIVE d'un match : état (journal, file, réseau) et actions. */
export function useLiveScorer(tournamentId: string, matchId: string): { state: ScorerState; scorer: LiveScorer } {
  const scorer = useMemo(() => new LiveScorer(supabase, tournamentId, matchId, appStorage), [tournamentId, matchId]);
  useEffect(() => {
    void scorer.start();
    const app = AppState.addEventListener('change', (s) => s === 'active' && scorer.wake());
    const online = () => scorer.wake();
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('online', online);
    return () => {
      app.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('online', online);
      scorer.stop();
    };
  }, [scorer]);
  const state = useSyncExternalStore(scorer.subscribe, scorer.getState, () => EMPTY);
  return { state, scorer };
}

/** Direct d'un tournoi (spectateurs, liste des matchs). */
export function useLiveScores(tournamentId: string | null, options: { matchId?: string | null; pollAlways?: boolean } = {}) {
  const [scores, setScores] = useState<LiveScores | null>(null);
  const [status, setStatus] = useState({ realtime: false, ok: true });
  const [receivedAt, setReceivedAt] = useState(0);
  const { matchId = null, pollAlways = false } = options;
  useEffect(() => {
    if (!tournamentId) return;
    return watchLiveScores(supabase, tournamentId, {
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
    void deviceId(appStorage).then((value) => alive && setId(value));
    return () => {
      alive = false;
    };
  }, []);
  return id;
}

/** Heure courante rafraîchie (chrono, « mis à jour il y a 4 s »). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
