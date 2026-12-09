"use server";

import { refresh } from "next/cache";
import {
  createTournamentSchema,
  displaySettingsSchema,
  predictionSettingsSchema,
  type PredictionSettings,
  publicPageSchema,
  publicSlugSchema,
  type DisplaySettings,
  type PublicPageSettings,
  drawSchema,
  isSportId,
  teamSchema,
  tournamentSettingsSchema,
  validateFields,
  POOL_METHODS,
  buildDrawGeneration,
  closingDateFromInput,
  validateRegistration,
  type DrawKind,
  type PoolMethod,
  type RegistrationFormValues,
  duplicateTournamentSchema,
} from "@tournois/core";
import {
  cancelRegistration,
  clearDrawGeneration,
  listDrawTeams,
  registerTeam,
  reviewRegistration,
  saveDrawGeneration,
  setDrawRegistration,
  swapPoolTeams,
  createTournament,
  deleteDraw,
  deleteTeam,
  getDraw,
  getTournament,
  publishTournament,
  saveDraw,
  saveDisplaySettings,
  savePredictionSettings,
  savePublicPage,
  setTournamentPublished,
  saveTeam,
  setDrawTeamsPublic,
  toDataError,
  updateTournamentSettings,
  addWaitlistTeam,
  duplicateTournament,
  reorderWaitlist,
  setWaitlistAutoAccept,
} from "@tournois/supabase";
import { createClient } from "@/lib/supabase/server";
import { notifyRegistrationDecisions } from "@/lib/registration-mail";
import { notifyWaitlistPromotions } from "@/lib/waitlist-mail";

/*
 * Server Actions du back-office. Les formulaires sont des Client Components qui envoient un objet ;
 * chaque action revalide avec le même schéma zod que le client (@tournois/core), puis appelle les
 * requêtes partagées : les droits sont vérifiés par la base (RLS). Après une écriture, `refresh()`
 * met à jour les Server Components de la page.
 */

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> };

const fail = (error: unknown): ActionResult<never> => ({ ok: false, error: toDataError(error).message });

async function client() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
  if (!data?.claims) throw new Error("session");
  return supabase;
}

async function guarded<T>(fn: (supabase: Awaited<ReturnType<typeof createClient>>) => Promise<T>): Promise<ActionResult<T>> {
  let supabase;
  try {
    supabase = await client();
  } catch {
    return { ok: false, error: "errors.data.sessionExpired" };
  }
  try {
    return { ok: true, data: await fn(supabase) };
  } catch (error) {
    if (error instanceof FieldErrors) return { ok: false, fieldErrors: error.errors };
    return fail(error);
  }
}

export async function createTournamentAction(values: unknown): Promise<ActionResult<string>> {
  const parsed = validateFields(createTournamentSchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  return guarded((supabase) => createTournament(supabase, parsed.data));
}

export async function updateTournamentAction(id: string, values: unknown): Promise<ActionResult> {
  const parsed = validateFields(tournamentSettingsSchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  const result = await guarded((supabase) => updateTournamentSettings(supabase, id, parsed.data));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

export async function publishTournamentAction(id: string): Promise<ActionResult> {
  const result = await guarded((supabase) => publishTournament(supabase, id));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/** Crée (drawId null) ou modifie un tableau : le contexte (sport, dates) est relu en base. */
export async function saveDrawAction(tournamentId: string, drawId: string | null, values: unknown): Promise<ActionResult<string>> {
  return guarded(async (supabase) => {
    const tournament = await getTournament(supabase, tournamentId);
    if (!tournament || !isSportId(tournament.sport)) throw toDataError({ code: "P0002" });
    const parsed = validateFields(
      drawSchema({ sport: tournament.sport, startsOn: tournament.startsOn, endsOn: tournament.endsOn }),
      values,
    );
    if (!parsed.success) throw new FieldErrors(parsed.errors);
    const id = await saveDraw(supabase, tournamentId, drawId, parsed.data);
    // Effectif augmenté : des équipes ont pu sortir de la liste d'attente.
    if (drawId) await notifyWaitlistPromotions(supabase, drawId);
    refresh();
    return id;
  });
}

export async function deleteDrawAction(drawId: string): Promise<ActionResult> {
  const result = await guarded((supabase) => deleteDraw(supabase, drawId));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

export async function setTeamsPublicAction(drawId: string, value: boolean): Promise<ActionResult> {
  const result = await guarded((supabase) => setDrawTeamsPublic(supabase, drawId, value));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/** Crée (teamId null) ou modifie une équipe ; le type du tableau est relu en base. */
export async function saveTeamAction(drawId: string, teamId: string | null, values: unknown): Promise<ActionResult<string>> {
  return guarded(async (supabase) => {
    const draw = await getDraw(supabase, drawId);
    if (!draw) throw toDataError({ code: "P0002" });
    const parsed = validateFields(teamSchema(draw.kind as DrawKind), values);
    if (!parsed.success) throw new FieldErrors(parsed.errors);
    const id = await saveTeam(supabase, drawId, teamId, parsed.data);
    refresh();
    return id;
  });
}

/** Supprime une équipe ; une place libérée fait monter la liste d'attente (e-mail au joueur promu). */
export async function deleteTeamAction(teamId: string, drawId?: string): Promise<ActionResult> {
  const result = await guarded(async (supabase) => {
    await deleteTeam(supabase, teamId);
    await notifyWaitlistPromotions(supabase, drawId);
  });
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/* ---------- Lot 2 : inscriptions par lien et génération ---------- */

/** Accepte ou refuse une demande d'inscription ; e-mail de validation / refus (compte ou contact sans compte). */
export async function reviewRegistrationAction(teamId: string, accept: boolean, drawId?: string): Promise<ActionResult> {
  const result = await guarded(async (supabase) => {
    await reviewRegistration(supabase, teamId, accept);
    await notifyRegistrationDecisions(supabase, drawId);
    // Refus d'une équipe sortie de la liste d'attente : la suivante est promue.
    if (!accept) await notifyWaitlistPromotions(supabase, drawId);
  });
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/** Ouverture manuelle et date de clôture (saisie « 2026-11-20T18:00 », heure de Paris) du lien. */
export async function setDrawRegistrationAction(drawId: string, open: boolean, closesAt: string): Promise<ActionResult> {
  const iso = closesAt.trim() ? closingDateFromInput(closesAt) : null;
  if (closesAt.trim() && !iso) return { ok: false, error: "errors.data.invalidClosingDate" };
  const result = await guarded((supabase) => setDrawRegistration(supabase, drawId, open, iso));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/**
 * Génère (ou régénère) les poules et les matchs : le serveur relit les équipes confirmées et refait
 * le calcul de l'aperçu (même méthode, même graine), puis enregistre en une transaction.
 */
export async function generateDrawAction(drawId: string, options: { method: string; protectSeeds: boolean; seed: number }): Promise<ActionResult> {
  if (!(POOL_METHODS as readonly string[]).includes(options.method) || !Number.isInteger(options.seed)) {
    return { ok: false, error: "errors.data.unknownPoolMethod" };
  }
  const result = await guarded(async (supabase) => {
    const draw = await getDraw(supabase, drawId);
    if (!draw) throw toDataError({ code: "P0002" });
    const teams = await listDrawTeams(supabase, drawId, draw.kind as DrawKind);
    const plan = buildDrawGeneration(teams, { pools: draw.poolCount, qualified: draw.qualifiedCount, consolation: draw.consolation }, {
      method: options.method as PoolMethod,
      protectSeeds: options.protectSeeds,
      seed: options.seed,
    });
    await saveDrawGeneration(supabase, drawId, plan.pools.map((p) => p.map((t) => t.id)), plan.matches);
  });
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

export async function swapPoolTeamsAction(teamA: string, teamB: string): Promise<ActionResult> {
  const result = await guarded((supabase) => swapPoolTeams(supabase, teamA, teamB));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

export async function clearDrawGenerationAction(drawId: string): Promise<ActionResult> {
  const result = await guarded((supabase) => clearDrawGeneration(supabase, drawId));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/** Demande d'inscription par lien (compte connecté) ; `waitlist` : en liste d'attente si le tableau est complet. */
export async function registerTeamAction(drawId: string, kind: string, values: unknown, waitlist = false): Promise<ActionResult<string>> {
  if (kind !== "single" && kind !== "double" && kind !== "team") return { ok: false, error: "errors.data.unknownDraw" };
  const parsed = validateRegistration(kind, values as RegistrationFormValues);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  const result = await guarded((supabase) => registerTeam(supabase, drawId, parsed.data, { waitlist: waitlist === true }));
  if (result.ok) refresh();
  return result;
}

export async function cancelRegistrationAction(teamId: string): Promise<ActionResult> {
  const result = await guarded((supabase) => cancelRegistration(supabase, teamId));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/** Réglages de l'affichage sur écran (organisateur et co-organisateurs ; la base vérifie les droits). */
export async function saveDisplaySettingsAction(tournamentId: string, values: unknown): Promise<ActionResult<DisplaySettings>> {
  const parsed = validateFields(displaySettingsSchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  return guarded((supabase) => saveDisplaySettings(supabase, tournamentId, parsed.data as DisplaySettings));
}

/** Réglages de la page publique et adresse de la page (organisateur et co-organisateurs ; la base vérifie les droits). */
export async function savePublicPageAction(
  tournamentId: string,
  values: unknown,
  slug: string,
): Promise<ActionResult<{ page: PublicPageSettings; publicSlug: string }>> {
  const parsed = validateFields(publicPageSchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  const parsedSlug = publicSlugSchema.safeParse(slug);
  if (!parsedSlug.success) return { ok: false, fieldErrors: { slug: parsedSlug.error.issues[0]?.message ?? "errors.validation.publicSlug" } };
  const result = await guarded((supabase) => savePublicPage(supabase, tournamentId, parsed.data as PublicPageSettings, parsedSlug.data));
  if (result.ok) refresh();
  return result;
}

/** Réglages des pronostics (organisateur et co-organisateurs ; la base vérifie les droits et la forme). */
export async function savePredictionSettingsAction(tournamentId: string, values: unknown): Promise<ActionResult<PredictionSettings>> {
  const parsed = validateFields(predictionSettingsSchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  const result = await guarded((supabase) => savePredictionSettings(supabase, tournamentId, parsed.data as PredictionSettings));
  if (result.ok) refresh();
  return result;
}

/** Publie ou dépublie le tournoi (statut affiché dans les réglages de la page publique). */
export async function setTournamentPublishedAction(tournamentId: string, published: boolean): Promise<ActionResult> {
  const result = await guarded((supabase) => setTournamentPublished(supabase, tournamentId, published));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/* ---------- Liste d'attente et duplication ---------- */

/** Ajoute une équipe en liste d'attente (tableau complet) ; le type du tableau est relu en base. */
export async function addWaitlistTeamAction(drawId: string, values: unknown): Promise<ActionResult<string>> {
  return guarded(async (supabase) => {
    const draw = await getDraw(supabase, drawId);
    if (!draw) throw toDataError({ code: "P0002" });
    const parsed = validateFields(teamSchema(draw.kind as DrawKind), values);
    if (!parsed.success) throw new FieldErrors(parsed.errors);
    const id = await addWaitlistTeam(supabase, drawId, parsed.data);
    refresh();
    return id;
  });
}

/** Nouvel ordre de la liste d'attente. */
export async function reorderWaitlistAction(drawId: string, teamIds: string[]): Promise<ActionResult> {
  if (!Array.isArray(teamIds) || teamIds.some((id) => typeof id !== "string")) return { ok: false, error: "errors.data.invalid" };
  const result = await guarded((supabase) => reorderWaitlist(supabase, drawId, teamIds));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/** Option « Accepter automatiquement depuis la liste d'attente ». */
export async function setWaitlistAutoAcceptAction(drawId: string, value: boolean): Promise<ActionResult> {
  const result = await guarded((supabase) => setWaitlistAutoAccept(supabase, drawId, value === true));
  if (result.ok) refresh();
  return result.ok ? { ok: true, data: undefined } : result;
}

/**
 * Envoie les e-mails en attente des joueurs promus et des décisions (validation / refus, y compris celles prises
 * dans l'app) à l'ouverture de l'écran Équipes par l'organisation.
 */
export async function flushWaitlistNotificationsAction(drawId: string): Promise<ActionResult> {
  const result = await guarded(async (supabase) => {
    await notifyWaitlistPromotions(supabase, drawId);
    await notifyRegistrationDecisions(supabase, drawId);
  });
  return result.ok ? { ok: true, data: undefined } : result;
}

/** Duplique un tournoi (organisateur ou co-organisateur) ; renvoie l'id du brouillon créé. */
export async function duplicateTournamentAction(sourceId: string, values: unknown): Promise<ActionResult<string>> {
  const parsed = validateFields(duplicateTournamentSchema, values);
  if (!parsed.success) return { ok: false, fieldErrors: parsed.errors };
  return guarded((supabase) => duplicateTournament(supabase, sourceId, parsed.data));
}

/* Erreurs de validation levées à l'intérieur de `guarded`. */
class FieldErrors extends Error {
  constructor(readonly errors: Record<string, string>) {
    super("validation");
  }
}
