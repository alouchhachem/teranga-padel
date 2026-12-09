/**
 * Reçu de paiement par e-mail (maquettes Recu-Encaisser et Recu-Email) : case « Envoyer un reçu par e-mail » de
 * Encaisser (destinataire, réglage par défaut), « Renvoyer le reçu », historique (« Reçu OPL-0007 envoyé ») et
 * e-mail du reçu.
 *
 * Les numéros (« OPL-0007 », uniques et séquentiels par tournoi) sont attribués par la base à l'enregistrement du
 * paiement. Les envois partent de la base (`record_payment(…, p_send_receipt)`, `resend_payment_receipt`) : jetons
 * à usage unique échangés par la route du site `/api/recus/emails` contre le contenu du reçu
 * (`take_payment_receipt_emails`). Garde-fous (droits, paiement annulé, 3 envois par paiement et par 24 h) en base.
 */
import { formatDateLong, formatDateRange } from "./dates";
import { emailLayout, escapeHtml, type EmailContent } from "./feedback";
import type { CoreI18n } from "./i18n";
import { formatMoney, isPaymentMethod, paymentMethodLabel, type Currency, type PaymentMethod, type PaymentRecord } from "./payments";
import { sponsorsEmailFooter, type EmailSponsor } from "./sponsors";

/** Reçus par paiement et par 24 h (envoi à l'encaissement et renvois confondus). */
export const RECEIPT_DAY_LIMIT = 3;

/* ---------- Données renvoyées par la base ---------- */

export type ReceiptKind = "auto" | "resend";
export type ReceiptDeliveryStatus = "pending" | "sending" | "ok" | "failed" | "skipped";

export type ReceiptSend = {
  id: string;
  at: string;
  kind: ReceiptKind;
  number: string;
  by: string | null;
  status: ReceiptDeliveryStatus;
  error: string | null;
};

/** account : e-mail du compte qui a inscrit l'équipe ; contact : e-mail de contact (équipe sans compte). */
export type ReceiptRecipient = { email: string; source: "account" | "contact" };

export type PaymentReceiptsData = {
  /** Case « Envoyer un reçu par e-mail » cochée par défaut */
  default: boolean;
  dayLimit: number;
  /** Équipes qui ont une adresse (les autres : pas de reçu possible) */
  recipients: Record<string, ReceiptRecipient>;
  /** Reçus envoyés de chaque paiement, du plus récent au plus ancien */
  payments: Record<string, ReceiptSend[]>;
};

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const STATUSES: readonly ReceiptDeliveryStatus[] = ["pending", "sending", "ok", "failed", "skipped"];

export function emptyPaymentReceipts(): PaymentReceiptsData {
  return { default: true, dayLimit: RECEIPT_DAY_LIMIT, recipients: {}, payments: {} };
}

export function parsePaymentReceipts(raw: unknown): PaymentReceiptsData {
  const x = (raw ?? {}) as Raw;
  const recipients: Record<string, ReceiptRecipient> = {};
  for (const [id, value] of Object.entries((x.recipients ?? {}) as Record<string, Raw>)) {
    const email = str(value?.email);
    if (email) recipients[id] = { email, source: value?.source === "account" ? "account" : "contact" };
  }
  const payments: Record<string, ReceiptSend[]> = {};
  for (const [id, list] of Object.entries((x.payments ?? {}) as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    payments[id] = list.map((s: Raw) => ({
      id: str(s.id) ?? "",
      at: str(s.at) ?? "",
      kind: s.kind === "resend" ? "resend" : "auto",
      number: str(s.number) ?? "",
      by: str(s.by),
      status: (STATUSES as readonly unknown[]).includes(s.status) ? (s.status as ReceiptDeliveryStatus) : "failed",
      error: str(s.error),
    }));
  }
  return {
    default: x.default !== false,
    dayLimit: typeof x.day_limit === "number" ? x.day_limit : RECEIPT_DAY_LIMIT,
    recipients,
    payments,
  };
}

/* ---------- Encaisser et « Renvoyer le reçu » ---------- */

/** « À awa.diop@exemple.com (contact de l'équipe) » ou « Pas d'e-mail pour cette équipe ». */
export function receiptRecipientLabel(i18n: CoreI18n, recipient: ReceiptRecipient | undefined): string {
  return recipient ? i18n.t("core.receipts.to", { email: recipient.email, source: recipient.source }) : i18n.t("core.receipts.noEmail");
}

/** Reçus envoyés dans les dernières 24 h. */
export function receiptsInLastDay(sends: readonly ReceiptSend[] | undefined, now = new Date()): number {
  return (sends ?? []).filter((s) => now.getTime() - new Date(s.at).getTime() < 24 * 3_600_000).length;
}

/**
 * « Renvoyer le reçu » d'un paiement : possible (ok), ou pourquoi pas (annulé / remboursé, pas d'e-mail, limite de
 * 3 par jour atteinte).
 */
export function receiptResendState(
  payment: Pick<PaymentRecord, "cancelledAt">,
  recipient: ReceiptRecipient | undefined,
  sends: readonly ReceiptSend[] | undefined,
  dayLimit = RECEIPT_DAY_LIMIT,
  now = new Date(),
): "ok" | "cancelled" | "no_email" | "limit" {
  if (payment.cancelledAt) return "cancelled";
  if (!recipient) return "no_email";
  if (receiptsInLastDay(sends, now) >= dayLimit) return "limit";
  return "ok";
}

export type ReceiptResendResult = { status: "sent" | "not_found" | "cancelled" | "no_email" | "limit"; number: string | null; email: string | null };

export function parseReceiptResult(raw: unknown): ReceiptResendResult {
  const x = (raw ?? {}) as Raw;
  const status = x.status === "sent" || x.status === "cancelled" || x.status === "no_email" || x.status === "limit" ? x.status : "not_found";
  return { status, number: str(x.number), email: str(x.email) };
}

/** « Reçu OPL-0007 renvoyé à awa@… », « Limite atteinte… », « Paiement annulé : pas de reçu ». */
export function receiptResultMessage(i18n: CoreI18n, result: ReceiptResendResult): string {
  return i18n.t("core.receipts.result", { status: result.status, number: result.number ?? "", email: result.email ?? "" });
}

/* ---------- Historique de l'équipe ---------- */

/** État d'un reçu envoyé : envoyé, en cours, non envoyé, abandonné (paiement annulé entre-temps). */
export function receiptState(send: Pick<ReceiptSend, "status">): "sent" | "pending" | "failed" | "skipped" {
  if (send.status === "ok") return "sent";
  if (send.status === "pending" || send.status === "sending") return "pending";
  if (send.status === "skipped") return "skipped";
  return "failed";
}

/** « Reçu OPL-0007 envoyé », « Reçu OPL-0007 renvoyé · par Camille », « Reçu OPL-0007 non envoyé ». */
export function receiptHistoryText(i18n: CoreI18n, send: ReceiptSend): string {
  const head = i18n.t("core.receipts.history", { number: send.number, kind: send.kind, state: receiptState(send) });
  return send.by && send.kind === "resend" ? `${head} · ${i18n.t("core.reminders.history.by", { name: send.by })}` : head;
}

/** Entrées « Reçu … » de l'historique d'une équipe (paiements de l'équipe). */
export function receiptHistoryEntries(
  i18n: CoreI18n,
  payments: readonly Pick<PaymentRecord, "id">[],
  receipts: PaymentReceiptsData | null | undefined,
): { key: string; at: string; text: string; tone: "default" | "ok" | "warning" }[] {
  if (!receipts) return [];
  return payments.flatMap((p) =>
    (receipts.payments[p.id] ?? []).map((s) => {
      const state = receiptState(s);
      return { key: `q-${s.id}`, at: s.at, text: receiptHistoryText(i18n, s), tone: state === "sent" ? ("ok" as const) : state === "pending" ? ("default" as const) : ("warning" as const) };
    }),
  );
}

/* ---------- E-mail ---------- */

export type PaymentReceiptEmailData = {
  number: string;
  tournament: string;
  /** AAAA-MM-JJ */
  startsOn: string;
  endsOn: string;
  venue: string | null;
  city: string | null;
  team: string;
  draw: string | null;
  players: readonly string[];
  amount: number;
  method: PaymentMethod | string;
  /** AAAA-MM-JJ */
  paidOn: string;
  /** Nom affiché de la personne qui a encaissé (null : « l'organisation du tournoi ») */
  collectedBy: string | null;
  currency: Currency;
  /** Inscription due (null : dû inconnu) */
  due: number | null;
  waived: boolean;
  /** Total réglé jusqu'à ce paiement compris */
  paidTotal: number;
  tournamentUrl: string;
  sponsors?: readonly EmailSponsor[];
};

/** Remplace des valeurs mises en gras dans un texte traduit (échappé). */
function withBold(i18n: CoreI18n, key: string, values: Record<string, string>): { text: string; html: string } {
  const marks: Record<string, string> = {};
  for (const k of Object.keys(values)) marks[k] = `\u0001${k}\u0001`;
  const template = i18n.t(key, marks);
  let text = template;
  let html = escapeHtml(template);
  for (const [k, v] of Object.entries(values)) {
    text = text.split(`\u0001${k}\u0001`).join(v);
    html = html.split(`\u0001${k}\u0001`).join(`<strong>${escapeHtml(v)}</strong>`);
  }
  return { text, html };
}

/** E-mail du reçu (dans la langue du destinataire) : n° de reçu, montant, récapitulatif, mention « pas une facture ». */
export function paymentReceiptEmail(i18n: CoreI18n, data: PaymentReceiptEmailData): EmailContent {
  const t = i18n.t;
  const money = (n: number) => formatMoney(i18n.locale, n, data.currency);
  const subject = t("emails.paymentReceipt.subject", { number: data.number, tournament: data.tournament });
  const header = t("emails.paymentReceipt.header", { number: data.number });
  const title = t("emails.paymentReceipt.title");
  const intro = withBold(i18n, data.draw ? "emails.paymentReceipt.intro" : "emails.paymentReceipt.introNoDraw", {
    tournament: data.tournament,
    team: data.team,
    ...(data.draw ? { draw: data.draw } : {}),
  });
  const method = isPaymentMethod(data.method) ? paymentMethodLabel(i18n, data.method) : data.method;
  const collectedBy = data.collectedBy ? t("emails.paymentReceipt.collectedByValue", { name: data.collectedBy }) : t("emails.paymentReceipt.collectedByUnknown");
  const remaining = data.due === null || data.waived ? null : Math.max(0, data.due - data.paidTotal);
  const details: [string, string][] = [
    [t("emails.paymentReceipt.date"), formatDateLong(i18n.locale, data.paidOn, true)],
    [t("emails.paymentReceipt.method"), method],
    [t("emails.paymentReceipt.collectedBy"), collectedBy],
  ];
  const recap: [string, string][] = [
    ...(data.waived ? ([[t("emails.paymentReceipt.due"), t("emails.paymentReceipt.waived")]] as [string, string][]) : []),
    ...(!data.waived && data.due !== null ? ([[t("emails.paymentReceipt.due"), money(data.due)]] as [string, string][]) : []),
    [t("emails.paymentReceipt.paidTotal"), money(data.paidTotal)],
  ];
  const settled = remaining === 0 || data.waived;
  const remainingLine: [string, string] | null = remaining !== null && remaining > 0 ? [t("emails.paymentReceipt.remaining"), money(remaining)] : null;
  const fullyPaid = t("emails.paymentReceipt.fullyPaid");
  const dates = formatDateRange(i18n, data.startsOn, data.endsOn, true, true);
  const place = [data.venue?.trim(), data.city?.trim()].filter(Boolean).join(", ");
  const players = data.players.filter((p) => p.trim()).join(", ");
  const tournamentLine = t(place ? "emails.paymentReceipt.tournamentLine" : "emails.paymentReceipt.tournamentLineNoPlace", { dates, place });
  const info = [players ? t("emails.paymentReceipt.players", { players }) : null, tournamentLine].filter(Boolean).join(" · ");
  const notInvoice = t("emails.paymentReceipt.notInvoice");
  const open = t("emails.paymentReceipt.openTournament");
  const footer = t("emails.paymentReceipt.footer", { tournament: data.tournament });
  const sponsors = sponsorsEmailFooter(i18n, data.sponsors);

  const row = (label: string, value: string, opts: { big?: boolean; strong?: boolean; color?: string; top?: boolean } = {}) =>
    `<tr><td style="padding:5px 16px;${opts.top ? "border-top:1px solid #E4E0D4;padding-top:10px;" : ""}${opts.big || opts.strong ? "" : "font-size:14px;"}">${escapeHtml(label)}</td><td style="padding:5px 16px;text-align:right;${opts.top ? "border-top:1px solid #E4E0D4;padding-top:10px;" : ""}${
      opts.big ? "font-size:20px;font-weight:700;color:#0F6B3A;" : opts.strong ? `font-weight:700;${opts.color ? `color:${opts.color};` : ""}` : "font-size:14px;"
    }">${escapeHtml(value)}</td></tr>`;
  const table = `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:4px 0 14px;border-collapse:separate;border-radius:14px;background:#F4F1E8;padding:10px 0">${[
    row(t("emails.paymentReceipt.amount"), money(data.amount), { big: true }),
    ...details.map(([l, v]) => row(l, v)),
    ...recap.map(([l, v], i) => row(l, v, { top: i === 0 })),
    ...(remainingLine ? [row(remainingLine[0], remainingLine[1], { strong: true, color: "#B42318" })] : []),
    ...(settled ? [`<tr><td colspan="2" style="padding:8px 16px 4px"><span style="display:block;padding:8px 12px;border-radius:10px;background:#DCE8C4;font-weight:700;color:#0B2423">${escapeHtml(fullyPaid)}</span></td></tr>`] : []),
  ].join("")}</table>`;
  const banner = `<p style="margin:0 0 18px;padding:14px 18px;border-radius:14px;background:#0F6B3A;color:#F4F1E8;font-size:14px;font-weight:700">${escapeHtml(header)}</p>`;

  const html = emailLayout(
    [
      { html: banner },
      { html: `<p style="margin:0 0 12px;font-size:22px;font-weight:700;line-height:1.25">${escapeHtml(title)}</p>` },
      { html: `<p style="margin:0 0 14px">${intro.html}</p>` },
      { html: table },
      { html: `<p style="margin:0 0 10px;font-size:13px;color:#3E504D">${escapeHtml(info)}</p>` },
      { html: `<p style="margin:0 0 4px;font-size:12px;color:#3E504D">${escapeHtml(notInvoice)}</p>` },
    ],
    { href: data.tournamentUrl, label: open },
    `${sponsors?.html ?? ""}<p style="margin:20px 0 0;font-size:12px;color:#3E504D">${escapeHtml(footer)}</p>`,
  );
  const text = [
    header,
    "",
    title,
    "",
    intro.text,
    "",
    `${t("emails.paymentReceipt.amount")} : ${money(data.amount)}`,
    ...details.map(([l, v]) => `${l} : ${v}`),
    "",
    ...recap.map(([l, v]) => `${l} : ${v}`),
    ...(remainingLine ? [`${remainingLine[0]} : ${remainingLine[1]}`] : []),
    ...(settled ? [fullyPaid] : []),
    "",
    info,
    "",
    notInvoice,
    "",
    `${open} : ${data.tournamentUrl}`,
    ...(sponsors ? ["", sponsors.text] : []),
    "",
    footer,
  ].join("\n");
  return { subject, text, html };
}
