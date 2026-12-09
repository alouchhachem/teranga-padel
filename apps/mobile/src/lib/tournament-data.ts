import { DEFAULT_SITE_URL, registrationUrl } from '@tournois/core';
import {
  getDraw,
  getDrawGeneration,
  getTournament,
  getTournamentBoard,
  getTournamentMatchStats,
  listMyPlayerMatches,
  listDrawTeams,
  listRegistrationRequests,
  listMyRegistrations,
  listWaitlist,
  listTeamContacts,
} from '@tournois/supabase';
import { useLocalSearchParams } from 'expo-router';
import { createContext, useContext } from 'react';

import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';

/**
 * Identifiant du tournoi fourni par `tournoi/[id]/_layout` : sur Android et iOS, un onglet ouvert depuis la barre
 * d'onglets ne reçoit pas les paramètres de la route parente, son `[id]` serait donc vide sans ce relais.
 */
export const TournamentIdContext = createContext('');

/** Identifiant de route (`[id]`, `[drawId]`) sous forme de chaîne. */
export function useRouteParam(name: 'id' | 'drawId' | 'matchId' | 'match' | 'fin' | 'tournoi' | 'tableau' | 'slug' | 'depuis' | 'code'): string {
  const params = useLocalSearchParams<Record<string, string | string[] | undefined>>();
  const tournamentId = useContext(TournamentIdContext);
  const value = params[name];
  const own = Array.isArray(value) ? value[0] : (value ?? '');
  return own || (name === 'id' ? tournamentId : '');
}

/** Tournoi courant (back-office), rechargé à chaque retour sur l'écran. */
export function useTournament(id: string) {
  return useData(`tournoi:${id}`, async () => {
    const tournament = await getTournament(supabase, id);
    if (!tournament || !tournament.myRole) throw { code: 'P0002' };
    return tournament;
  });
}

/** Matchs et matchs à planifier, par tableau (tableau de bord, onglet Matchs). */
export function useMatchStats(id: string) {
  return useData(`matchs:${id}`, () => getTournamentMatchStats(supabase, id));
}

/** Tableau courant, ses équipes classées (TS), ses demandes d'inscription et ses poules. */
export function useDrawWithTeams(drawId: string) {
  return useData(`tableau:${drawId}`, async () => {
    const draw = await getDraw(supabase, drawId);
    if (!draw) throw { code: 'P0002' };
    const [teams, requests, generation, waitlist, contacts] = await Promise.all([
      listDrawTeams(supabase, drawId, draw.kind),
      draw.registrationLink ? listRegistrationRequests(supabase, drawId) : Promise.resolve([]),
      getDrawGeneration(supabase, drawId),
      listWaitlist(supabase, drawId, draw.kind),
      // Origine et contact des équipes : vides pour un arbitre (la base ne les renvoie qu'à l'organisation).
      listTeamContacts(supabase, drawId),
    ]);
    return { draw, teams, requests, generation, waitlist, contacts };
  });
}

/** Tout le tournoi (planning, matchs et scores, tableau de bord), rechargé au retour sur l'écran. */
export function useBoard(id: string) {
  return useData(`board:${id}`, async () => {
    const board = await getTournamentBoard(supabase, id);
    if (!board) throw { code: 'P0002' };
    return board;
  });
}

/** Inscriptions du compte (« Mes demandes d'inscription »), liste d'attente comprise. */
export function useMyRegistrations() {
  return useData('mes-inscriptions', () => listMyRegistrations(supabase));
}

/** Matchs des équipes inscrites par l'utilisateur (« Mes matchs à valider »). */
export function usePlayerMatches() {
  return useData('mes-matchs', () => listMyPlayerMatches(supabase));
}

export function canEditTournament(role: string | null | undefined) {
  return role === 'organizer' || role === 'co_organizer';
}

/** Adresse publique du formulaire d'inscription (site web), partagée depuis l'app. */
export function shareableRegistrationUrl(publicSlug: string, drawId: string) {
  return registrationUrl(process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL, publicSlug, drawId);
}
