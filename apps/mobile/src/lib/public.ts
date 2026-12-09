import {
  DEFAULT_SITE_URL,
  PUBLIC_REFRESH_SECONDS,
  calendarFileName,
  needsLiveRefresh,
  nowLocal,
  publicTournamentPath,
  siteUrl,
  teamCalendar,
  type CoreI18n,
} from '@tournois/core';
import { getPublicTournament, type PublicTournamentResult } from '@tournois/supabase';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';

/*
 * Page publique d'un tournoi dans l'app (lot 6) : lecture (`get_public_tournament`), relecture périodique
 * quand des matchs sont en direct ou prévus aujourd'hui (comme l'écran TV), retour après connexion et
 * fichier d'agenda (.ics) des matchs de l'équipe du joueur.
 */

/** Adresse publique d'un tournoi sur le site (partage, QR code) : sans langue, chacun l'ouvre dans la sienne. */
export function publicTournamentUrl(slug: string): string {
  return siteUrl(process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL, publicTournamentPath(slug));
}

/** Page publique, rechargée au retour sur l'écran et toutes les 30 s si des matchs sont en direct ou prévus aujourd'hui. */
export function usePublicTournament(slug: string) {
  const state = useData(`public:${slug}`, () => getPublicTournament(supabase, slug));
  // Relecture périodique, valable tant que l'écran n'a pas rechargé les données (retour, nouvel essai).
  const [live, setLive] = useState<{ base: PublicTournamentResult | null; value: PublicTournamentResult } | null>(null);
  const [offline, setOffline] = useState(false);
  const loaded = state.data;
  const data = live && live.base === loaded ? live.value : loaded;
  const today = nowLocal().day;
  const refresh = data?.status === 'ok' && needsLiveRefresh(data.data.board, today);
  const loadedRef = useRef(loaded);
  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);

  useEffect(() => {
    if (!refresh) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await getPublicTournament(supabase, slug);
        if (cancelled) return;
        setLive({ base: loadedRef.current, value: next });
        setOffline(false);
      } catch {
        if (!cancelled) setOffline(true);
      } finally {
        if (!cancelled) timer = setTimeout(load, PUBLIC_REFRESH_SECONDS * 1000);
      }
    };
    timer = setTimeout(load, PUBLIC_REFRESH_SECONDS * 1000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, refresh]);

  return { ...state, data, today, refresh, offline };
}

/* ---------- Retour après connexion ---------- */

let pendingPath: string | null = null;

/** Page à rouvrir une fois connecté (« Suivre ce tournoi » sans compte) : le tableau de bord la rouvre. */
export function setPendingPath(path: string | null) {
  pendingPath = path;
}

/** Page en attente (une seule fois). */
export function takePendingPath(): string | null {
  const path = pendingPath;
  pendingPath = null;
  return path;
}

/* ---------- Agenda ---------- */

/**
 * Crée le fichier d'agenda (.ics) des matchs planifiés des équipes du joueur, avec les données relues à
 * l'instant, puis l'ouvre dans la feuille de partage (« Ajouter au calendrier », Agenda, Google Agenda…).
 * Sur le web (Expo web), le fichier est téléchargé. Renvoie `empty` si aucun match n'est planifié.
 */
export async function shareTeamCalendar(i18n: CoreI18n, slug: string, dialogTitle: string): Promise<'shared' | 'empty'> {
  const result = await getPublicTournament(supabase, slug);
  if (result.status !== 'ok') throw new Error('unavailable');
  const { board, userId, venue, city } = result.data;
  const mine = board.teams.filter((t) => !!userId && t.registeredBy === userId).map((t) => t.id);
  const planned = board.matches.some((m) => m.courtId && m.day !== null && (mine.includes(m.teamA ?? '') || mine.includes(m.teamB ?? '')));
  if (!planned) return 'empty';
  const ics = teamCalendar(i18n, board, mine, { url: publicTournamentUrl(slug), venue, city, now: new Date() });
  const name = calendarFileName(board.tournament.name);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'shared';
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(ics);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/calendar', UTI: 'com.apple.ical.ics', dialogTitle });
  return 'shared';
}
