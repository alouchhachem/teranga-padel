import { isTeamOrigin, parseCurrency, type Currency, type DrawKind, type EntryFee, type GuestRegistrationInput, type TeamContact, type TeamStatus } from "@tournois/core";
import type { TypedSupabaseClient } from "../client";
import { DataError, toDataError } from "../data-errors";
import { sqlNull } from "./tournaments";

/*
 * Inscription sans compte : demande (register_team_guest, anon), e-mail de confirmation (jeton à usage unique
 * échangé par le site), annulation par lien, contacts des équipes (organisation seulement), rattachement au
 * compte vérifié, e-mails de validation / refus. Toutes les règles sont vérifiées par la base.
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

export type GuestRegistrationResult = {
  /** null : champ piège rempli, rien n'a été créé */
  teamId: string | null;
  status: "pending" | "waitlisted";
  /** Jeton à usage unique (1 h) que le site échange contre l'adresse pour envoyer la confirmation */
  mailToken: string | null;
};

/** Envoie une demande sans compte. `website` : champ piège (vide pour une personne). */
export async function registerTeamGuest(
  supabase: TypedSupabaseClient,
  drawId: string,
  input: GuestRegistrationInput,
  options: { locale: string; device: string; website?: string; waitlist?: boolean; acceptTerms: boolean },
): Promise<GuestRegistrationResult> {
  const data = (await run(
    supabase.rpc("register_team_guest", {
      p_draw_id: drawId,
      p_name: sqlNull(input.name),
      p_seed: sqlNull(input.seed),
      p_players: input.players.map((p) => ({ full_name: p.name, seed: p.seed })),
      p_email: input.email,
      p_phone: sqlNull(input.contactPhone),
      p_accept_terms: options.acceptTerms,
      p_locale: options.locale,
      p_device: options.device,
      p_website: options.website ?? "",
      p_waitlist: options.waitlist === true,
    }),
  )) as Record<string, unknown> | null;
  if (!data) throw new DataError("unknown", "errors.data.registrationNotSaved");
  return {
    teamId: typeof data.team_id === "string" ? data.team_id : null,
    status: data.status === "waitlisted" ? "waitlisted" : "pending",
    mailToken: typeof data.mail_token === "string" ? data.mail_token : null,
  };
}

/** Récapitulatif d'une équipe pour ses e-mails et la page d'annulation. */
export type TeamMailSummary = {
  teamId: string;
  team: string;
  teamName: string | null;
  players: string[];
  teamStatus: TeamStatus;
  drawId: string;
  draw: string;
  kind: DrawKind;
  tournament: string;
  publicSlug: string;
  startsOn: string;
  endsOn: string;
  city: string;
  fee: EntryFee | null;
  currency: Currency;
  /** « Comment payer » et date limite (tableau payant) */
  paymentInstructions: string | null;
  paymentDeadline: string | null;
};

function mapSummary(r: Record<string, unknown>): TeamMailSummary {
  const amount = r.entry_fee == null ? null : Number(r.entry_fee);
  return {
    teamId: String(r.team_id ?? ""),
    team: String(r.team ?? ""),
    teamName: typeof r.team_name === "string" ? r.team_name : null,
    players: Array.isArray(r.players) ? r.players.map(String) : [],
    teamStatus: (r.status as TeamStatus) ?? "pending",
    drawId: String(r.draw_id ?? ""),
    draw: String(r.draw ?? ""),
    kind: (r.kind as DrawKind) ?? "double",
    tournament: String(r.tournament ?? ""),
    publicSlug: String(r.public_slug ?? ""),
    startsOn: String(r.starts_on ?? ""),
    endsOn: String(r.ends_on ?? ""),
    city: String(r.city ?? ""),
    fee: amount !== null && amount > 0 ? { amount, per: r.entry_fee_per === "player" ? "player" : "team" } : null,
    currency: parseCurrency(r.currency),
    paymentInstructions: typeof r.payment_instructions === "string" ? r.payment_instructions : null,
    paymentDeadline: typeof r.payment_deadline === "string" ? r.payment_deadline : null,
  };
}

export type GuestRegistrationMail = TeamMailSummary & { email: string; locale: string; phone: string | null; cancelToken: string };

/**
 * Échange le jeton d'e-mail (une seule fois, dans l'heure) contre l'adresse, la langue, le récapitulatif et un
 * lien d'annulation. null : jeton inconnu, expiré ou déjà utilisé. Appelé par le site, qui envoie l'e-mail.
 */
export async function takeGuestRegistrationEmail(supabase: TypedSupabaseClient, token: string): Promise<GuestRegistrationMail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const r = (await run(supabase.rpc("take_guest_registration_email", { p_token: token }))) as Record<string, unknown> | null;
  if (!r || typeof r.email !== "string" || typeof r.cancel_token !== "string") return null;
  return { ...mapSummary(r), email: r.email, locale: String(r.locale ?? "fr"), phone: typeof r.phone === "string" ? r.phone : null, cancelToken: r.cancel_token };
}

export type GuestRegistrationInfo =
  | { status: "unknown" }
  | (TeamMailSummary & { status: "ok"; canCancel: boolean; inPool: boolean });

/** Demande d'un lien d'annulation (sans l'e-mail ni le téléphone). */
export async function getGuestRegistration(supabase: TypedSupabaseClient, token: string): Promise<GuestRegistrationInfo> {
  const r = (await run(supabase.rpc("get_guest_registration", { p_token: token }))) as Record<string, unknown> | null;
  if (!r || r.found !== true) return { status: "unknown" };
  return { ...mapSummary(r), status: "ok", canCancel: r.can_cancel === true, inPool: r.in_pool === true };
}

export type GuestCancelResult = { status: "cancelled" | "unknown" | "in_pool" | "rejected"; drawId: string | null };

/** Annule la demande du lien (usage unique). Une place libérée fait monter la liste d'attente (en base). */
export async function cancelGuestRegistration(supabase: TypedSupabaseClient, token: string): Promise<GuestCancelResult> {
  const r = (await run(supabase.rpc("cancel_guest_registration", { p_token: token }))) as Record<string, unknown> | null;
  const status = r?.status;
  return {
    status: status === "cancelled" || status === "in_pool" || status === "rejected" ? status : "unknown",
    drawId: typeof r?.draw_id === "string" ? r.draw_id : null,
  };
}

/**
 * Contacts et origine des équipes d'un tableau, par équipe : organisateur et co-organisateurs seulement (la base
 * renvoie une liste vide aux autres membres). Une erreur donne une liste vide : la page reste utilisable.
 */
export async function listTeamContacts(supabase: TypedSupabaseClient, drawId: string): Promise<Record<string, TeamContact>> {
  let rows: Record<string, unknown>[] = [];
  try {
    rows = ((await run(supabase.rpc("get_team_contacts", { p_draw_id: drawId }))) ?? []) as Record<string, unknown>[];
  } catch {
    return {};
  }
  const out: Record<string, TeamContact> = {};
  for (const r of rows) {
    if (typeof r.team_id !== "string") continue;
    out[r.team_id] = {
      origin: isTeamOrigin(r.origin) ? r.origin : "manual",
      email: typeof r.email === "string" ? r.email : null,
      phone: typeof r.phone === "string" ? r.phone : null,
    };
  }
  return out;
}

/** Rattache au compte connecté ses équipes inscrites sans compte (e-mail vérifié seulement). Ne lève jamais. */
export async function claimGuestRegistrations(supabase: TypedSupabaseClient): Promise<number> {
  try {
    return Number((await run(supabase.rpc("claim_guest_registrations"))) ?? 0);
  } catch {
    return 0;
  }
}

/** E-mail de validation ou de refus à envoyer. */
export type RegistrationNotification = TeamMailSummary & {
  id: string;
  accepted: boolean;
  email: string;
  locale: string;
  displayName: string;
  guest: boolean;
};

/**
 * E-mails de décision d'un tableau, pas encore envoyés : marqués envoyés et renvoyés (organisateurs et
 * co-organisateurs). À n'appeler que si l'envoi d'e-mails est configuré.
 */
export async function takeRegistrationNotifications(supabase: TypedSupabaseClient, drawId: string): Promise<RegistrationNotification[]> {
  const rows = ((await run(supabase.rpc("take_registration_notifications", { p_draw_id: drawId }))) ?? []) as Record<string, unknown>[];
  return rows.map((r) => ({
    ...mapSummary(r),
    id: String(r.id),
    accepted: r.decision === "confirmed",
    email: String(r.email ?? ""),
    locale: String(r.locale ?? "fr"),
    displayName: String(r.display_name ?? ""),
    guest: r.guest === true,
  }));
}
