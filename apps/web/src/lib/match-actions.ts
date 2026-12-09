"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { isIsoDate, isTime, matchScoreSchema, MATCH_FINISHES, timeToMinutes } from "@tournois/core";
import {
  clearMatchResult,
  reportMatchScore,
  respondMatchScore,
  saveMatchResult,
  scheduleMatches,
  setDayHours,
  setDrawsMatchMinutes,
  setMatchLive,
  setPlayerScoreEntry,
  toDataError,
  type MatchResultInput,
  type ScheduleItem,
} from "@tournois/supabase";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/tournament-actions";

/*
 * Server Actions du planning et des scores (lots 3 et 4). Les entrées sont revalidées (zod) puis
 * envoyées aux fonctions SQL, qui vérifient les droits (organisateur / co-organisateur pour le planning,
 * + arbitres pour les scores, joueurs pour leurs propres matchs si l'option est active).
 */

async function guarded<T>(fn: (supabase: Awaited<ReturnType<typeof createClient>>) => Promise<T>): Promise<ActionResult<T>> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
  if (!data?.claims) return { ok: false, error: "errors.data.sessionExpired" };
  try {
    const result = await fn(supabase);
    refresh();
    return { ok: true, data: result };
  } catch (error) {
    return { ok: false, error: toDataError(error).message };
  }
}

const invalid = { ok: false, error: "errors.data.invalid" } as const;

const placementSchema = z.object({ courtId: z.uuid(), day: z.string().refine(isIsoDate), start: z.number().int().min(0).max(2 * 24 * 60) });
const scheduleSchema = z
  .array(
    z.object({
      matchId: z.uuid(),
      placement: placementSchema.nullable(),
      duration: z.number().int().min(5).max(600).nullable().optional(),
    }),
  )
  .max(1000);

/** Place, déplace, retire des matchs (placement manuel, automatique, retard). */
export async function scheduleMatchesAction(tournamentId: string, items: ScheduleItem[]): Promise<ActionResult<number>> {
  const parsed = scheduleSchema.safeParse(items);
  if (!parsed.success) return invalid;
  return guarded((supabase) => scheduleMatches(supabase, tournamentId, parsed.data));
}

/** Durée standard d'un match (tableaux choisis). */
export async function setStandardDurationAction(drawIds: string[], minutes: number): Promise<ActionResult<void>> {
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240 || !drawIds.every((id) => z.uuid().safeParse(id).success)) return invalid;
  return guarded((supabase) => setDrawsMatchMinutes(supabase, drawIds, minutes));
}

/** Plage horaire d'un jour. */
export async function setDayHoursAction(tournamentId: string, day: string, first: string, last: string): Promise<ActionResult<void>> {
  if (!isIsoDate(day) || !isTime(first) || !isTime(last)) return invalid;
  if (timeToMinutes(last) <= timeToMinutes(first)) return { ok: false, error: "errors.sql.lastMatchBeforeFirst" };
  return guarded((supabase) => setDayHours(supabase, tournamentId, day, first, last));
}

const resultSchema = z.object({
  score: matchScoreSchema.nullable(),
  finish: z.enum(MATCH_FINISHES),
  winner: z.uuid().nullable(),
});

/** Score final ou correction (organisateur, co-organisateurs, arbitres). */
export async function saveMatchResultAction(matchId: string, input: MatchResultInput): Promise<ActionResult<void>> {
  const parsed = resultSchema.safeParse(input);
  if (!parsed.success) return invalid;
  return guarded((supabase) => saveMatchResult(supabase, matchId, parsed.data));
}

export async function clearMatchResultAction(matchId: string): Promise<ActionResult<void>> {
  return guarded((supabase) => clearMatchResult(supabase, matchId));
}

/** Bouton LIVE : le match passe « en cours » (ou revient « à venir »). */
export async function setMatchLiveAction(matchId: string, live: boolean): Promise<ActionResult<void>> {
  return guarded((supabase) => setMatchLive(supabase, matchId, live));
}

export async function setPlayerScoreEntryAction(tournamentId: string, value: boolean): Promise<ActionResult<void>> {
  return guarded((supabase) => setPlayerScoreEntry(supabase, tournamentId, value));
}

/** Un joueur propose le score de son match. */
export async function reportMatchScoreAction(matchId: string, input: MatchResultInput): Promise<ActionResult<void>> {
  const parsed = resultSchema.safeParse(input);
  if (!parsed.success) return invalid;
  return guarded((supabase) => reportMatchScore(supabase, matchId, parsed.data));
}

/** L'équipe adverse confirme ou conteste. */
export async function respondMatchScoreAction(matchId: string, accept: boolean): Promise<ActionResult<void>> {
  return guarded((supabase) => respondMatchScore(supabase, matchId, accept));
}
