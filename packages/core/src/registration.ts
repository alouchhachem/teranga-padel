/**
 * Inscriptions par lien : adresse publique du formulaire, état d'ouverture d'un tableau,
 * validation du formulaire (équipe selon le sport + téléphone de contact facultatif).
 */
import { z } from "zod";
import { participantNoun, type DrawKind } from "./draws";
import { intlTag, msg, type CoreI18n } from "./i18n";
import type { TeamFormValues } from "./team-form";
import { teamSchema, validateFields, type TeamInput } from "./tournament-schemas";
import { maxChars } from "./zod-messages";

/**
 * Statut d'une équipe : demande d'inscription en attente, confirmée (compte dans l'effectif), refusée, ou en
 * liste d'attente (tableau complet ; ne compte nulle part tant qu'elle n'est pas promue).
 */
export type TeamStatus = "pending" | "confirmed" | "rejected" | "waitlisted";
export const TEAM_STATUSES = ["pending", "confirmed", "rejected", "waitlisted"] as const;

/** « En attente de validation », « Inscription acceptée », « Inscription refusée », « Liste d'attente ». */
export function teamStatusLabel(i18n: CoreI18n, status: TeamStatus): string {
  return i18n.t(`core.teamStatus.${status}`);
}

export const REGISTRATION_LIMITS = {
  /** Demandes en attente au plus, par compte et par tableau */
  pendingPerAccount: 3,
} as const;

/** Adresse du site utilisée pour les liens partagés depuis l'app (surchargée par EXPO_PUBLIC_SITE_URL). */
export const DEFAULT_SITE_URL = "https://tournaone.com";

/** Chemin du formulaire public d'inscription d'un tableau. */
export function registrationPath(publicSlug: string, drawId: string): string {
  return `/t/${publicSlug}/inscription/${drawId}`;
}

export function registrationUrl(siteUrl: string, publicSlug: string, drawId: string): string {
  return `${siteUrl.replace(/\/+$/, "")}${registrationPath(publicSlug, drawId)}`;
}

/**
 * État des inscriptions par lien d'un tableau :
 * - `disabled` : le tableau n'utilise pas le lien d'inscription ;
 * - `unpublished` : le tournoi n'est pas encore publié ;
 * - `closed` : fermées à la main ; `expired` : date de clôture passée ;
 * - `full` : autant d'équipes confirmées que de places ;
 * - `open` : les demandes sont acceptées.
 */
export type RegistrationState = "open" | "closed" | "expired" | "full" | "disabled" | "unpublished";

export function registrationState(
  draw: { registrationLink: boolean; registrationOpen: boolean; registrationClosesAt: string | null; teamCount: number; confirmedTeams: number },
  published: boolean,
  now: Date = new Date(),
): RegistrationState {
  if (!draw.registrationLink) return "disabled";
  if (!published) return "unpublished";
  if (!draw.registrationOpen) return "closed";
  if (draw.registrationClosesAt && new Date(draw.registrationClosesAt).getTime() <= now.getTime()) return "expired";
  if (draw.confirmedTeams >= draw.teamCount) return "full";
  return "open";
}

/** Phrase d'état pour l'organisateur et pour le formulaire public. */
export function registrationStateText(i18n: CoreI18n, state: RegistrationState, kind: DrawKind): string {
  return i18n.t(`core.registrationState.${state}`, { noun: participantNoun(i18n, kind) });
}

/** Téléphone de contact facultatif : chiffres, espaces, +, points, tirets, parenthèses ; 6 à 15 chiffres. */
export const contactPhoneSchema = z
  .string()
  .trim()
  .max(30, maxChars(30))
  .refine((v) => v === "" || (/^[+\d\s().-]+$/.test(v) && v.replace(/\D/g, "").length >= 6 && v.replace(/\D/g, "").length <= 15), {
    message: msg("errors.validation.phoneInvalid"),
  })
  .transform((v) => (v === "" ? null : v));

export type RegistrationFormValues = TeamFormValues & { contactPhone: string };

/**
 * Valide le formulaire d'inscription : l'équipe (mêmes règles que la saisie organisateur), le nom facultatif
 * d'une paire et le téléphone.
 */
export function validateRegistration(
  kind: DrawKind,
  values: RegistrationFormValues,
): { success: true; data: TeamInput & { contactPhone: string | null } } | { success: false; errors: Record<string, string> } {
  const team = validateFields(teamSchema(kind), values);
  const phone = contactPhoneSchema.safeParse(values.contactPhone ?? "");
  const errors: Record<string, string> = team.success ? {} : { ...team.errors };
  if (!phone.success) errors.contactPhone = phone.error.issues[0]?.message ?? msg("errors.validation.phoneInvalid");
  if (!team.success || !phone.success) return { success: false, errors };
  return { success: true, data: { ...(team.data as TeamInput), contactPhone: phone.data } };
}

/** Cookie qui garde la page à rouvrir après la confirmation de l'e-mail (inscription depuis un lien). */
export const NEXT_PATH_COOKIE = "tournaone-suivant";

/** Chemin de retour après connexion (« ?suivant=/t/… ») : uniquement un chemin interne. */
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\") || v.length > 300) return null;
  return v;
}

/** Fuseau des tournois : les dates de clôture se saisissent et s'affichent à l'heure de Paris. */
export const TOURNAMENT_TIME_ZONE = "Africa/Dakar";

function zonedParts(date: Date): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TOURNAMENT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const out: Record<string, number> = {};
  for (const p of parts) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

/** Saisie « 2026-11-20T18:00 » (heure de Paris) → ISO ; vide ou invalide → null. */
export function closingDateFromInput(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = zonedParts(new Date(guess));
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess;
  return new Date(guess - offset).toISOString();
}

/** ISO → valeur d'un champ datetime-local (heure de Paris). */
export function closingDateToInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = zonedParts(date);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** « jusqu'au ven. 20 nov. à 18:00 » (heure de Paris). */
export function closingDateLabel(i18n: CoreI18n, iso: string | null): string {
  if (!iso) return i18n.t("core.closing.none");
  const d = new Date(iso);
  const tag = intlTag(i18n);
  const date = d.toLocaleDateString(tag, { timeZone: TOURNAMENT_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString(tag, { timeZone: TOURNAMENT_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  return i18n.t("core.closing.until", { date, time });
}
