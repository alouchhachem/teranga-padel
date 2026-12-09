import { formatDateShort, localFromIso, minutesToTime, nowLocal, phaseLabel, DRAW_PHASES, type CoreI18n, type DrawPhase, type SportId } from '@tournois/core';
import { listFollowedTournaments, listMyTournaments, searchPublicTournaments, type FollowedTournamentRow, type PublicTournamentSummary } from '@tournois/supabase';
import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';

/**
 * Données affichées par le tableau de bord : tournois organisés (lot 1), tournois suivis et carte
 * « En direct » d'un tournoi suivi (lot 6, bouton « Suivre » de la page publique).
 */

/** Tournoi suivi en cours (carte « En direct »), sans score de match. */
export type LiveTournament = {
  id: string;
  slug: string;
  name: string;
  sport: SportId;
  city: string;
  club: string | null;
  /** Jour en cours (1 = premier jour) */
  currentDay: number;
  totalDays: number;
  /** Phase en cours, ex. « Demi-finales » */
  phase: string;
  teamCount: number;
  /** Heure de la finale, ex. « 17:00 » ; `null` si inconnue */
  finalTime: string | null;
};

/** Tournoi organisé par l'utilisateur (tuile). */
export type OrganizedTournament =
  | { id: string; name: string; status: 'draft' }
  | { id: string; name: string; status: 'published'; registeredTeams: number; maxTeams: number };

/** Tournoi suivi (ligne de liste). */
export type FollowedTournament = {
  id: string;
  slug: string;
  name: string;
  sport: SportId;
  city: string;
  /** Prochaine échéance lisible, ex. « Auj. 15:30 » ou « 22 nov. » */
  nextLabel: string;
  /** Échéance du jour : mise en valeur */
  soon: boolean;
};

/** Résultat de recherche (tournois publics uniquement). */
export type PublicTournament = PublicTournamentSummary;

export type DashboardData = {
  live: LiveTournament | null;
  organized: OrganizedTournament[];
  followed: FollowedTournament[];
  /** Nombre total de tournois suivis (la liste n'en montre que quelques-uns) */
  followedCount: number;
};

/** Prochaine échéance d'un tournoi suivi : « Auj. 15:30 », sinon la date (prochain match, ou début du tournoi). */
function nextLabel(i18n: CoreI18n, row: FollowedTournamentRow, today: string): { label: string; soon: boolean } {
  if (row.nextStartsAt) {
    const local = localFromIso(row.nextStartsAt);
    if (local.day === today) return { label: i18n.t('mobile.home.today', { time: minutesToTime(local.minutes) }), soon: true };
    return { label: formatDateShort(i18n.locale, local.day, false), soon: false };
  }
  const day = row.startsOn > today ? row.startsOn : row.endsOn;
  return { label: formatDateShort(i18n.locale, day, false), soon: false };
}

/** Carte « En direct » : premier tournoi suivi avec des matchs en cours. */
function liveCard(i18n: CoreI18n, row: FollowedTournamentRow, today: string): LiveTournament {
  const phases = row.livePhases.filter((p): p is DrawPhase => (DRAW_PHASES as readonly string[]).includes(p));
  const phase = phases.sort((a, b) => DRAW_PHASES.indexOf(b) - DRAW_PHASES.indexOf(a))[0];
  const start = new Date(`${row.startsOn}T00:00:00Z`).getTime();
  const total = Math.round((new Date(`${row.endsOn}T00:00:00Z`).getTime() - start) / 86_400_000) + 1;
  const current = Math.min(total, Math.max(1, Math.round((new Date(`${today}T00:00:00Z`).getTime() - start) / 86_400_000) + 1));
  const final = row.finalStartsAt ? localFromIso(row.finalStartsAt) : null;
  return {
    id: row.id,
    slug: row.publicSlug,
    name: row.name,
    sport: row.sport,
    city: row.city,
    club: row.venue,
    currentDay: current,
    totalDays: total,
    phase: phase ? phaseLabel(i18n, phase) : '—',
    teamCount: row.teamCount,
    finalTime: final ? (final.day === today ? minutesToTime(final.minutes) : `${formatDateShort(i18n.locale, final.day, false)} ${minutesToTime(final.minutes)}`) : null,
  };
}

/** Tableau de bord de l'utilisateur connecté : tournois organisés et suivis (rechargés au retour sur l'écran). */
export function useDashboardData(
  userId: string | null,
  i18n: CoreI18n,
): DashboardData & { loading: boolean; error: string | null; reload: () => void } {
  const { data, loading, error, reload } = useData(`dashboard:${userId}`, async () => {
    if (!userId) return { organized: [], followed: [] as FollowedTournamentRow[] };
    const [mine, followed] = await Promise.all([listMyTournaments(supabase), listFollowedTournaments(supabase)]);
    return {
      organized: mine.map<OrganizedTournament>((t) =>
        t.status === 'draft'
          ? { id: t.id, name: t.name, status: 'draft' }
          : { id: t.id, name: t.name, status: 'published', registeredTeams: t.registeredTeams, maxTeams: t.plannedTeams },
      ),
      followed,
    };
  });
  const today = nowLocal().day;
  const rows = data?.followed ?? [];
  const liveRow = rows.find((r) => r.liveCount > 0);
  return {
    live: liveRow ? liveCard(i18n, liveRow, today) : null,
    organized: data?.organized ?? [],
    followed: rows.slice(0, 5).map((r) => ({ id: r.id, slug: r.publicSlug, name: r.name, sport: r.sport, city: r.city, ...nextLabelFields(i18n, r, today) })),
    followedCount: rows.length,
    loading,
    error,
    reload,
  };
}

function nextLabelFields(i18n: CoreI18n, row: FollowedTournamentRow, today: string) {
  const { label, soon } = nextLabel(i18n, row, today);
  return { nextLabel: label, soon };
}

/** Recherche de tournois publics (nom, club, ville ; sport), relancée 300 ms après la saisie. */
export function usePublicTournamentSearch(query: string, sport: SportId | null, version = 0): { results: PublicTournament[]; loading: boolean; error: boolean } {
  const [state, setState] = useState<{ key: string; results: PublicTournament[]; error: boolean } | null>(null);
  const key = `${query.trim()}|${sport ?? ''}|${version}`;
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const results = await searchPublicTournaments(supabase, { query, sport, limit: 30 });
        if (!cancelled) setState({ key, results, error: false });
      } catch {
        if (!cancelled) setState({ key, results: [], error: true });
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, query, sport]);
  return { results: state?.results ?? [], loading: state?.key !== key, error: state?.key === key && state.error };
}
