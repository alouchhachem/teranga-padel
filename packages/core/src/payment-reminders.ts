/**
 * Relance de paiement (maquettes Relance-Web, Relance-Mobile, Relance-Reglages, Relance-Email) : réglages
 * « Tarifs et relances » (comment payer, date limite, relances automatiques), équipes à relancer, message avec
 * jetons (montant restant, nom de l'équipe), aperçu, résultat d'un envoi, historique d'une équipe et e-mail.
 *
 * Les envois partent de la base (`send_payment_reminders`, `run_payment_reminders`) : notification écrite par la
 * base dans la langue du joueur, e-mail préparé par le site (`paymentReminderEmail`) avec le contenu renvoyé par
 * `take_payment_reminder_emails`. Les garde-fous (droits, 24 h, limite par heure) sont appliqués par la base.
 */
import { z } from "zod";
import { formatDateDay, formatDateLong, formatDateShort, todayIso } from "./dates";
import { emailLayout, escapeHtml, type EmailContent } from "./feedback";
import { intlTag, type CoreI18n } from "./i18n";
import { emptyPaymentReceipts, parsePaymentReceipts, receiptHistoryEntries, type PaymentReceiptsData } from "./payment-receipts";
import { formatMoney, paymentMethodLabel, type Currency, type PaymentRow } from "./payments";
import { localFromIso, minutesToTime } from "./planning";
import { sponsorsEmailFooter, type EmailSponsor } from "./sponsors";
import { maxChars } from "./zod-messages";

/** « Comment payer » : 500 caractères au plus (comme la base). */
export const PAYMENT_INSTRUCTIONS_MAX = 500;
/** Message d'une relance : 1000 caractères au plus. */
export const REMINDER_MESSAGE_MAX = 1000;
/** Une relance par équipe et par 24 h (manuelle et automatique confondues). */
export const REMINDER_COOLDOWN_HOURS = 24;
/** Relances par heure et par tournoi (au-delà : « limit »). */
export const REMINDER_HOURLY_LIMIT = 200;
/** Équipes par envoi. */
export const REMINDER_BATCH_MAX = 200;
/** Heure des relances automatiques (heure du tournoi). */
export const REMINDER_AUTO_TIME = "10:00";

/** Relances automatiques, dans l'ordre de la maquette. */
export const REMINDER_STAGES = ["after_confirmation", "week_before", "two_days_before", "day_of"] as const;
export type ReminderStage = (typeof REMINDER_STAGES)[number];
export type ReminderKind = "manual" | ReminderStage;
/** push_email : notification (si l'app la reçoit) + e-mail ; email : e-mail seulement. */
export type ReminderChannel = "push_email" | "email";
/** Étapes cochées par défaut quand on active les relances automatiques (maquette). */
export const DEFAULT_REMINDER_STAGES: readonly ReminderStage[] = ["week_before", "two_days_before"];

export function isReminderStage(value: unknown): value is ReminderStage {
  return typeof value === "string" && (REMINDER_STAGES as readonly string[]).includes(value);
}

/* ---------- Réglages ---------- */

export type PaymentReminderSettings = {
  instructions: string;
  /** AAAA-MM-JJ ou null */
  deadline: string | null;
  auto: ReminderStage[];
};

export const paymentReminderSettingsSchema = z.object({
  instructions: z.string().trim().max(PAYMENT_INSTRUCTIONS_MAX, maxChars(PAYMENT_INSTRUCTIONS_MAX)),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.payments.dateInvalid" }).nullable(),
  auto: z.array(z.enum(REMINDER_STAGES)),
});

/* ---------- Données renvoyées par la base ---------- */

/** Comment joindre une équipe : compte (notification si l'app la reçoit + e-mail), sans compte avec e-mail, rien. */
export type ReminderReach = "account" | "guest" | "none";

export type ReminderDelivery = { channel: "push" | "email"; status: "pending" | "sending" | "ok" | "failed" | "skipped"; error: string | null };

export type ReminderHistoryItem = {
  id: string;
  at: string;
  kind: ReminderKind;
  channel: ReminderChannel;
  by: string | null;
  remaining: number;
  deliveries: ReminderDelivery[];
};

export type TeamReminderInfo = {
  reach: ReminderReach;
  /** L'app reçoit les notifications (compte) */
  push: boolean;
  email: string | null;
  /** Téléphone (organisation seulement) */
  phone: string | null;
  optedOut: boolean;
  confirmedAt: string | null;
  /** Prochaine relance possible (null : maintenant) */
  nextAt: string | null;
  /** Du plus récent au plus ancien */
  history: ReminderHistoryItem[];
};

export type PaymentRemindersData = PaymentReminderSettings & {
  hourCount: number;
  hourLimit: number;
  teams: Record<string, TeamReminderInfo>;
  /** Reçus de paiement : réglage, destinataires, reçus envoyés */
  receipts: PaymentReceiptsData;
};

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : 0);

export function parsePaymentReminders(raw: unknown): PaymentRemindersData {
  const x = (raw ?? {}) as Raw;
  const teams: Record<string, TeamReminderInfo> = {};
  for (const [id, value] of Object.entries((x.teams ?? {}) as Record<string, Raw>)) {
    const v = value ?? {};
    teams[id] = {
      reach: v.reach === "account" || v.reach === "guest" ? v.reach : "none",
      push: v.push === true,
      email: str(v.email),
      phone: str(v.phone),
      optedOut: v.opted_out === true,
      confirmedAt: str(v.confirmed_at),
      nextAt: str(v.next_at),
      history: Array.isArray(v.history)
        ? v.history.map((h: Raw) => ({
            id: str(h.id) ?? "",
            at: str(h.at) ?? "",
            kind: (h.kind === "manual" || isReminderStage(h.kind) ? h.kind : "manual") as ReminderKind,
            channel: h.channel === "email" ? "email" : "push_email",
            by: str(h.by),
            remaining: num(h.remaining),
            deliveries: Array.isArray(h.deliveries)
              ? h.deliveries.map((d: Raw) => ({
                  channel: d.channel === "push" ? "push" : "email",
                  status: (str(d.status) ?? "pending") as ReminderDelivery["status"],
                  error: str(d.error),
                }))
              : [],
          }))
        : [],
    };
  }
  return {
    instructions: str(x.instructions) ?? "",
    deadline: str(x.deadline),
    auto: Array.isArray(x.auto) ? x.auto.filter(isReminderStage) : [],
    hourCount: num(x.hour_count),
    hourLimit: typeof x.hour_limit === "number" ? x.hour_limit : REMINDER_HOURLY_LIMIT,
    teams,
    receipts: x.receipts ? parsePaymentReceipts(x.receipts) : emptyPaymentReceipts(),
  };
}

export type ReminderResultStatus = "sent" | "not_found" | "not_due" | "opted_out" | "too_soon" | "no_contact" | "limit";
export type ReminderResult = { teamId: string; label: string; status: ReminderResultStatus; nextAt: string | null; phone: string | null; push: boolean; email: boolean };

export function parseReminderResults(raw: unknown): { results: ReminderResult[]; sent: number } {
  const x = (raw ?? {}) as Raw;
  const results = Array.isArray(x.results)
    ? x.results.map((r: Raw) => ({
        teamId: str(r.team_id) ?? "",
        label: str(r.label) ?? "?",
        status: (str(r.status) ?? "not_found") as ReminderResultStatus,
        nextAt: str(r.next_at),
        phone: str(r.phone),
        push: r.push === true,
        email: r.email === true,
      }))
    : [];
  return { results, sent: typeof x.sent === "number" ? x.sent : results.filter((r) => r.status === "sent").length };
}

/* ---------- Équipes à relancer ---------- */

/** Équipe qui doit encore quelque chose (pas payé / partiel, dû connu). */
export function isRemindable(row: Pick<PaymentRow, "status" | "remaining">): boolean {
  return (row.status === "unpaid" || row.status === "partial") && row.remaining > 0;
}

/** Joignable par une relance (compte avec e-mail ou app, ou e-mail de contact). */
export function hasReminderContact(info: TeamReminderInfo | undefined): boolean {
  return !!info && info.reach !== "none";
}

/** Relançable maintenant : doit encore payer, joignable, pas désinscrite, pas relancée dans les 24 h. */
export function canRemindNow(row: Pick<PaymentRow, "status" | "remaining">, info: TeamReminderInfo | undefined, now = new Date()): boolean {
  return isRemindable(row) && hasReminderContact(info) && !info!.optedOut && !(info!.nextAt && new Date(info!.nextAt).getTime() > now.getTime());
}

/** Comment l'équipe sera jointe : « push » (compte avec l'app), « email » (compte), « guest », « phone », « none ». */
export function reachKey(info: TeamReminderInfo | undefined): "push" | "email" | "guest" | "phone" | "none" {
  if (!info) return "none";
  if (info.reach === "account") return info.push ? "push" : "email";
  if (info.reach === "guest") return "guest";
  return info.phone ? "phone" : "none";
}

/** « Compte · 🔔 + ✉ », « Compte · ✉ », « Sans compte · ✉ », « Sans compte · ☎ seulement », « Aucun contact ». */
export function reachLabel(i18n: CoreI18n, info: TeamReminderInfo | undefined): string {
  return i18n.t("core.reminders.reach", { reach: reachKey(info) });
}

/** « il y a 3 j », « il y a 2 h », « il y a 5 min ». */
export function agoLabel(i18n: CoreI18n, iso: string, now = new Date()): string {
  const minutes = Math.max(1, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return i18n.t("core.reminders.ago", { unit: "minutes", count: minutes });
  if (minutes < 24 * 60) return i18n.t("core.reminders.ago", { unit: "hours", count: Math.floor(minutes / 60) });
  return i18n.t("core.reminders.ago", { unit: "days", count: Math.floor(minutes / (24 * 60)) });
}

/** Colonne « Relance » : « Jamais relancée », « Relancée il y a 3 j », « Relances coupées », « Pas d'e-mail ». */
export function lastReminderLabel(i18n: CoreI18n, info: TeamReminderInfo | undefined, now = new Date()): { text: string; tone: "muted" | "danger" } {
  if (!info || info.reach === "none") return { text: i18n.t("core.reminders.last.noEmail"), tone: "danger" };
  if (info.optedOut) return { text: i18n.t("core.reminders.last.optedOut"), tone: "danger" };
  const last = info.history[0];
  if (!last) return { text: i18n.t("core.reminders.last.never"), tone: "muted" };
  return { text: i18n.t("core.reminders.last.ago", { ago: agoLabel(i18n, last.at, now) }), tone: "muted" };
}

/** Heure du tournoi d'un instant (« 10:42 ») et son jour (AAAA-MM-JJ). */
function local(iso: string): { day: string; time: string } {
  const l = localFromIso(iso);
  return { day: l.day, time: minutesToTime(l.minutes) };
}

/** « Prochaine relance possible demain à 10:42 » (aujourd'hui, demain ou la date). */
export function nextReminderLabel(i18n: CoreI18n, nextAt: string, now = new Date()): string {
  const next = local(nextAt);
  const today = localFromIso(now.toISOString()).day;
  const tomorrow = todayIso(new Date(new Date(`${today}T12:00:00Z`).getTime() + 86_400_000));
  if (next.day === today) return i18n.t("core.reminders.next", { when: "today", time: next.time, date: "" });
  if (next.day === tomorrow) return i18n.t("core.reminders.next", { when: "tomorrow", time: next.time, date: "" });
  return i18n.t("core.reminders.next", { when: "date", time: next.time, date: formatDateShort(i18n.locale, next.day, false) });
}

/** Résumé d'un envoi : « 3 relances envoyées · 1 déjà relancée il y a moins de 24 h · 1 sans e-mail… ». */
export function reminderResultSummary(i18n: CoreI18n, results: readonly Pick<ReminderResult, "status">[]): string {
  const count = (s: ReminderResultStatus) => results.filter((r) => r.status === s).length;
  const parts = [i18n.t("core.reminders.result.sent", { count: count("sent") })];
  for (const s of ["too_soon", "no_contact", "opted_out", "not_due", "limit"] as const) {
    const n = count(s);
    if (n) parts.push(i18n.t(`core.reminders.result.${s === "too_soon" ? "tooSoon" : s === "no_contact" ? "noContact" : s === "opted_out" ? "optedOut" : s === "not_due" ? "notDue" : "limit"}`, { count: n }));
  }
  return parts.join(" · ");
}

/* ---------- Message (jetons) ---------- */

/** Jetons enregistrés en base (indépendants de la langue). */
export const REMINDER_TOKENS = { amount: "{amount}", team: "{team}" } as const;
export type ReminderToken = keyof typeof REMINDER_TOKENS;

/** Libellés des jetons affichés dans la zone de texte : « [montant restant] », « [nom de l'équipe] ». */
export function reminderTokenLabels(i18n: CoreI18n): Record<ReminderToken, string> {
  return { amount: `[${i18n.t("core.reminders.tokens.amount")}]`, team: `[${i18n.t("core.reminders.tokens.team")}]` };
}

/** Texte affiché (« [montant restant] ») → texte enregistré (« {amount} »). */
export function toStoredMessage(text: string, labels: Record<ReminderToken, string>): string {
  return text.split(labels.amount).join(REMINDER_TOKENS.amount).split(labels.team).join(REMINDER_TOKENS.team).trim();
}

/** Texte enregistré → texte affiché. */
export function toDisplayMessage(text: string, labels: Record<ReminderToken, string>): string {
  return text.split(REMINDER_TOKENS.amount).join(labels.amount).split(REMINDER_TOKENS.team).join(labels.team);
}

/** Découpe un texte affiché en morceaux et jetons (surlignage, aperçu). */
export function messageSegments(text: string, labels: Record<ReminderToken, string>): { text: string; token: ReminderToken | null }[] {
  const out: { text: string; token: ReminderToken | null }[] = [];
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(${escape(labels.amount)}|${escape(labels.team)}|\\{amount\\}|\\{team\\})`, "g");
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index), token: null });
    const token: ReminderToken = m[0] === labels.amount || m[0] === REMINDER_TOKENS.amount ? "amount" : "team";
    out.push({ text: m[0], token });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), token: null });
  return out;
}

/** Remplit un message enregistré pour une équipe. */
export function fillReminderMessage(message: string, values: { amount: string; team: string }): string {
  return message.split(REMINDER_TOKENS.amount).join(values.amount).split(REMINDER_TOKENS.team).join(values.team);
}

/** Texte proposé dans le panneau « Relancer » (langue de l'organisateur), avec les jetons affichés. */
export function defaultReminderText(i18n: CoreI18n, data: { tournament: string; deadline: string | null }): string {
  const labels = reminderTokenLabels(i18n);
  const base = i18n.t("core.reminders.defaultMessage", { amount: labels.amount, team: labels.team, tournament: data.tournament });
  return data.deadline ? `${base} ${i18n.t("emails.paymentReminder.deadline", { date: formatDateDay(i18n.locale, data.deadline) })}` : base;
}

export const reminderMessageSchema = z.string().trim().max(REMINDER_MESSAGE_MAX, maxChars(REMINDER_MESSAGE_MAX));

/* ---------- Historique d'une équipe (fiche équipe) ---------- */

export type TeamHistoryEntry = { key: string; at: string; text: string; tone: "default" | "ok" | "warning" };

/** État d'une relance : reçue (notification), envoyée, en cours, non envoyée. */
export function reminderState(item: Pick<ReminderHistoryItem, "deliveries">): "received" | "sent" | "pending" | "failed" {
  const d = item.deliveries;
  if (d.some((x) => x.status === "pending" || x.status === "sending")) return "pending";
  if (d.some((x) => x.channel === "push" && x.status === "ok")) return "received";
  if (d.some((x) => x.status === "ok")) return "sent";
  return "failed";
}

/** « Relance par e-mail · envoyée », « Relance automatique (J-7) par notification et e-mail · reçue ». */
export function reminderHistoryText(i18n: CoreI18n, item: ReminderHistoryItem): string {
  const push = item.deliveries.some((d) => d.channel === "push");
  const email = item.deliveries.some((d) => d.channel === "email");
  const how = push && email ? "both" : push ? "push" : "email";
  const head = i18n.t("core.reminders.history.reminder", { kind: item.kind, how });
  const state = i18n.t("core.reminders.history.state", { state: reminderState(item) });
  return item.by ? `${head} · ${state} · ${i18n.t("core.reminders.history.by", { name: item.by })}` : `${head} · ${state}`;
}

/**
 * Historique d'une équipe, du plus récent au plus ancien : relances, paiements (acompte / paiement, moyen), reçus
 * envoyés (« Reçu OPL-0007 envoyé ») et validation de l'inscription avec le dû.
 */
export function teamPaymentHistory(
  i18n: CoreI18n,
  row: PaymentRow,
  info: TeamReminderInfo | undefined,
  currency: Currency,
  receipts?: PaymentReceiptsData | null,
): TeamHistoryEntry[] {
  const money = (n: number) => formatMoney(i18n.locale, n, currency);
  const entries: TeamHistoryEntry[] = [];
  for (const r of info?.history ?? []) {
    const state = reminderState(r);
    entries.push({ key: `r-${r.id}`, at: r.at, text: reminderHistoryText(i18n, r), tone: state === "failed" ? "warning" : state === "received" || state === "sent" ? "ok" : "default" });
  }
  // Reçus avant les paiements : à la même seconde (reçu envoyé à l'encaissement), le reçu s'affiche au-dessus.
  entries.push(...receiptHistoryEntries(i18n, [...row.payments, ...row.cancelled], receipts));
  for (const p of row.payments) {
    entries.push({
      key: `p-${p.id}`,
      at: local(p.createdAt).day === p.paidOn ? p.createdAt : `${p.paidOn}T12:00:00Z`,
      text: i18n.t("core.reminders.history.payment", { deposit: row.due !== null && p.amount < row.due ? "yes" : "no", amount: money(p.amount), method: paymentMethodLabel(i18n, p.method) }),
      tone: "default",
    });
  }
  if (info?.confirmedAt) {
    entries.push({
      key: "confirmed",
      at: info.confirmedAt,
      text: row.due === null ? i18n.t("core.reminders.history.confirmedUnknown") : i18n.t("core.reminders.history.confirmed", { due: money(row.waived ? 0 : row.due) }),
      tone: "default",
    });
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

/** Date courte d'une entrée de l'historique (« 22 nov. »), heure du tournoi. */
export function historyDate(i18n: CoreI18n, iso: string): string {
  return new Intl.DateTimeFormat(intlTag(i18n), { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${local(iso).day}T00:00:00Z`));
}

/* ---------- E-mail ---------- */

/** Page « Ne plus recevoir les relances » (jeton du lien). */
export function reminderOptoutPath(token: string): string {
  return `/relances/desinscription/${token}`;
}

export function isReminderToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export type PaymentReminderEmailData = {
  tournament: string;
  team: string;
  draw: string | null;
  /** Message de l'organisation ({amount}, {team}) ; null : texte par défaut */
  message: string | null;
  currency: Currency;
  due: number;
  paid: number;
  remaining: number;
  instructions: string | null;
  deadline: string | null;
  tournamentUrl: string;
  unsubscribeUrl: string;
  sponsors?: readonly EmailSponsor[];
};

/** Lignes du message (organisation ou par défaut), avec les valeurs de l'équipe. */
function reminderMessage(i18n: CoreI18n, data: PaymentReminderEmailData): { text: string; html: string } {
  const amount = formatMoney(i18n.locale, data.remaining, data.currency);
  const deadline = data.deadline ? formatDateDay(i18n.locale, data.deadline) : null;
  const template = data.message?.trim()
    ? data.message.trim()
    : [
        i18n.t(data.draw ? "emails.paymentReminder.message" : "emails.paymentReminder.messageNoDraw", {
          amount: REMINDER_TOKENS.amount,
          team: REMINDER_TOKENS.team,
          draw: data.draw ?? "",
          tournament: data.tournament,
        }),
        ...(deadline ? [i18n.t("emails.paymentReminder.deadline", { date: deadline })] : []),
      ].join(" ");
  const text = fillReminderMessage(template, { amount, team: data.team });
  const html = fillReminderMessage(escapeHtml(template), { amount: `<strong>${escapeHtml(amount)}</strong>`, team: `<strong>${escapeHtml(data.team)}</strong>` });
  return { text, html };
}

/** E-mail de relance (dans la langue du destinataire) : message, récapitulatif, comment payer, désinscription. */
export function paymentReminderEmail(i18n: CoreI18n, data: PaymentReminderEmailData): EmailContent {
  const t = i18n.t;
  const money = (n: number) => formatMoney(i18n.locale, n, data.currency);
  const subject = t("emails.paymentReminder.subject", { tournament: data.tournament });
  const title = t("emails.paymentReminder.title");
  const message = reminderMessage(i18n, data);
  const deadline = data.deadline ? formatDateLong(i18n.locale, data.deadline) : null;
  const rows: [string, string, boolean][] = [
    [t("emails.paymentReminder.due"), money(data.due), false],
    [t("emails.paymentReminder.paid"), money(data.paid), false],
    [t("emails.paymentReminder.remaining"), money(data.remaining), true],
    ...(deadline ? ([[t("emails.paymentReminder.deadlineRow"), deadline, false]] as [string, string, boolean][]) : []),
  ];
  const howTitle = t("emails.paymentReminder.howToPay");
  const instructions = data.instructions?.trim() || null;
  const alreadyPaid = t("emails.paymentReminder.alreadyPaid");
  const open = t("emails.paymentReminder.openTournament");
  const footer = t("emails.paymentReminder.footer", { tournament: data.tournament });
  const unsubscribe = t("emails.paymentReminder.unsubscribe");
  const sponsors = sponsorsEmailFooter(i18n, data.sponsors);

  const recap = `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:4px 0 16px;border-collapse:separate;border-radius:14px;background:#F4F1E8">${rows
    .map(
      ([label, value, strong], i) =>
        `<tr><td style="padding:${i === 0 ? "14px" : "6px"} 16px ${i === rows.length - 1 ? "14px" : "6px"};${strong ? "border-top:1px solid #E4E0D4;" : ""}">${escapeHtml(label)}</td><td style="padding:${i === 0 ? "14px" : "6px"} 16px ${i === rows.length - 1 ? "14px" : "6px"};text-align:right;font-weight:700;${strong ? `border-top:1px solid #E4E0D4;color:#B42318;` : ""}">${escapeHtml(value)}</td></tr>`,
    )
    .join("")}</table>`;
  const how = instructions
    ? `<p style="margin:0 0 4px;font-weight:700">${escapeHtml(howTitle)}</p><p style="margin:0 0 14px;white-space:pre-wrap">${escapeHtml(instructions)}</p>`
    : "";
  const html = emailLayout(
    [
      { html: `<p style="margin:0 0 12px;font-size:22px;font-weight:700;line-height:1.25">${escapeHtml(title)}</p>` },
      { html: `<p style="margin:0 0 14px">${message.html}</p>` },
      { html: recap },
      ...(how ? [{ html: how }] : []),
      { html: `<p style="margin:0 0 4px;font-size:13px;color:#3E504D">${escapeHtml(alreadyPaid)}</p>` },
    ],
    { href: data.tournamentUrl, label: open },
    `${sponsors?.html ?? ""}<p style="margin:20px 0 0;font-size:12px;color:#3E504D">${escapeHtml(footer)} · <a href="${escapeHtml(data.unsubscribeUrl)}" style="color:#3E504D">${escapeHtml(unsubscribe)}</a></p>`,
  );
  const text = [
    title,
    "",
    message.text,
    "",
    ...rows.map(([label, value]) => `${label} : ${value}`),
    ...(instructions ? ["", `${howTitle} :`, instructions] : []),
    "",
    alreadyPaid,
    "",
    `${open} : ${data.tournamentUrl}`,
    ...(sponsors ? ["", sponsors.text] : []),
    "",
    footer,
    `${unsubscribe} : ${data.unsubscribeUrl}`,
  ].join("\n");
  return { subject, text, html };
}

/** « Comment payer » et date limite pour les e-mails d'inscription (null : rien à ajouter). */
export function paymentInfoLines(i18n: CoreI18n, data: { instructions?: string | null; deadline?: string | null }): string[] {
  const lines: string[] = [];
  if (data.instructions?.trim()) lines.push(i18n.t("emails.paymentReminder.howToPayLine", { instructions: data.instructions.trim() }));
  if (data.deadline) lines.push(i18n.t("emails.paymentReminder.deadline", { date: formatDateDay(i18n.locale, data.deadline) }));
  return lines;
}
