/**
 * Suivi des paiements des inscriptions (sans paiement en ligne) : monnaie du tournoi, prix par tableau
 * (par équipe ou par joueur), dû de chaque équipe, statut (payé / partiel / pas payé / offert), totaux,
 * filtres et export CSV. Maquettes Paiements-Web et Paiements-Mobile.
 *
 * Les paiements ne sont lus que par l'organisateur et les co-organisateurs (RLS) : ces fonctions ne font
 * que calculer à partir de ce que la base a renvoyé.
 */
import { z } from "zod";
import { intlTag, type CoreI18n } from "./i18n";

/** Monnaies proposées (code ISO 4217), l'euro par défaut ; le franc CFA (XOF) n'a pas de décimales. */
export const CURRENCIES = ["EUR", "XOF", "GBP", "CHF", "PLN", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const DEFAULT_CURRENCY: Currency = "EUR";

/** Moyens saisis à la main ; « online » est réservé au paiement en ligne (plus tard), jamais proposé. */
export const PAYMENT_METHODS = ["cash", "card", "transfer", "cheque", "mobile_money", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number] | "online";

export const FEE_UNITS = ["team", "player"] as const;
export type FeeUnit = (typeof FEE_UNITS)[number];

export type PaymentStatus = "paid" | "partial" | "unpaid" | "waived";
export const PAYMENT_STATUSES: readonly PaymentStatus[] = ["unpaid", "partial", "paid", "waived"];

/** Plus grand montant accepté (comme la base). */
export const MAX_AMOUNT = 10_000_000;

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

export function parseCurrency(value: unknown): Currency {
  return isCurrency(value) ? value : DEFAULT_CURRENCY;
}

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return value === "online" || (typeof value === "string" && (PAYMENT_METHODS as readonly string[]).includes(value));
}

/** Nombre de décimales d'une monnaie (comme `currency_decimals` en base). */
export function currencyDecimals(currency: Currency): number {
  return currency === "XOF" ? 0 : 2;
}

/** Arrondi à la précision de la monnaie (évite 0,1 + 0,2). */
export function roundAmount(amount: number, currency: Currency): number {
  const f = 10 ** currencyDecimals(currency);
  return Math.round(amount * f) / f;
}

/** « 20 € », « 20,50 € », « 15 000 F CFA », « £20 » : sans décimales quand le montant est entier. */
export function formatMoney(locale: string, amount: number, currency: Currency): string {
  const decimals = currencyDecimals(currency);
  const whole = Number.isInteger(roundAmount(amount, currency));
  return new Intl.NumberFormat(intlTag(locale), {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : decimals,
    maximumFractionDigits: decimals,
  }).format(roundAmount(amount, currency));
}

/** Symbole de la monnaie dans la langue (« € », « F CFA », « CHF »). */
export function currencySymbol(locale: string, currency: Currency): string {
  const parts = new Intl.NumberFormat(intlTag(locale), { style: "currency", currency }).formatToParts(0);
  return parts.find((p) => p.type === "currency")?.value ?? currency;
}

/** Montant en chiffres pour un champ ou un fichier CSV : « 20,5 » (fr) / « 20.5 » (en), sans séparateur de milliers. */
export function formatAmountInput(locale: string, amount: number, currency: Currency, fixed = false): string {
  const decimals = currencyDecimals(currency);
  return new Intl.NumberFormat(intlTag(locale), {
    useGrouping: false,
    minimumFractionDigits: fixed ? decimals : 0,
    maximumFractionDigits: decimals,
  }).format(roundAmount(amount, currency));
}

/**
 * Saisie d'un montant : « 20 », « 20,50 », « 20.5 », « 15 000 », « 15.000 » (milliers) → nombre ;
 * vide → null ; invalide, négatif, trop de décimales pour la monnaie → NaN.
 */
export function parseAmount(text: string, currency: Currency): number | null {
  const raw = text.replace(/[\s  ']/g, "").replace(/[^\d.,-]/g, "");
  if (!raw) return text.trim() ? Number.NaN : null;
  let normalized = raw;
  const lastSep = Math.max(raw.lastIndexOf(","), raw.lastIndexOf("."));
  if (lastSep >= 0) {
    const decimals = raw.length - lastSep - 1;
    const groups = raw.slice(0, lastSep).split(/[.,]/);
    // Séparateurs de milliers avant le dernier séparateur : groupes de 3 chiffres (« 1.250,75 »), sinon invalide (« 12,5,0 »).
    if (groups.slice(1).some((g) => g.length !== 3) || (groups.length > 1 && (groups[0].length < 1 || groups[0].length > 3))) return Number.NaN;
    const intPart = groups.join("");
    // « 15.000 » ou « 15,000 » : séparateur de milliers (3 chiffres après, un seul séparateur ou franc CFA).
    const thousands = decimals === 3 && (currencyDecimals(currency) === 0 || /[.,]/.test(raw.slice(0, lastSep)) || /^\d{1,3}$/.test(intPart));
    normalized = thousands ? raw.replace(/[.,]/g, "") : `${intPart}.${raw.slice(lastSep + 1)}`;
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return Number.NaN;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return Number.NaN;
  if (roundAmount(value, currency) !== value) return Number.NaN;
  return value;
}

/** « Franc CFA (XOF) (F CFA) » : nom et symbole, pour le choix de la monnaie. */
export function currencyOptionLabel(i18n: CoreI18n, currency: Currency): string {
  return i18n.t("core.payments.currencyOption", { name: i18n.t(`core.payments.currencies.${currency}`), symbol: currencySymbol(i18n.locale, currency) });
}

/** « 2 joueurs × 20 € = 40 € » (prix par joueur). */
export function perPlayerDueLabel(i18n: CoreI18n, fee: EntryFee, playerCount: number, currency: Currency): string {
  return i18n.t("core.payments.perPlayerDue", {
    count: playerCount,
    fee: formatMoney(i18n.locale, fee.amount, currency),
    due: formatMoney(i18n.locale, fee.amount * playerCount, currency),
  });
}

/** Prix d'inscription d'un tableau (null : gratuit). */
export type EntryFee = { amount: number; per: FeeUnit };

/** « 20 € par équipe », « 10 000 F CFA par joueur ». */
export function entryFeeLabel(i18n: CoreI18n, fee: EntryFee, currency: Currency): string {
  return i18n.t("core.payments.feeLabel", { amount: formatMoney(i18n.locale, fee.amount, currency), per: fee.per });
}

/** Dû d'une équipe : prix par équipe, ou nombre de joueurs × prix par joueur (null : aucun joueur saisi). */
export function teamDue(fee: EntryFee, playerCount: number): number | null {
  if (fee.per === "team") return fee.amount;
  if (playerCount <= 0) return null;
  return fee.amount * playerCount;
}

/** Statut d'une équipe : offerte, payée (tout le dû), partiel (un acompte), pas payé. */
export function paymentStatus(due: number | null, paid: number, waived: boolean): PaymentStatus {
  if (waived) return "waived";
  if (due !== null && paid >= due && due > 0) return "paid";
  return paid > 0 ? "partial" : "unpaid";
}

export function paymentStatusLabel(i18n: CoreI18n, status: PaymentStatus): string {
  return i18n.t(`core.payments.status.${status}`);
}

export function paymentMethodLabel(i18n: CoreI18n, method: PaymentMethod): string {
  return i18n.t(`core.payments.methods.${method}`);
}

/* ---------- Données ---------- */

/** Paiement tel que la base le renvoie (actif ou annulé). */
export type PaymentRecord = {
  id: string;
  teamId: string | null;
  drawId: string | null;
  teamLabel: string;
  drawLabel: string;
  amount: number;
  method: PaymentMethod;
  /** AAAA-MM-JJ */
  paidOn: string;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedByName: string | null;
  cancelledAt: string | null;
  cancelledByName: string | null;
  cancelReason: "cancelled" | "refunded" | null;
  /** Numéro de reçu attribué par la base (« OPL-0007 ») */
  receiptNumber?: string | null;
};

export type TeamStatusForPayments = "confirmed" | "pending" | "rejected" | "waitlisted";

export type PaymentsInput = {
  currency: Currency;
  draws: {
    id: string;
    name: string;
    fee: EntryFee | null;
    teams: { id: string; name: string; status: TeamStatusForPayments; playerCount: number }[];
  }[];
  payments: PaymentRecord[];
  /** Équipes offertes / exonérées */
  waivedTeamIds: string[];
};

/** Ligne d'une équipe confirmée d'un tableau payant. */
export type PaymentRow = {
  teamId: string;
  teamName: string;
  drawId: string;
  drawName: string;
  fee: EntryFee;
  playerCount: number;
  /** null : prix par joueur et aucun joueur saisi */
  due: number | null;
  paid: number;
  /** Reste dû (0 si payé, offert ou dû inconnu) */
  remaining: number;
  status: PaymentStatus;
  waived: boolean;
  /** Paiements actifs, du plus récent au plus ancien */
  payments: PaymentRecord[];
  /** Paiements annulés ou remboursés (historique) */
  cancelled: PaymentRecord[];
};

/** Paiements actifs d'une équipe qui ne joue pas (retirée, refusée, en liste d'attente ou en attente) : à rembourser. */
export type RefundRow = {
  key: string;
  teamId: string | null;
  teamName: string;
  drawName: string;
  /** removed : équipe supprimée ; free : tableau devenu gratuit ; sinon son statut d'inscription */
  reason: "removed" | "free" | "pending" | "rejected" | "waitlisted";
  paid: number;
  payments: PaymentRecord[];
};

export type DrawTotals = { drawId: string; name: string; fee: EntryFee; expected: number; collected: number; teams: number };

export type PaymentsBoard = {
  currency: Currency;
  rows: PaymentRow[];
  refunds: RefundRow[];
  /** Tableaux gratuits (pas de suivi) */
  freeDraws: { id: string; name: string }[];
  totals: {
    /** Tous les paiements actifs (à rembourser compris) */
    collected: number;
    /** Somme des dus (équipes confirmées non offertes, dû connu) */
    expected: number;
    /** Reste à percevoir */
    remaining: number;
    /** Encaissé sur les équipes inscrites (plafonné à leur dû), pour la barre de progression */
    collectedOnDue: number;
    /** 0 à 100 */
    percent: number;
    /** Équipes payées ou offertes */
    upToDate: number;
    teams: number;
    /** À rembourser (équipes qui ne jouent pas) */
    toRefund: number;
    byMethod: { method: PaymentMethod; amount: number; count: number }[];
    byDraw: DrawTotals[];
    byStatus: Record<PaymentStatus, number>;
  };
};

const byNewest = (a: PaymentRecord, b: PaymentRecord) => b.paidOn.localeCompare(a.paidOn) || b.createdAt.localeCompare(a.createdAt);

/** Tableau des paiements : lignes des équipes confirmées des tableaux payants, à rembourser, totaux. */
export function buildPaymentsBoard(input: PaymentsInput): PaymentsBoard {
  const { currency } = input;
  const round = (n: number) => roundAmount(n, currency);
  const waived = new Set(input.waivedTeamIds);
  const byTeam = new Map<string, PaymentRecord[]>();
  for (const p of input.payments) {
    if (!p.teamId) continue;
    const list = byTeam.get(p.teamId) ?? [];
    list.push(p);
    byTeam.set(p.teamId, list);
  }
  const rows: PaymentRow[] = [];
  const refunds: RefundRow[] = [];
  const freeDraws: { id: string; name: string }[] = [];
  const byDraw: DrawTotals[] = [];
  const knownTeams = new Set<string>();

  for (const draw of input.draws) {
    for (const team of draw.teams) knownTeams.add(team.id);
    const fee = draw.fee;
    if (!fee) freeDraws.push({ id: draw.id, name: draw.name });
    const drawTotals: DrawTotals | null = fee ? { drawId: draw.id, name: draw.name, fee, expected: 0, collected: 0, teams: 0 } : null;
    for (const team of draw.teams) {
      const all = (byTeam.get(team.id) ?? []).slice().sort(byNewest);
      const active = all.filter((p) => !p.cancelledAt);
      const paid = round(active.reduce((s, p) => s + p.amount, 0));
      if (team.status !== "confirmed") {
        if (active.length) refunds.push({ key: team.id, teamId: team.id, teamName: team.name, drawName: draw.name, reason: team.status, paid, payments: active });
        continue;
      }
      if (!fee) {
        // Tableau devenu gratuit : les paiements déjà reçus restent visibles, à rembourser.
        if (active.length) refunds.push({ key: team.id, teamId: team.id, teamName: team.name, drawName: draw.name, reason: "free", paid, payments: active });
        continue;
      }
      const isWaived = waived.has(team.id);
      const due = teamDue(fee, team.playerCount);
      const status = paymentStatus(due, paid, isWaived);
      const remaining = isWaived || due === null ? 0 : Math.max(0, round(due - paid));
      rows.push({
        teamId: team.id,
        teamName: team.name,
        drawId: draw.id,
        drawName: draw.name,
        fee,
        playerCount: team.playerCount,
        due,
        paid,
        remaining,
        status,
        waived: isWaived,
        payments: active,
        cancelled: all.filter((p) => p.cancelledAt),
      });
      if (drawTotals) {
        drawTotals.teams += 1;
        if (!isWaived && due !== null) drawTotals.expected = round(drawTotals.expected + due);
        drawTotals.collected = round(drawTotals.collected + paid);
      }
    }
    if (drawTotals) byDraw.push(drawTotals);
  }

  // Équipes supprimées (ou d'un tableau supprimé) : paiements actifs regroupés par nom.
  const removed = new Map<string, RefundRow>();
  for (const p of input.payments) {
    if (p.cancelledAt || (p.teamId && knownTeams.has(p.teamId))) continue;
    const key = p.teamId ?? `${p.drawLabel}\u0000${p.teamLabel}`;
    const row: RefundRow = removed.get(key) ?? { key, teamId: null, teamName: p.teamLabel, drawName: p.drawLabel, reason: "removed", paid: 0, payments: [] };
    row.payments.push(p);
    row.paid = round(row.paid + p.amount);
    removed.set(key, row);
  }
  for (const row of removed.values()) {
    row.payments.sort(byNewest);
    refunds.push(row);
  }

  const methods = new Map<PaymentMethod, { amount: number; count: number }>();
  let collected = 0;
  for (const p of input.payments) {
    if (p.cancelledAt) continue;
    collected += p.amount;
    const m = methods.get(p.method) ?? { amount: 0, count: 0 };
    m.amount = round(m.amount + p.amount);
    m.count += 1;
    methods.set(p.method, m);
  }
  const expected = round(rows.reduce((s, r) => s + (r.waived || r.due === null ? 0 : r.due), 0));
  const remaining = round(rows.reduce((s, r) => s + r.remaining, 0));
  const collectedOnDue = round(expected - remaining);
  const byStatus: Record<PaymentStatus, number> = { paid: 0, partial: 0, unpaid: 0, waived: 0 };
  for (const r of rows) byStatus[r.status] += 1;
  const order = [...PAYMENT_METHODS, "online"] as PaymentMethod[];

  return {
    currency,
    rows,
    refunds,
    freeDraws,
    totals: {
      collected: round(collected),
      expected,
      remaining,
      collectedOnDue,
      percent: expected > 0 ? Math.min(100, Math.round((collectedOnDue / expected) * 100)) : 0,
      upToDate: byStatus.paid + byStatus.waived,
      teams: rows.length,
      toRefund: round(refunds.reduce((s, r) => s + r.paid, 0)),
      byMethod: order.filter((m) => methods.has(m)).map((m) => ({ method: m, ...methods.get(m)! })),
      byDraw,
      byStatus,
    },
  };
}

/** Statut : un statut, « all », ou « due » (pas payé et partiel : équipes à relancer). */
export type PaymentFilter = { status: PaymentStatus | "all" | "due"; drawId: string | "all"; query: string };

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Filtre par statut, tableau et recherche (nom d'équipe ou de joueur, sans accents). */
export function filterPaymentRows(rows: PaymentRow[], filter: PaymentFilter): PaymentRow[] {
  const q = fold(filter.query);
  return rows.filter(
    (r) =>
      (filter.status === "all" || r.status === filter.status || (filter.status === "due" && (r.status === "unpaid" || r.status === "partial"))) &&
      (filter.drawId === "all" || r.drawId === filter.drawId) &&
      (!q || fold(r.teamName).includes(q) || fold(r.drawName).includes(q)),
  );
}

/** Montants proposés à l'encaissement : le reste, la moitié (arrondie à l'unité supérieure). */
export function suggestedAmounts(remaining: number, currency: Currency): { kind: "rest" | "half"; amount: number }[] {
  if (remaining <= 0) return [];
  const half = Math.ceil(remaining / 2);
  const list: { kind: "rest" | "half"; amount: number }[] = [{ kind: "rest", amount: roundAmount(remaining, currency) }];
  if (half > 0 && half < remaining) list.push({ kind: "half", amount: half });
  return list;
}

/* ---------- Saisie ---------- */

/** Formulaire « Enregistrer un paiement » (montant saisi, moyen, date, note). Erreurs : clés `errors.payments.*`. */
export function paymentFormSchema(currency: Currency) {
  return z.object({
    amount: z.string().superRefine((value, ctx) => {
      const n = parseAmount(value, currency);
      if (n === null) ctx.addIssue({ code: "custom", message: "errors.payments.amountRequired" });
      else if (Number.isNaN(n)) ctx.addIssue({ code: "custom", message: currencyDecimals(currency) === 0 ? "errors.payments.amountWhole" : "errors.payments.amountInvalid" });
      else if (n <= 0 || n > MAX_AMOUNT) ctx.addIssue({ code: "custom", message: "errors.payments.amountInvalid" });
    }),
    method: z.enum(PAYMENT_METHODS, { message: "errors.payments.methodRequired" }),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.payments.dateInvalid" }),
    note: z.string().max(200, { message: "errors.payments.noteTooLong" }),
  });
}

export type PaymentFormValues = { amount: string; method: (typeof PAYMENT_METHODS)[number]; paidOn: string; note: string };

/** Prix d'un tableau saisi dans « Tarifs des tableaux » (vide : gratuit). */
export function parseFeeInput(text: string, currency: Currency): { ok: true; amount: number | null } | { ok: false; error: string } {
  const n = parseAmount(text, currency);
  if (n === null) return { ok: true, amount: null };
  if (Number.isNaN(n)) return { ok: false, error: currencyDecimals(currency) === 0 ? "errors.payments.amountWhole" : "errors.payments.amountInvalid" };
  if (n <= 0 || n > MAX_AMOUNT) return { ok: false, error: "errors.payments.amountInvalid" };
  return { ok: true, amount: n };
}

/* ---------- Export CSV ---------- */

function csvCell(value: string, sep: string): string {
  return /["\n\r]/.test(value) || value.includes(sep) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Export CSV (tableur) : une ligne par équipe, puis les paiements à rembourser. Séparateur « ; » (virgule
 * décimale), « , » en anglais ; montants sans symbole, monnaie dans sa colonne ; dates AAAA-MM-JJ.
 */
export function paymentsCsv(i18n: CoreI18n, board: PaymentsBoard): string {
  const { t, locale } = i18n;
  const sep = locale === "en" ? "," : ";";
  const amount = (n: number | null) => (n === null ? "" : formatAmountInput(locale, n, board.currency, true));
  const methods = (list: PaymentRecord[]) => [...new Set(list.map((p) => paymentMethodLabel(i18n, p.method)))].join(", ");
  const detail = (list: PaymentRecord[]) =>
    list
      .slice()
      .reverse()
      .map((p) => `${p.paidOn} ${paymentMethodLabel(i18n, p.method)} ${amount(p.amount)}${p.note ? ` (${p.note})` : ""}`)
      .join(" | ");
  const header = ["team", "draw", "status", "due", "paid", "remaining", "currency", "methods", "lastPayment", "payments"].map((k) => t(`core.payments.csv.${k}`));
  const lines = [header];
  for (const r of board.rows) {
    lines.push([
      r.teamName,
      r.drawName,
      paymentStatusLabel(i18n, r.status),
      r.waived ? amount(0) : amount(r.due),
      amount(r.paid),
      amount(r.remaining),
      board.currency,
      methods(r.payments),
      r.payments[0]?.paidOn ?? "",
      detail(r.payments),
    ]);
  }
  for (const r of board.refunds) {
    lines.push([
      r.teamName,
      r.drawName,
      t("core.payments.status.refund"),
      "",
      amount(r.paid),
      "",
      board.currency,
      methods(r.payments),
      r.payments[0]?.paidOn ?? "",
      detail(r.payments),
    ]);
  }
  return lines.map((cells) => cells.map((c) => csvCell(c, sep)).join(sep)).join("\r\n") + "\r\n";
}

/** Nom du fichier exporté : « paiements-open-2026.csv ». */
export function paymentsCsvFileName(i18n: CoreI18n, tournamentName: string): string {
  const slug = fold(tournamentName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${i18n.t("core.payments.csv.fileName")}${slug ? `-${slug}` : ""}.csv`;
}
