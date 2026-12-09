import { parseCurrency, parseReceiptResult, type Currency, type EmailSponsor, type ReceiptResendResult } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { toDataError } from "../data-errors";
import { emailSponsors } from "./sponsors";

/*
 * Reçus de paiement par e-mail (organisateur et co-organisateurs). Le reçu part de la base (case cochée à
 * l'encaissement : `recordPayment(…, { sendReceipt: true })`, ou « Renvoyer le reçu ») ; la route du site
 * `/api/recus/emails` échange ensuite les jetons à usage unique contre le contenu (`takePaymentReceiptEmails`).
 * Réglage, destinataires et reçus envoyés : `getPaymentReminders(…).receipts`.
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

/** « Renvoyer le reçu » (3 par paiement et par 24 h ; jamais pour un paiement annulé ou remboursé). */
export async function resendPaymentReceipt(supabase: TypedSupabaseClient, paymentId: string): Promise<ReceiptResendResult> {
  return parseReceiptResult(await run(supabase.rpc("resend_payment_receipt", { p_payment_id: paymentId })));
}

/** « Tarifs et relances » : case « Envoyer un reçu par e-mail » cochée par défaut (ou non). */
export async function savePaymentReceiptSettings(supabase: TypedSupabaseClient, tournamentId: string, receiptsByDefault: boolean): Promise<void> {
  await run(supabase.rpc("set_payment_receipt_settings", { p_tournament_id: tournamentId, p_default: receiptsByDefault }));
}

/** Contenu d'un e-mail de reçu, échangé contre son jeton (une seule fois). */
export type PaymentReceiptEmailItem = {
  secret: string;
  email: string;
  locale: string;
  number: string;
  tournament: string;
  slug: string;
  startsOn: string;
  endsOn: string;
  venue: string | null;
  city: string | null;
  team: string;
  draw: string | null;
  players: string[];
  amount: number;
  method: string;
  paidOn: string;
  collectedBy: string | null;
  currency: Currency;
  due: number | null;
  waived: boolean;
  paidTotal: number;
  sponsors: EmailSponsor[];
};

/** Le site échange les jetons reçus de la base (clé publique : le jeton est l'autorisation). */
export async function takePaymentReceiptEmails(supabase: TypedSupabaseClient, secrets: string[]): Promise<PaymentReceiptEmailItem[]> {
  const raw = (await run(supabase.rpc("take_payment_receipt_emails", { p_secrets: secrets }))) as Record<string, unknown>[] | null;
  const s = (v: unknown) => (typeof v === "string" && v ? v : null);
  const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  return (raw ?? [])
    .filter((x) => s(x.secret) && s(x.email) && s(x.number))
    .map((x) => ({
      secret: s(x.secret)!,
      email: s(x.email)!,
      locale: s(x.locale) ?? "fr",
      number: s(x.number)!,
      tournament: s(x.tournament) ?? "",
      slug: s(x.slug) ?? "",
      startsOn: s(x.starts_on) ?? "",
      endsOn: s(x.ends_on) ?? s(x.starts_on) ?? "",
      venue: s(x.venue),
      city: s(x.city),
      team: s(x.team) ?? "",
      draw: s(x.draw),
      players: Array.isArray(x.players) ? x.players.filter((p): p is string => typeof p === "string") : [],
      amount: n(x.amount) ?? 0,
      method: s(x.method) ?? "other",
      paidOn: s(x.paid_on) ?? "",
      collectedBy: s(x.collected_by),
      currency: parseCurrency(x.currency),
      due: n(x.due),
      waived: x.waived === true,
      paidTotal: n(x.paid_total) ?? 0,
      sponsors: emailSponsors(supabase, x.sponsors),
    }));
}
