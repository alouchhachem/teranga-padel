import {
  parseCurrency,
  parsePaymentReminders,
  parseReminderResults,
  type Currency,
  type EmailSponsor,
  type PaymentReminderSettings,
  type PaymentRemindersData,
  type ReminderChannel,
  type ReminderKind,
  type ReminderResult,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { toDataError } from "../data-errors";
import { emailSponsors } from "./sponsors";
import { sqlNull } from "./tournaments";

/*
 * Relances de paiement (organisateur et co-organisateurs). Les envois partent de la base : notification Expo
 * (texte écrit par la base) et e-mails par jetons à usage unique, échangés par la route du site
 * `/api/relances/emails` (`takePaymentReminderEmails`). L'historique et les contacts ne sont jamais lisibles
 * directement : tout passe par les fonctions SQL.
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

/** Réglages, joignabilité, historique et prochaine relance de chaque équipe confirmée d'un tableau payant. */
export async function getPaymentReminders(supabase: TypedSupabaseClient, tournamentId: string): Promise<PaymentRemindersData> {
  return parsePaymentReminders(await run(supabase.rpc("get_payment_reminders", { p_tournament_id: tournamentId })));
}

/**
 * Relance des équipes (message null : texte par défaut dans la langue de chacun). Les équipes non dues, sans
 * contact, désinscrites ou déjà relancées dans les 24 h sont renvoyées avec leur statut, sans envoi.
 */
export async function sendPaymentReminders(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  teamIds: string[],
  channel: ReminderChannel = "push_email",
  message: string | null = null,
): Promise<{ results: ReminderResult[]; sent: number }> {
  return parseReminderResults(
    await run(
      supabase.rpc("send_payment_reminders", {
        p_tournament_id: tournamentId,
        p_team_ids: teamIds,
        p_channel: channel,
        p_message: sqlNull(message?.trim() || null),
      }),
    ),
  );
}

/** « Tarifs et relances » : comment payer, date limite, relances automatiques. */
export async function savePaymentReminderSettings(supabase: TypedSupabaseClient, tournamentId: string, settings: PaymentReminderSettings): Promise<void> {
  await run(
    supabase.rpc("set_payment_reminder_settings", {
      p_tournament_id: tournamentId,
      p_instructions: sqlNull(settings.instructions.trim() || null),
      p_deadline: sqlNull(settings.deadline),
      p_auto: settings.auto,
    }),
  );
}

/** Contenu d'un e-mail de relance, échangé contre son jeton (une seule fois). */
export type PaymentReminderEmailItem = {
  secret: string;
  email: string;
  locale: string;
  tournament: string;
  slug: string;
  team: string;
  draw: string | null;
  kind: ReminderKind;
  message: string | null;
  currency: Currency;
  due: number;
  paid: number;
  remaining: number;
  instructions: string | null;
  deadline: string | null;
  sponsors: EmailSponsor[];
  unsubscribeToken: string;
};

/** Le site échange les jetons reçus de la base (clé publique : le jeton est l'autorisation). */
export async function takePaymentReminderEmails(supabase: TypedSupabaseClient, secrets: string[]): Promise<PaymentReminderEmailItem[]> {
  const raw = (await run(supabase.rpc("take_payment_reminder_emails", { p_secrets: secrets }))) as Record<string, unknown>[] | null;
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  return (raw ?? [])
    .filter((x) => s(x.secret) && s(x.email) && s(x.unsubscribe_token))
    .map((x) => ({
      secret: s(x.secret)!,
      email: s(x.email)!,
      locale: s(x.locale) ?? "fr",
      tournament: s(x.tournament) ?? "",
      slug: s(x.slug) ?? "",
      team: s(x.team) ?? "",
      draw: s(x.draw),
      kind: (s(x.kind) ?? "manual") as ReminderKind,
      message: s(x.message),
      currency: parseCurrency(x.currency),
      due: Number(x.due ?? 0),
      paid: Number(x.paid ?? 0),
      remaining: Number(x.remaining ?? 0),
      instructions: s(x.instructions),
      deadline: s(x.deadline),
      sponsors: emailSponsors(supabase, x.sponsors),
      unsubscribeToken: s(x.unsubscribe_token)!,
    }));
}

export type PaymentReminderOptout = { found: false } | { found: true; tournament: string; team: string; optedOut: boolean };

/** Page « Ne plus recevoir les relances » (sans compte) : ouvrir ne change rien. */
export async function getPaymentReminderOptout(supabase: TypedSupabaseClient, token: string): Promise<PaymentReminderOptout> {
  const x = ((await run(supabase.rpc("get_payment_reminder_optout", { p_token: token }))) ?? {}) as Record<string, unknown>;
  if (x.found !== true) return { found: false };
  return { found: true, tournament: String(x.tournament ?? ""), team: String(x.team ?? ""), optedOut: x.opted_out === true };
}

/** « Ne plus recevoir les relances » : plus aucune relance pour cette équipe et ce tournoi. */
export async function optoutPaymentReminders(supabase: TypedSupabaseClient, token: string): Promise<"done" | "unknown"> {
  const x = ((await run(supabase.rpc("optout_payment_reminders", { p_token: token }))) ?? {}) as Record<string, unknown>;
  return x.status === "done" ? "done" : "unknown";
}
