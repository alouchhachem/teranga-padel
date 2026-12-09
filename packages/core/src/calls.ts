import { z } from "zod";
import type { CoreI18n } from "./i18n";
import { ANNOUNCEMENT_MAX } from "./display";
import { emailLayout, type EmailContent } from "./feedback";
import { sponsorsEmailFooter, type EmailSponsor } from "./sponsors";
import { localFromIso, minutesToTime } from "./planning";
import { maxChars, minChars } from "./zod-messages";

/*
 * Appel des équipes par notification et annonces (lot 9 · Jour J). Les envois partent de la base (notification
 * Expo, sinon e-mail de secours par le site) ; ce module décrit ce que l'interface en montre : détail par
 * équipe, prévision avant l'appel, résumé d'une annonce, e-mail de secours, cible d'une notification touchée.
 */

/** Rappel automatique : minutes avant l'heure du planning (null : désactivé, par défaut). */
export const CALL_REMINDER_OPTIONS = [5, 10, 15, 30] as const;
export type CallReminderMinutes = (typeof CALL_REMINDER_OPTIONS)[number];

/** Délai entre deux appels d'un même match (secondes), vérifié par la base. */
export const CALL_COOLDOWN_SECONDS = 60;

export type CallChannel = "push" | "email" | "none";
export type DeliveryStatus = "pending" | "sending" | "ok" | "failed" | "skipped";
/** Pourquoi ce canal : e-mail faute d'appareil, notifications coupées, notification refusée ; aucun : sans compte, injoignable. */
export type DeliveryReason = "no_device" | "push_off" | "push_failed" | "no_account" | "unreachable";
export type DeliveryError = "push_error" | "device_not_registered" | "timeout" | "email_disabled" | "email_failed" | "email_unavailable";

/** Un destinataire d'un appel ou d'une annonce (une équipe, ou un compte et ses équipes). */
export type CallDelivery = {
  label: string;
  channel: CallChannel;
  status: DeliveryStatus;
  reason: DeliveryReason | null;
  error: DeliveryError | null;
};

export type MatchCall = {
  id: string;
  /** call : appel manuel (number 1 = appel, 2+ = rappel) ; reminder : rappel automatique */
  kind: "call" | "reminder";
  number: number;
  createdAt: string;
  createdByName: string | null;
  deliveries: CallDelivery[];
};

/** Ce que recevra chaque équipe au prochain appel. */
export type CallPreview = { label: string; channel: CallChannel; reason: DeliveryReason | null };

export type MatchCalls = {
  /** Du plus récent au plus ancien (5 au plus) */
  calls: MatchCall[];
  preview: CallPreview[];
  /** Secondes avant de pouvoir appeler de nouveau (0 : maintenant) */
  retryIn: number;
  reminderMinutes: number | null;
};

export type CallResult = { status: "ok"; call: MatchCall } | { status: "too_soon"; retryIn: number } | { status: "limit" };

export type Announcement = {
  id: string;
  /** null : tous les participants */
  drawId: string | null;
  message: string;
  createdAt: string;
  createdByName: string | null;
  hidden: boolean;
  deliveries: CallDelivery[];
};

export type AnnouncementResult = { status: "ok"; announcement: Announcement } | { status: "too_soon"; retryIn: number } | { status: "limit" };

/** Annonce visible sur la page publique et l'écran TV. */
export type PublicAnnouncement = { id: string; message: string; drawId: string | null; drawName: string | null; createdAt: string };

/** Équipes confirmées du tournoi, selon le moyen de les joindre. */
export type CallReach = { teams: number; push: number; email: number; noAccount: number; unreachable: number };

export type CallOverview = {
  reminderMinutes: number | null;
  emailFallback: boolean;
  reach: CallReach;
  announcements: Announcement[];
};

export type CallSettings = { reminderMinutes: CallReminderMinutes | null; emailFallback: boolean };

export const callSettingsSchema = z.object({
  reminderMinutes: z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(30), z.null()]),
  emailFallback: z.boolean(),
});

export const announcementSchema = z.object({
  message: z.string().trim().min(1, minChars(1)).max(ANNOUNCEMENT_MAX, maxChars(ANNOUNCEMENT_MAX)),
  drawId: z.uuid().nullable(),
});

/* ---------- Lecture des lignes de la base ---------- */

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function parseDeliveries(raw: unknown): CallDelivery[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x: Raw) => ({
    label: str(x.label) ?? "?",
    channel: (["push", "email", "none"].includes(x.channel as string) ? x.channel : "none") as CallChannel,
    status: (str(x.status) ?? "skipped") as DeliveryStatus,
    reason: (str(x.reason) as DeliveryReason | null) ?? null,
    error: (str(x.error) as DeliveryError | null) ?? null,
  }));
}

export function parseMatchCall(raw: unknown): MatchCall {
  const x = (raw ?? {}) as Raw;
  return {
    id: str(x.id) ?? "",
    kind: x.kind === "reminder" ? "reminder" : "call",
    number: typeof x.number === "number" ? x.number : 1,
    createdAt: str(x.created_at) ?? "",
    createdByName: str(x.created_by_name),
    deliveries: parseDeliveries(x.deliveries),
  };
}

export function parseMatchCalls(raw: unknown): MatchCalls {
  const x = (raw ?? {}) as Raw;
  return {
    calls: Array.isArray(x.calls) ? x.calls.map(parseMatchCall) : [],
    preview: Array.isArray(x.preview)
      ? x.preview.map((p: Raw) => ({ label: str(p.label) ?? "?", channel: (str(p.channel) ?? "none") as CallChannel, reason: (str(p.reason) as DeliveryReason | null) ?? null }))
      : [],
    retryIn: typeof x.retry_in === "number" ? x.retry_in : 0,
    reminderMinutes: typeof x.reminder_minutes === "number" ? x.reminder_minutes : null,
  };
}

export function parseCallResult(raw: unknown): CallResult {
  const x = (raw ?? {}) as Raw;
  if (x.status === "too_soon") return { status: "too_soon", retryIn: typeof x.retry_in === "number" ? x.retry_in : CALL_COOLDOWN_SECONDS };
  if (x.status === "limit") return { status: "limit" };
  return { status: "ok", call: parseMatchCall(x.call) };
}

export function parseAnnouncement(raw: unknown): Announcement {
  const x = (raw ?? {}) as Raw;
  return {
    id: str(x.id) ?? "",
    drawId: str(x.draw_id),
    message: str(x.message) ?? "",
    createdAt: str(x.created_at) ?? "",
    createdByName: str(x.created_by_name),
    hidden: x.hidden === true,
    deliveries: parseDeliveries(x.deliveries),
  };
}

export function parseAnnouncementResult(raw: unknown): AnnouncementResult {
  const x = (raw ?? {}) as Raw;
  if (x.status === "too_soon") return { status: "too_soon", retryIn: typeof x.retry_in === "number" ? x.retry_in : CALL_COOLDOWN_SECONDS };
  if (x.status === "limit") return { status: "limit" };
  return { status: "ok", announcement: parseAnnouncement(x.announcement) };
}

export function parseCallOverview(raw: unknown): CallOverview {
  const x = (raw ?? {}) as Raw;
  const r = (x.reach ?? {}) as Raw;
  const n = (v: unknown) => (typeof v === "number" ? v : 0);
  return {
    reminderMinutes: typeof x.reminder_minutes === "number" ? x.reminder_minutes : null,
    emailFallback: x.email_fallback !== false,
    reach: { teams: n(r.teams), push: n(r.push), email: n(r.email), noAccount: n(r.no_account), unreachable: n(r.unreachable) },
    announcements: Array.isArray(x.announcements) ? x.announcements.map(parseAnnouncement) : [],
  };
}

export function parsePublicAnnouncements(raw: unknown): PublicAnnouncement[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x: Raw) => ({ id: str(x.id) ?? "", message: str(x.message) ?? "", drawId: str(x.draw_id), drawName: str(x.draw_name), createdAt: str(x.created_at) ?? "" }))
    .filter((a) => a.id && a.message);
}

/* ---------- Libellés ---------- */

/** Heure du tournoi d'un instant (« 13:42 »). */
export function callTime(iso: string): string {
  return minutesToTime(localFromIso(iso).minutes);
}

export type DeliveryTone = "ok" | "sent" | "pending" | "warning" | "muted";

/**
 * Une ligne du détail (maquette Appel-Organisateur) : comment l'équipe est jointe (« 🔔 Notification »,
 * « ✉️ E-mail (pas l'app) », « Sans compte »), l'état (« Reçu », « Envoyé », « Envoi… », « Non envoyé ») et,
 * si besoin, une précision (« l'envoi d'e-mails n'est pas encore configuré »).
 */
export function deliveryLabel(i18n: CoreI18n, d: CallDelivery): { how: string; state: string; note: string | null; tone: DeliveryTone } {
  const t = i18n.t;
  let how: string;
  if (d.channel === "push") how = t("core.calls.how.push");
  else if (d.channel === "email")
    how = t(d.reason === "push_off" ? "core.calls.how.emailPushOff" : d.reason === "push_failed" ? "core.calls.how.emailPushFailed" : "core.calls.how.emailNoApp");
  else how = t(d.reason === "no_account" ? "core.calls.how.noAccount" : "core.calls.how.unreachable");

  if (d.status === "skipped") return { how, state: t("core.calls.state.none"), note: d.reason === "no_account" ? t("core.calls.note.microphone") : null, tone: "muted" };
  if (d.status === "pending" || d.status === "sending") return { how, state: t("core.calls.state.pending"), note: null, tone: "pending" };
  if (d.status === "ok") return { how, state: t(d.channel === "push" ? "core.calls.state.received" : "core.calls.state.sent"), note: null, tone: d.channel === "push" ? "ok" : "sent" };
  const note =
    d.error === "email_disabled"
      ? t("core.calls.note.emailDisabled")
      : d.error === "email_unavailable"
        ? t("core.calls.note.emailUnavailable")
        : d.error === "device_not_registered"
          ? t("core.calls.note.deviceGone")
          : d.channel === "push"
            ? t("core.calls.note.pushFailed")
            : t("core.calls.note.emailFailed");
  return { how, state: t("core.calls.state.notSent"), note, tone: "warning" };
}

/** En-tête d'un appel : « Appel envoyé à 13:42 », « Rappel envoyé à 13:47 (2e appel) », « Rappel automatique à 13:35 ». */
export function callHeadline(i18n: CoreI18n, call: Pick<MatchCall, "kind" | "number" | "createdAt" | "createdByName">): string {
  const time = callTime(call.createdAt);
  const text =
    call.kind === "reminder"
      ? i18n.t("core.calls.sent.reminder", { time })
      : call.number > 1
        ? i18n.t("core.calls.sent.recall", { time, number: call.number })
        : i18n.t("core.calls.sent.call", { time });
  return call.createdByName ? `${text} · ${i18n.t("core.calls.by", { name: call.createdByName })}` : text;
}

/** Compte des destinataires par canal. */
export function channelCounts(items: readonly { channel: CallChannel }[]): Record<CallChannel, number> {
  const counts: Record<CallChannel, number> = { push: 0, email: 0, none: 0 };
  for (const item of items) counts[item.channel] += 1;
  return counts;
}

/** Prévision avant l'appel : « 1 équipe recevra une notification, 1 équipe sans l'app recevra un e-mail. » */
export function callPreviewText(i18n: CoreI18n, preview: readonly CallPreview[]): string {
  const c = channelCounts(preview);
  const parts = [
    c.push ? i18n.t("core.calls.preview.push", { count: c.push }) : null,
    c.email ? i18n.t("core.calls.preview.email", { count: c.email }) : null,
    c.none ? i18n.t("core.calls.preview.none", { count: c.none }) : null,
  ].filter((p): p is string => !!p);
  return parts.length ? i18n.t("core.calls.preview.sentence", { parts: parts.join(", ") }) : "";
}

/** Résumé d'une annonce : « Envoyée à 26 destinataires : 22 notifications, 4 e-mails, 6 sans compte ». */
export function announcementSummary(i18n: CoreI18n, deliveries: readonly CallDelivery[]): string {
  const reached = deliveries.filter((d) => d.channel !== "none");
  const c = channelCounts(deliveries);
  const parts = [
    i18n.t("core.calls.summary.push", { count: c.push }),
    i18n.t("core.calls.summary.email", { count: c.email }),
    c.none ? i18n.t("core.calls.summary.none", { count: c.none }) : null,
  ].filter((p): p is string => !!p);
  return i18n.t("core.calls.summary.sentence", { count: reached.length, parts: parts.join(", ") });
}

/** Bouton : « Appeler les équipes » (premier appel) ou « Rappeler les équipes ». */
export function callButtonKey(calls: readonly Pick<MatchCall, "kind">[]): "call" | "recall" {
  return calls.some((c) => c.kind === "call") ? "recall" : "call";
}

/* ---------- Écran TV et page publique ---------- */

/** Messages du bandeau : annonce des réglages de l'écran puis annonces envoyées (du jour, la plus récente d'abord). */
export function tickerAnnouncements(settingsAnnouncement: string, announcements: readonly PublicAnnouncement[], now = new Date(), maxAgeHours = 12): string[] {
  const limit = now.getTime() - maxAgeHours * 3_600_000;
  const recent = announcements
    .filter((a) => new Date(a.createdAt).getTime() >= limit)
    .map((a) => (a.drawName ? `${a.drawName} · ${a.message}` : a.message));
  const fixed = settingsAnnouncement.trim();
  return [...(fixed ? [fixed] : []), ...recent.filter((m) => m !== fixed)];
}

/* ---------- Notification touchée ---------- */

/** Écran à ouvrir quand on touche une notification : le match (page en direct) ou le tournoi. */
export function notificationTarget(data: unknown): { slug: string; matchId: string | null } | null {
  if (!data || typeof data !== "object") return null;
  const x = data as Raw;
  const slug = str(x.slug);
  if (!slug || !/^[a-z0-9-]{4,64}$/.test(slug)) return null;
  const matchId = str(x.matchId);
  return { slug, matchId: matchId && /^[0-9a-f-]{36}$/i.test(matchId) ? matchId : null };
}

/* ---------- E-mail de secours ---------- */

/**
 * E-mail de secours (dans la langue du joueur) : même titre et même texte que la notification, lien vers le
 * match ou le tournoi, et pourquoi il reçoit un e-mail.
 */
export function callEmail(
  i18n: CoreI18n,
  data: {
    title: string;
    body: string;
    tournament: string;
    url: string;
    kind: "call" | "announcement";
    reason: DeliveryReason | null;
    /** Sponsors du tournoi (option « e-mails » active) : ligne « Avec le soutien de … » */
    sponsors?: readonly EmailSponsor[];
  },
): EmailContent {
  const t = i18n.t;
  const subject = t("emails.calls.subject", { title: data.title, tournament: data.tournament });
  const open = t(data.kind === "announcement" ? "emails.calls.openTournament" : "emails.calls.openMatch");
  const why = t(data.reason === "push_off" ? "emails.calls.whyPushOff" : data.reason === "push_failed" ? "emails.calls.whyPushFailed" : "emails.calls.whyNoApp");
  const stop = t("emails.calls.stop");
  const signature = t("emails.calls.signature");
  const sponsors = sponsorsEmailFooter(i18n, data.sponsors);
  return {
    subject,
    text: [data.title, "", data.body, "", `${open} : ${data.url}`, "", why, stop, "", signature, ...(sponsors ? ["", sponsors.text] : [])].join("\n"),
    html: emailLayout([{ text: data.title }, { text: data.body, quote: true }, { text: `${why} ${stop}` }, { text: signature }], { href: data.url, label: open }, sponsors?.html),
  };
}
