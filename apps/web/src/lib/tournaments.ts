import "server-only";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import {
  getDraw,
  getTournament,
  listDrawTeams,
  listFollowedTournaments,
  listMyTournaments,
  getDrawGeneration,
  getTournamentMatchStats,
  getTournamentBoard,
  listMyPlayerMatches,
  listRegistrationRequests,
  listMyRegistrations,
  listWaitlist,
  getPaymentsData,
  toDataError,
  listTeamContacts,
} from "@tournois/supabase";
import type { DrawKind } from "@tournois/core";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/*
 * Lecture des tournois côté serveur (Server Components). Lectures de requête (cookies) :
 * à appeler sous un <Suspense>. `cache` évite de refaire la requête dans une même page
 * (menu latéral + contenu).
 */

/** Résultat d'une lecture : données, ou message d'erreur français (réseau…). */
export type Loaded<T> = { data: T; error: null } | { data: null; error: string };

async function load<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
  // Requête toujours faite au moment de la demande (le client Supabase lit l'heure : jetons, expiration).
  await connection();
  try {
    return { data: await fn(), error: null };
  } catch (error) {
    return { data: null, error: toDataError(error).message };
  }
}

export const loadMyTournaments = cache(async () => {
  await connection();
  await requireUser();
  const supabase = await createClient();
  return load(() => listMyTournaments(supabase));
});

/** Tournois suivis (page publique « Suivre ce tournoi »). */
export const loadFollowedTournaments = cache(async () => {
  await connection();
  await requireUser();
  const supabase = await createClient();
  return load(() => listFollowedTournaments(supabase));
});

/** Tournoi dont l'utilisateur est membre ; 404 sinon. */
export const loadTournament = cache(async (id: string) => {
  await connection();
  await requireUser();
  const supabase = await createClient();
  const result = await load(() => getTournament(supabase, id));
  if (!result.error && (!result.data || !result.data.myRole)) notFound();
  return result as Loaded<NonNullable<Awaited<ReturnType<typeof getTournament>>>>;
});

export const loadDraw = cache(async (drawId: string) => {
  await connection();
  await requireUser();
  const supabase = await createClient();
  const result = await load(() => getDraw(supabase, drawId));
  if (!result.error && !result.data) notFound();
  return result as Loaded<NonNullable<Awaited<ReturnType<typeof getDraw>>>>;
});

export const loadDrawTeams = cache(async (drawId: string, kind: DrawKind) => {
  await connection();
  const supabase = await createClient();
  return load(() => listDrawTeams(supabase, drawId, kind));
});

/** Poules et matchs d'un tableau. */
export const loadDrawGeneration = cache(async (drawId: string) => {
  await connection();
  const supabase = await createClient();
  return load(() => getDrawGeneration(supabase, drawId));
});

/** Demandes d'inscription d'un tableau (organisateurs et arbitres). */
export const loadRegistrationRequests = cache(async (drawId: string) => {
  await connection();
  const supabase = await createClient();
  return load(() => listRegistrationRequests(supabase, drawId));
});

/** Matchs et matchs à planifier, par tableau. */
export const loadMatchStats = cache(async (tournamentId: string) => {
  await connection();
  const supabase = await createClient();
  return load(() => getTournamentMatchStats(supabase, tournamentId));
});

/** Tout le tournoi (planning, matchs et scores, tableau de bord). */
export const loadBoard = cache(async (tournamentId: string) => {
  await connection();
  const supabase = await createClient();
  return load(() => getTournamentBoard(supabase, tournamentId));
});

/** Matchs des équipes inscrites par l'utilisateur (« Mes matchs à valider »). */
export const loadMyPlayerMatches = cache(async () => {
  await connection();
  await requireUser();
  const supabase = await createClient();
  return load(() => listMyPlayerMatches(supabase));
});

/** Liste d'attente d'un tableau (équipe d'organisation). */
/** Origine et contact des équipes d'un tableau (organisateur et co-organisateurs ; vide pour les autres). */
export async function loadTeamContacts(drawId: string) {
  await connection();
  const supabase = await createClient();
  return listTeamContacts(supabase, drawId);
}

export async function loadWaitlist(drawId: string, kind: DrawKind) {
  await requireUser();
  const supabase = await createClient();
  return load(() => listWaitlist(supabase, drawId, kind));
}

/** Inscriptions du compte connecté, tous tournois (« Mes demandes d'inscription »). */
export async function loadMyRegistrations() {
  await requireUser();
  const supabase = await createClient();
  return load(() => listMyRegistrations(supabase));
}

/** Paiements du tournoi (organisateur et co-organisateurs ; la base ne renvoie rien aux autres). */
export const loadPayments = cache(async (tournamentId: string) => {
  await connection();
  await requireUser();
  const supabase = await createClient();
  return load(() => getPaymentsData(supabase, tournamentId));
});
