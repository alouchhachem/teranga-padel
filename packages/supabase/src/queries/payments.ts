import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  buildPaymentsBoard,
  isPaymentMethod,
  parseCurrency,
  playersTeamName,
  type Currency,
  type EntryFee,
  type FeeUnit,
  type PaymentMethod,
  type PaymentRecord,
  type PaymentsBoard,
  type TeamStatusForPayments,
} from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DATA_ERROR_MESSAGES, DataError, toDataError } from "../data-errors";
import { sqlNull } from "./tournaments";

/*
 * Suivi des paiements (organisateur et co-organisateurs : la RLS ne renvoie rien aux autres, les fonctions
 * d'écriture refusent). Prix publics : get_entry_fees (page publique, formulaire d'inscription).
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

function feeOf(amount: number | string | null, per: string): EntryFee | null {
  if (amount === null || amount === undefined) return null;
  const n = Number(amount);
  return Number.isFinite(n) && n > 0 ? { amount: n, per: per === "player" ? "player" : "team" } : null;
}

export type PaymentsData = {
  tournamentId: string;
  currency: Currency;
  board: PaymentsBoard;
  /** Tableaux (dans l'ordre) et leur prix, pour « Tarifs des tableaux » */
  draws: { id: string; name: string; fee: EntryFee | null }[];
  /** Un paiement actif existe : la monnaie ne peut plus être changée */
  currencyLocked: boolean;
};

/** Tableau des paiements d'un tournoi : équipes, dus, paiements (actifs et annulés), exonérations, totaux. */
export async function getPaymentsData(supabase: TypedSupabaseClient, tournamentId: string): Promise<PaymentsData> {
  const [tournament, payments, waivers] = await Promise.all([
    run(
      supabase
        .from("tournaments")
        .select("id, currency, draws(id, name, kind, starts_on, entry_fee, entry_fee_per, teams(id, name, status, position, team_players(slot, full_name)))")
        .eq("id", tournamentId)
        .single(),
    ),
    run(
      supabase
        .from("payments")
        .select("id, team_id, draw_id, team_label, draw_label, amount, method, paid_on, note, created_by_name, created_at, updated_by_name, cancelled_at, cancelled_by_name, cancel_reason, receipt_number")
        .eq("tournament_id", tournamentId)
        .order("created_at"),
    ),
    run(supabase.from("team_payment_waivers").select("team_id").eq("tournament_id", tournamentId).eq("waived", true)),
  ]);
  if (!tournament) throw new DataError("not_found", DATA_ERROR_MESSAGES.not_found);
  const currency = parseCurrency(tournament.currency);
  const draws = [...tournament.draws].sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.name.localeCompare(b.name, "fr"));
  const records: PaymentRecord[] = (payments ?? []).map((p) => ({
    id: p.id,
    teamId: p.team_id,
    drawId: p.draw_id,
    teamLabel: p.team_label,
    drawLabel: p.draw_label,
    amount: Number(p.amount),
    method: (isPaymentMethod(p.method) ? p.method : "other") as PaymentMethod,
    paidOn: p.paid_on,
    note: p.note,
    createdByName: p.created_by_name,
    createdAt: p.created_at,
    updatedByName: p.updated_by_name,
    cancelledAt: p.cancelled_at,
    cancelledByName: p.cancelled_by_name,
    cancelReason: p.cancel_reason === "refunded" ? "refunded" : p.cancel_reason === "cancelled" ? "cancelled" : null,
    receiptNumber: p.receipt_number,
  }));
  const board = buildPaymentsBoard({
    currency,
    draws: draws.map((d) => ({
      id: d.id,
      name: d.name,
      fee: feeOf(d.entry_fee, d.entry_fee_per),
      teams: [...d.teams]
        .sort((a, b) => a.position - b.position)
        .map((t) => {
          const players = [...t.team_players].sort((a, b) => a.slot - b.slot);
          return {
            id: t.id,
            name: playersTeamName({ name: t.name, players }),
            status: t.status as TeamStatusForPayments,
            playerCount: d.kind === "single" ? 1 : d.kind === "double" ? 2 : players.length,
          };
        }),
    })),
    payments: records,
    waivedTeamIds: (waivers ?? []).map((w) => w.team_id),
  });
  return {
    tournamentId,
    currency,
    board,
    draws: draws.map((d) => ({ id: d.id, name: d.name, fee: feeOf(d.entry_fee, d.entry_fee_per) })),
    currencyLocked: records.some((p) => !p.cancelledAt),
  };
}

/**
 * Enregistre un paiement (acompte ou solde). Renvoie son id. `sendReceipt` : la base envoie aussi le reçu par e-mail
 * (compte qui a inscrit l'équipe, sinon contact ; rien sans adresse).
 */
export async function recordPayment(
  supabase: TypedSupabaseClient,
  teamId: string,
  input: { amount: number; method: PaymentMethod; paidOn: string; note: string | null; sendReceipt?: boolean },
): Promise<string> {
  return (await run(
    supabase.rpc("record_payment", {
      p_team_id: teamId,
      p_amount: input.amount,
      p_method: input.method,
      p_paid_on: input.paidOn,
      p_note: sqlNull(input.note?.trim() || null),
      p_send_receipt: input.sendReceipt === true,
    }),
  )) as string;
}

/** Corrige un paiement (montant, moyen, date, note). */
export async function updatePayment(
  supabase: TypedSupabaseClient,
  paymentId: string,
  input: { amount: number; method: PaymentMethod; paidOn: string; note: string | null },
): Promise<void> {
  await run(
    supabase.rpc("update_payment", {
      p_payment_id: paymentId,
      p_amount: input.amount,
      p_method: input.method,
      p_paid_on: input.paidOn,
      p_note: sqlNull(input.note?.trim() || null),
    }),
  );
}

/** Annule un paiement (erreur de saisie) ou le marque remboursé ; il reste dans l'historique. */
export async function cancelPayment(supabase: TypedSupabaseClient, paymentId: string, reason: "cancelled" | "refunded" = "cancelled"): Promise<void> {
  await run(supabase.rpc("cancel_payment", { p_payment_id: paymentId, p_reason: reason }));
}

/** « Remettre à pas payé » : annule tous les paiements de l'équipe et son exonération. */
export async function resetTeamPayments(supabase: TypedSupabaseClient, teamId: string): Promise<number> {
  return ((await run(supabase.rpc("reset_team_payments", { p_team_id: teamId }))) ?? 0) as number;
}

/** « Offert / exonéré ». */
export async function setTeamPaymentWaived(supabase: TypedSupabaseClient, teamId: string, waived: boolean): Promise<void> {
  await run(supabase.rpc("set_team_payment_waived", { p_team_id: teamId, p_waived: waived }));
}

/** « Tarifs des tableaux » : monnaie du tournoi et prix de chaque tableau (null : gratuit). */
export async function savePaymentSettings(
  supabase: TypedSupabaseClient,
  tournamentId: string,
  currency: Currency,
  fees: { drawId: string; amount: number | null; per: FeeUnit }[],
): Promise<void> {
  await run(
    supabase.rpc("set_payment_settings", {
      p_tournament_id: tournamentId,
      p_currency: currency,
      p_fees: fees.map((f) => ({ draw_id: f.drawId, amount: f.amount, per: f.per })),
    }),
  );
}

export type PublicEntryFees = {
  currency: Currency;
  fees: Record<string, EntryFee>;
  /** « Comment payer » (null : non renseigné) */
  instructions: string | null;
  /** Date limite de paiement (AAAA-MM-JJ) */
  deadline: string | null;
};

/** Prix d'inscription publics d'un tournoi publié (page publique, formulaire d'inscription). */
export async function getEntryFees(supabase: TypedSupabaseClient, slug: string): Promise<PublicEntryFees | null> {
  const data = (await run(supabase.rpc("get_entry_fees", { p_slug: slug }))) as {
    currency?: string;
    fees?: Record<string, { amount: number; per: string }>;
    instructions?: string | null;
    deadline?: string | null;
  } | null;
  if (!data) return null;
  const fees: Record<string, EntryFee> = {};
  for (const [drawId, fee] of Object.entries(data.fees ?? {})) {
    const parsed = feeOf(fee?.amount ?? null, fee?.per ?? "team");
    if (parsed) fees[drawId] = parsed;
  }
  return {
    currency: parseCurrency(data.currency),
    fees,
    instructions: typeof data.instructions === "string" && data.instructions ? data.instructions : null,
    deadline: typeof data.deadline === "string" ? data.deadline : null,
  };
}

function randomId() {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Mise à jour en continu entre co-organisateurs : Supabase Realtime sur les paiements et les exonérations du
 * tournoi (changements filtrés par la RLS), relecture toutes les `pollMs` en secours. `onChange` est appelé
 * (au plus une fois toutes les 400 ms) quand quelque chose a changé. Renvoie la fonction d'arrêt.
 */
export function watchPayments(supabase: TypedSupabaseClient, tournamentId: string, onChange: () => void, pollMs = 30_000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      onChange();
    }, 400);
  };
  const filter = `tournament_id=eq.${tournamentId}`;
  let channel: RealtimeChannel | null = null;
  let stopped = false;
  // Tables lisibles seulement par l'équipe d'organisation : le jeton de la session doit être transmis au temps réel
  // avant l'abonnement (sinon il est refusé comme visiteur).
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
    } catch {
      // Sans jeton : la relecture périodique prend le relais.
    }
    if (stopped) return;
    channel = supabase
      .channel(`paiements-${tournamentId}-${randomId()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "payments", filter }, soon)
      .on("postgres_changes", { event: "*", schema: "public", table: "team_payment_waivers", filter }, soon)
      .subscribe();
  })();
  const poll = setInterval(onChange, pollMs);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    clearInterval(poll);
    if (channel) void supabase.removeChannel(channel);
  };
}
