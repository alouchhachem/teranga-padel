/**
 * Inscription sans compte : validation du formulaire public (équipe, e-mail de contact obligatoire, téléphone
 * facultatif, conditions acceptées, champ piège), origine d'une équipe vue par l'organisation, adresses
 * (création de compte pré-remplie, annulation par lien) et e-mails (confirmation, validation / refus).
 *
 * Les limites anti-abus sont appliquées par la base (`register_team_guest`) ; elles sont rappelées ici pour
 * l'affichage et les tests.
 */
import { emailSchema } from "./validation";
import { emailLayout, escapeHtml, type EmailContent } from "./feedback";
import { msg, type CoreI18n } from "./i18n";
import { entryFeeLabel, formatMoney, teamDue, type Currency, type EntryFee } from "./payments";
import { paymentInfoLines } from "./payment-reminders";
import { validateRegistration, type RegistrationFormValues } from "./registration";
import type { DrawKind } from "./draws";
import type { TeamInput } from "./tournament-schemas";

export const GUEST_LIMITS = {
  /** Demandes en attente (ou en liste d'attente) au plus, par e-mail et par tableau */
  pendingPerEmail: 3,
  /** Demandes par heure et par appareil */
  perDeviceHour: 10,
  /** Demandes par heure et par adresse IP */
  perIpHour: 20,
  /** Demandes par jour et par e-mail */
  perEmailDay: 5,
} as const;

/** Formulaire sans compte : l'équipe et le téléphone, plus l'e-mail, l'acceptation et le champ piège. */
export type GuestRegistrationFormValues = RegistrationFormValues & {
  email: string;
  acceptTerms: boolean;
  /** Champ piège, invisible : une personne le laisse vide. */
  website: string;
};

export type GuestRegistrationInput = TeamInput & { contactPhone: string | null; email: string };

/** Valide le formulaire sans compte (mêmes règles d'équipe qu'avec un compte). */
export function validateGuestRegistration(
  kind: DrawKind,
  values: GuestRegistrationFormValues,
): { success: true; data: GuestRegistrationInput } | { success: false; errors: Record<string, string> } {
  const base = validateRegistration(kind, values);
  const email = emailSchema.safeParse(values.email ?? "");
  const errors: Record<string, string> = base.success ? {} : { ...base.errors };
  if (!email.success) errors.email = email.error.issues[0]?.message ?? msg("errors.validation.emailInvalid");
  if (values.acceptTerms !== true) errors.acceptTerms = msg("errors.validation.acceptTerms");
  if (!base.success || !email.success || values.acceptTerms !== true) return { success: false, errors };
  return { success: true, data: { ...base.data, email: email.data.toLowerCase() } };
}

/** Le champ piège est rempli : la demande vient d'un robot. */
export function isHoneypotFilled(values: Pick<GuestRegistrationFormValues, "website">): boolean {
  return (values.website ?? "").trim() !== "";
}

/**
 * Origine d'une équipe, vue par l'organisation : inscrite sans compte, sans compte puis rattachée à un compte
 * créé avec le même e-mail, avec un compte, ou saisie par l'organisation.
 */
export type TeamOrigin = "guest" | "linked" | "account" | "manual";

export function isTeamOrigin(value: unknown): value is TeamOrigin {
  return value === "guest" || value === "linked" || value === "account" || value === "manual";
}

/** « Sans compte », « Sans compte → compte créé », « Compte », « Saisie par l'organisation ». */
export function teamOriginLabel(i18n: CoreI18n, origin: TeamOrigin): string {
  return i18n.t(`core.teamOrigin.${origin}`);
}

/** Contact d'une équipe (organisation seulement). */
export type TeamContact = { origin: TeamOrigin; email: string | null; phone: string | null };

/** Page de création de compte, e-mail pré-rempli, retour ensuite sur `next`. */
export function signUpPath(email: string, next: string | null): string {
  const params = new URLSearchParams({ email });
  if (next) params.set("suivant", next);
  return `/inscription?${params}`;
}

/** Page d'annulation d'une demande sans compte (jeton du lien). */
export function cancelRegistrationPath(token: string): string {
  return `/annuler-inscription/${token}`;
}

/** Jeton d'annulation : 64 caractères hexadécimaux. */
export function isCancelToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** Identifiant aléatoire d'un appareil (limite anti-abus), 8 à 64 caractères [A-Za-z0-9_-]. */
export function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}

/** « Inscription : 20 000 F CFA (10 000 F CFA par joueur), à régler… » ; null pour un tableau gratuit. */
export function registrationFeeLine(i18n: CoreI18n, fee: EntryFee | null, currency: Currency, playerCount: number): string | null {
  if (!fee || !(fee.amount > 0)) return null;
  const due = teamDue(fee, playerCount);
  return i18n.t("emails.guestRegistration.fee", {
    per: fee.per === "player" && due !== null ? "player" : "team",
    due: formatMoney(i18n.locale, due ?? fee.amount, currency),
    fee: entryFeeLabel(i18n, fee, currency),
  });
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

function notYouFooter(i18n: CoreI18n, cancelUrl: string): string {
  return `<p style="margin:20px 0 0;font-size:13px;color:#4A5B5A">${escapeHtml(i18n.t("emails.guestRegistration.notYou"))} <a href="${escapeHtml(cancelUrl)}" style="color:#0F6B3A">${escapeHtml(i18n.t("emails.guestRegistration.cancel"))}</a></p>`;
}

/** E-mail de confirmation d'une demande sans compte (dans la langue de la page d'inscription). */
export function guestRegistrationEmail(
  i18n: CoreI18n,
  data: {
    team: string;
    players: string[];
    draw: string;
    tournament: string;
    waitlisted: boolean;
    fee: EntryFee | null;
    currency: Currency;
    /** « Comment payer » et date limite (tableau payant) */
    instructions?: string | null;
    deadline?: string | null;
    signUpUrl: string;
    cancelUrl: string;
  },
): EmailContent {
  const t = i18n.t;
  const subject = t(data.waitlisted ? "emails.guestRegistration.subjectWaitlist" : "emails.guestRegistration.subject", {
    tournament: data.tournament,
    draw: data.draw,
  });
  const name = firstName(data.players[0] ?? "");
  const hello = name ? t("emails.guestRegistration.hello", { name }) : t("emails.guestRegistration.helloNoName");
  const players = data.players.join(", ");
  const intro = t(data.waitlisted ? "emails.guestRegistration.waitlisted" : "emails.guestRegistration.pending", {
    team: data.team,
    players: players || data.team,
    draw: data.draw,
    tournament: data.tournament,
  });
  const fee = registrationFeeLine(i18n, data.fee, data.currency, data.players.length);
  const follow = t("emails.guestRegistration.follow");
  const create = t("emails.guestRegistration.createAccount");
  const signature = t("emails.guestRegistration.signature");
  const notYou = `${t("emails.guestRegistration.notYou")} ${t("emails.guestRegistration.cancel")} : ${data.cancelUrl}`;
  const pay = fee ? paymentInfoLines(i18n, data) : [];
  const paragraphs = [hello, intro, ...(fee ? [fee] : []), ...pay, follow];
  return {
    subject,
    text: [...paragraphs.flatMap((p) => [p, ""]), `${create} : ${data.signUpUrl}`, "", signature, "", notYou].join("\n"),
    html: emailLayout(
      paragraphs.map((text) => ({ text })),
      { href: data.signUpUrl, label: create },
      `<p style="margin:0 0 12px">${escapeHtml(signature)}</p>${notYouFooter(i18n, data.cancelUrl)}`,
    ),
  };
}

/** E-mail de validation ou de refus d'une demande (compte ou contact d'une équipe sans compte). */
export function registrationDecisionEmail(
  i18n: CoreI18n,
  data: {
    name: string;
    team: string;
    playerCount: number;
    draw: string;
    tournament: string;
    accepted: boolean;
    /** Équipe sans compte : invitation à créer un compte */
    guest: boolean;
    fee: EntryFee | null;
    currency: Currency;
    /** « Comment payer » et date limite (tableau payant) */
    instructions?: string | null;
    deadline?: string | null;
    /** Page du tournoi (ou « Mes inscriptions » pour un compte) */
    url: string;
    /** Création de compte pré-remplie (équipe sans compte) */
    signUpUrl: string | null;
  },
): EmailContent {
  const t = i18n.t;
  const values = { team: data.team, draw: data.draw, tournament: data.tournament };
  const subject = t(data.accepted ? "emails.registrationDecision.subjectAccepted" : "emails.registrationDecision.subjectRejected", values);
  const name = firstName(data.name);
  const hello = name ? t("emails.guestRegistration.hello", { name }) : t("emails.guestRegistration.helloNoName");
  const intro = t(data.accepted ? "emails.registrationDecision.accepted" : "emails.registrationDecision.rejected", values);
  const fee = data.accepted ? registrationFeeLine(i18n, data.fee, data.currency, data.playerCount) : null;
  const follow = data.accepted && data.guest ? t("emails.registrationDecision.guestFollow") : null;
  const signature = t("emails.guestRegistration.signature");
  const link =
    data.guest && data.accepted && data.signUpUrl
      ? { href: data.signUpUrl, label: t("emails.guestRegistration.createAccount") }
      : { href: data.url, label: t(data.guest ? "emails.registrationDecision.openTournament" : "emails.registrationDecision.openRegistration") };
  const pay = fee ? paymentInfoLines(i18n, data) : [];
  const paragraphs = [hello, intro, ...(fee ? [fee] : []), ...pay, ...(follow ? [follow] : [])];
  return {
    subject,
    text: [...paragraphs.flatMap((p) => [p, ""]), `${link.label} : ${link.href}`, "", signature].join("\n"),
    html: emailLayout(
      paragraphs.map((text) => ({ text })),
      link,
      `<p style="margin:0 0 12px">${escapeHtml(signature)}</p>`,
    ),
  };
}
