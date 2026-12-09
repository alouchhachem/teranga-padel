import {
  announcementSchema,
  callSettingsSchema,
  parseAnnouncementResult,
  parseCallOverview,
  parseCallResult,
  parseMatchCalls,
  parsePublicAnnouncements,
  type AnnouncementResult,
  type CallOverview,
  type CallResult,
  type CallSettings,
  type MatchCalls,
  type PublicAnnouncement,
} from "@tournois/core";
import type { EmailSponsor } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { emailSponsors } from "./sponsors";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import type { Json } from "../database.types";

/*
 * Appel des équipes et annonces (lot 9). Tout passe par des fonctions SQL security definer : les appels, les
 * envois, les jetons des appareils et les adresses ne sont jamais lisibles directement. Les envois partent de la
 * base (notification Expo, e-mail de secours par le site) ; les apps ne font que déclencher et lire le détail.
 */

async function run<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let result: { data: T; error: unknown };
  try {
    result = await query;
  } catch (error) {
    throw toDataError(error);
  }
  if (result.error) throw toDataError(result.error);
  return result.data;
}

/* ---------- Équipe d'organisation ---------- */

/** « Appeler les équipes » / « Rappeler » (organisateur, co-organisateurs, arbitres). */
export async function callMatch(supabase: TypedSupabaseClient, matchId: string): Promise<CallResult> {
  return parseCallResult(await run(supabase.rpc("call_match", { p_match_id: matchId })));
}

/** Appels d'un match avec le détail par équipe, prévision du prochain appel, délai restant. */
export async function getMatchCalls(supabase: TypedSupabaseClient, matchId: string): Promise<MatchCalls> {
  return parseMatchCalls(await run(supabase.rpc("get_match_calls", { p_match_id: matchId })));
}

/** Matchs déjà appelés d'un tournoi : nombre d'appels et heure du dernier. */
export async function getCallMarks(supabase: TypedSupabaseClient, tournamentId: string): Promise<Record<string, { count: number; lastAt: string }>> {
  const raw = (await run(supabase.rpc("get_call_marks", { p_tournament_id: tournamentId }))) as Record<string, { count?: number; last_at?: string }> | null;
  const out: Record<string, { count: number; lastAt: string }> = {};
  for (const [id, mark] of Object.entries(raw ?? {})) if (mark?.last_at) out[id] = { count: mark.count ?? 1, lastAt: mark.last_at };
  return out;
}

/** Réglages « Appels et annonces » : équipes joignables, rappel automatique, e-mail de secours, annonces. */
export async function getCallOverview(supabase: TypedSupabaseClient, tournamentId: string): Promise<CallOverview> {
  return parseCallOverview(await run(supabase.rpc("get_call_overview", { p_tournament_id: tournamentId })));
}

/** Rappel automatique et e-mail de secours (organisateur, co-organisateurs ; refusé sinon). */
export async function saveCallSettings(supabase: TypedSupabaseClient, tournamentId: string, settings: CallSettings): Promise<CallSettings> {
  const parsed = callSettingsSchema.safeParse(settings);
  if (!parsed.success) throw new DataError("invalid", DATA_ERROR_MESSAGES.invalid);
  const data = await run(
    supabase
      .from("tournaments")
      .update({ call_reminder_minutes: parsed.data.reminderMinutes, call_email_fallback: parsed.data.emailFallback })
      .eq("id", tournamentId)
      .select("call_reminder_minutes, call_email_fallback"),
  );
  if (!data?.length) throw new DataError("forbidden", DATA_ERROR_MESSAGES.forbidden);
  return { reminderMinutes: (data[0].call_reminder_minutes ?? null) as CallSettings["reminderMinutes"], emailFallback: data[0].call_email_fallback };
}

/** Annonce à tous les participants (drawId null) ou à un tableau. */
export async function sendAnnouncement(supabase: TypedSupabaseClient, tournamentId: string, input: { message: string; drawId: string | null }): Promise<AnnouncementResult> {
  const parsed = announcementSchema.safeParse(input);
  if (!parsed.success) throw new DataError("invalid", parsed.error.issues[0]?.message ?? DATA_ERROR_MESSAGES.invalid);
  return parseAnnouncementResult(
    await run(supabase.rpc("send_announcement", { p_tournament_id: tournamentId, p_draw_id: parsed.data.drawId as string, p_message: parsed.data.message })),
  );
}

/** Retire une annonce de la page publique et de l'écran TV. */
export async function hideAnnouncement(supabase: TypedSupabaseClient, announcementId: string): Promise<void> {
  await run(supabase.rpc("hide_announcement", { p_id: announcementId }));
}

/* ---------- Public ---------- */

/** Annonces affichées sur la page publique et l'écran TV (deux derniers jours, 10 au plus). */
export async function getPublicAnnouncements(supabase: TypedSupabaseClient, slug: string): Promise<PublicAnnouncement[]> {
  return parsePublicAnnouncements(await run(supabase.rpc("get_public_announcements", { p_slug: slug })));
}

/* ---------- Joueur : appareils et préférences ---------- */

export type NotificationPrefs = { push: boolean; email: boolean };

export async function getNotificationPrefs(supabase: TypedSupabaseClient, userId: string): Promise<NotificationPrefs> {
  const data = await run(supabase.from("profiles").select("notify_push, notify_email").eq("id", userId).maybeSingle());
  return { push: data?.notify_push ?? true, email: data?.notify_email ?? true };
}

export async function saveNotificationPrefs(supabase: TypedSupabaseClient, userId: string, prefs: NotificationPrefs): Promise<NotificationPrefs> {
  const data = await run(
    supabase.from("profiles").update({ notify_push: prefs.push, notify_email: prefs.email }).eq("id", userId).select("notify_push, notify_email"),
  );
  if (!data?.length) throw new DataError("forbidden", DATA_ERROR_MESSAGES.forbidden);
  return { push: data[0].notify_push, email: data[0].notify_email };
}

/** Enregistre le jeton Expo de l'appareil pour le compte connecté. */
export async function registerPushToken(supabase: TypedSupabaseClient, token: string, platform: "ios" | "android", device: string | null): Promise<void> {
  await run(supabase.rpc("register_push_token", { p_token: token, p_platform: platform, p_device: device as string }));
}

export async function unregisterPushToken(supabase: TypedSupabaseClient, token: string): Promise<void> {
  await run(supabase.rpc("unregister_push_token", { p_token: token }));
}

/** Nombre de téléphones du compte qui reçoivent les notifications. */
export async function myPushDevices(supabase: TypedSupabaseClient): Promise<number> {
  return (await run(supabase.rpc("my_push_devices"))) ?? 0;
}

/* ---------- Site : e-mails de secours ---------- */

export type NotificationEmail = {
  secret: string;
  email: string;
  locale: string;
  title: string;
  body: string;
  kind: "call" | "announcement";
  slug: string;
  matchId: string | null;
  tournament: string;
  reason: string | null;
  /** Sponsors du tournoi (option « e-mails » active) */
  sponsors: EmailSponsor[];
};

/** Échange les jetons à usage unique envoyés par la base contre l'adresse et le texte (une seule fois). */
export async function takeNotificationEmails(supabase: TypedSupabaseClient, secrets: string[]): Promise<NotificationEmail[]> {
  const raw = (await run(supabase.rpc("take_notification_emails", { p_secrets: secrets }))) as (Record<string, string | null> & { sponsors?: unknown })[] | null;
  return (raw ?? [])
    .filter((x) => x.secret && x.email)
    .map((x) => ({
      secret: x.secret!,
      email: x.email!,
      locale: x.locale ?? "fr",
      title: x.title ?? "",
      body: x.body ?? "",
      kind: x.kind === "announcement" ? "announcement" : "call",
      slug: x.slug ?? "",
      matchId: x.match_id ?? null,
      tournament: x.tournament ?? "",
      reason: x.reason ?? null,
      sponsors: emailSponsors(supabase, x.sponsors),
    }));
}

/** Compte rendu de l'envoi : envoyé, ou non envoyé (envoi non configuré / échec). */
export async function finishNotificationEmails(
  supabase: TypedSupabaseClient,
  results: { secret: string; sent: boolean; reason?: "disabled" | "failed" }[],
): Promise<number> {
  if (!results.length) return 0;
  return (await run(supabase.rpc("finish_notification_emails", { p_results: results as unknown as Json }))) ?? 0;
}
