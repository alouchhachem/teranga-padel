import { describe, expect, it } from "vitest";
import {
  buildPaymentsBoard,
  currencySymbol,
  entryFeeLabel,
  filterPaymentRows,
  formatAmountInput,
  formatMoney,
  parseAmount,
  parseFeeInput,
  paymentFormSchema,
  paymentsCsv,
  paymentsCsvFileName,
  paymentStatus,
  suggestedAmounts,
  teamDue,
  type PaymentRecord,
  type PaymentsInput,
} from "./payments";
import { i18nFr, testI18n } from "./test-i18n";

const nbsp = (s: string) => s.replace(/[  ]/g, " ");

let n = 0;
function pay(teamId: string | null, amount: number, method: PaymentRecord["method"] = "cash", extra: Partial<PaymentRecord> = {}): PaymentRecord {
  n += 1;
  return {
    id: `p${n}`,
    teamId,
    drawId: "d1",
    teamLabel: "Équipe supprimée",
    drawLabel: "P500 H",
    amount,
    method,
    paidOn: `2026-11-${String(10 + n).padStart(2, "0")}`,
    note: null,
    createdByName: "Olivia",
    createdAt: `2026-11-${String(10 + n).padStart(2, "0")}T10:00:00Z`,
    updatedByName: null,
    cancelledAt: null,
    cancelledByName: null,
    cancelReason: null,
    ...extra,
  };
}

function input(payments: PaymentRecord[], waived: string[] = []): PaymentsInput {
  return {
    currency: "EUR",
    draws: [
      {
        id: "d1",
        name: "P500 H",
        fee: { amount: 40, per: "team" },
        teams: [
          { id: "a", name: "Lambert / Roche", status: "confirmed", playerCount: 2 },
          { id: "b", name: "Martin / Roux", status: "confirmed", playerCount: 2 },
          { id: "c", name: "Attieh / Gaffari", status: "confirmed", playerCount: 2 },
          { id: "w", name: "Sy / Diop", status: "waitlisted", playerCount: 2 },
          { id: "o", name: "Offerts", status: "confirmed", playerCount: 2 },
        ],
      },
      {
        id: "d2",
        name: "U11",
        fee: { amount: 10, per: "player" },
        teams: [
          { id: "u1", name: "Les Aigles", status: "confirmed", playerCount: 7 },
          { id: "u2", name: "Sans joueurs", status: "confirmed", playerCount: 0 },
        ],
      },
      { id: "d3", name: "Loisir", fee: null, teams: [{ id: "l1", name: "Loisirs", status: "confirmed", playerCount: 2 }] },
    ],
    payments,
    waivedTeamIds: waived,
  };
}

describe("montants et monnaies", () => {
  it("formate selon la langue, sans décimales pour un montant entier et pour le franc CFA", () => {
    expect(nbsp(formatMoney("fr", 20, "EUR"))).toBe("20 €");
    expect(nbsp(formatMoney("fr", 20.5, "EUR"))).toBe("20,50 €");
    expect(nbsp(formatMoney("en", 20.5, "EUR"))).toBe("€20.50");
    expect(nbsp(formatMoney("de", 1250, "EUR"))).toBe("1.250 €");
    expect(nbsp(formatMoney("fr", 15000, "XOF"))).toBe("15 000 F CFA");
    expect(nbsp(formatMoney("en", 15000, "XOF"))).toBe("F CFA 15,000");
    expect(nbsp(formatMoney("en", 20, "GBP"))).toBe("£20");
    expect(nbsp(formatMoney("pl", 20, "PLN"))).toBe("20 zł");
    expect(nbsp(formatMoney("fr", 20, "CHF"))).toBe("20 CHF");
    expect(nbsp(formatMoney("fr", 20, "USD"))).toBe("20 $US");
    expect(currencySymbol("fr", "EUR")).toBe("€");
    expect(formatAmountInput("fr", 20.5, "EUR", true)).toBe("20,50");
    expect(formatAmountInput("en", 15000, "XOF", true)).toBe("15000");
  });

  it("lit les montants saisis", () => {
    expect(parseAmount("20", "EUR")).toBe(20);
    expect(parseAmount("20,5", "EUR")).toBe(20.5);
    expect(parseAmount("20.50 €", "EUR")).toBe(20.5);
    expect(parseAmount("1 250,75", "EUR")).toBe(1250.75);
    expect(parseAmount("15 000", "XOF")).toBe(15000);
    expect(parseAmount("15.000", "XOF")).toBe(15000);
    expect(parseAmount("12,5", "XOF")).toBeNaN();
    expect(parseAmount("12,345", "EUR")).toBe(12345);
    expect(parseAmount("abc", "EUR")).toBeNaN();
    expect(parseAmount("12,5,0", "EUR")).toBeNaN();
    expect(parseAmount("1.250,75", "EUR")).toBe(1250.75);
    expect(parseAmount("1,250.75", "EUR")).toBe(1250.75);
    expect(parseAmount("1.250.000", "XOF")).toBe(1250000);
    expect(parseAmount("  ", "EUR")).toBeNull();
    expect(parseAmount("", "EUR")).toBeNull();
    expect(parseFeeInput("", "EUR")).toEqual({ ok: true, amount: null });
    expect(parseFeeInput("0", "EUR")).toEqual({ ok: false, error: "errors.payments.amountInvalid" });
    expect(parseFeeInput("2,5", "XOF")).toEqual({ ok: false, error: "errors.payments.amountWhole" });
  });

  it("libellé du prix dans les 6 langues", () => {
    expect(nbsp(entryFeeLabel(i18nFr, { amount: 20, per: "player" }, "EUR"))).toBe("20 € par joueur");
    expect(nbsp(i18nFr.t("core.payments.registrationFee", { fee: entryFeeLabel(i18nFr, { amount: 20, per: "player" }, "EUR") }))).toBe("Inscription : 20 € par joueur");
    expect(nbsp(entryFeeLabel(testI18n("en"), { amount: 40, per: "team" }, "GBP"))).toBe("£40 per team");
    expect(nbsp(entryFeeLabel(testI18n("de"), { amount: 10000, per: "team" }, "XOF"))).toBe("10.000 F CFA pro Team");
    for (const l of ["es", "pl", "nl"] as const) expect(entryFeeLabel(testI18n(l), { amount: 5, per: "player" }, "EUR")).toMatch(/5/);
  });
});

describe("dû et statut", () => {
  it("prix par équipe ou par joueur", () => {
    expect(teamDue({ amount: 40, per: "team" }, 2)).toBe(40);
    expect(teamDue({ amount: 20, per: "player" }, 2)).toBe(40);
    expect(teamDue({ amount: 10, per: "player" }, 0)).toBeNull();
  });
  it("payé, partiel, pas payé, offert", () => {
    expect(paymentStatus(40, 40, false)).toBe("paid");
    expect(paymentStatus(40, 50, false)).toBe("paid");
    expect(paymentStatus(40, 20, false)).toBe("partial");
    expect(paymentStatus(40, 0, false)).toBe("unpaid");
    expect(paymentStatus(40, 0, true)).toBe("waived");
    expect(paymentStatus(null, 10, false)).toBe("partial");
  });
  it("montants proposés : le reste, la moitié", () => {
    expect(suggestedAmounts(40, "EUR")).toEqual([{ kind: "rest", amount: 40 }, { kind: "half", amount: 20 }]);
    expect(suggestedAmounts(15, "EUR")).toEqual([{ kind: "rest", amount: 15 }, { kind: "half", amount: 8 }]);
    expect(suggestedAmounts(1, "EUR")).toEqual([{ kind: "rest", amount: 1 }]);
    expect(suggestedAmounts(0, "EUR")).toEqual([]);
  });
});

describe("tableau des paiements", () => {
  const payments = [
    pay("a", 20, "cash"),
    pay("a", 20, "mobile_money"),
    pay("b", 15, "card"),
    pay("b", 10, "card", { cancelledAt: "2026-11-20T10:00:00Z", cancelReason: "cancelled" }),
    pay("w", 40, "transfer"),
    pay(null, 30, "cheque", { teamLabel: "Retirés / Partis" }),
    pay("u1", 50, "transfer"),
    pay("l1", 5, "cash"),
  ];
  const board = buildPaymentsBoard(input(payments, ["o"]));

  it("lignes des équipes confirmées des tableaux payants", () => {
    expect(board.rows.map((r) => `${r.teamName}:${r.status}:${r.paid}/${r.due}`)).toEqual([
      "Lambert / Roche:paid:40/40",
      "Martin / Roux:partial:15/40",
      "Attieh / Gaffari:unpaid:0/40",
      "Offerts:waived:0/40",
      "Les Aigles:partial:50/70",
      "Sans joueurs:unpaid:0/null",
    ]);
    expect(board.rows[1].cancelled).toHaveLength(1);
    expect(board.freeDraws).toEqual([{ id: "d3", name: "Loisir" }]);
  });

  it("à rembourser : liste d'attente, équipe supprimée, tableau devenu gratuit", () => {
    expect(board.refunds.map((r) => `${r.teamName}:${r.reason}:${r.paid}`)).toEqual(["Sy / Diop:waitlisted:40", "Loisirs:free:5", "Retirés / Partis:removed:30"]);
  });

  it("totaux", () => {
    expect(board.totals.collected).toBe(180);
    expect(board.totals.expected).toBe(40 * 3 + 70);
    expect(board.totals.remaining).toBe(0 + 25 + 40 + 20);
    expect(board.totals.collectedOnDue).toBe(105);
    expect(board.totals.percent).toBe(55);
    expect(board.totals.upToDate).toBe(2);
    expect(board.totals.teams).toBe(6);
    expect(board.totals.toRefund).toBe(75);
    expect(board.totals.byStatus).toEqual({ paid: 1, partial: 2, unpaid: 2, waived: 1 });
    expect(board.totals.byMethod).toEqual([
      { method: "cash", amount: 25, count: 2 },
      { method: "card", amount: 15, count: 1 },
      { method: "transfer", amount: 90, count: 2 },
      { method: "cheque", amount: 30, count: 1 },
      { method: "mobile_money", amount: 20, count: 1 },
    ]);
    expect(board.totals.byDraw.map((d) => `${d.name}:${d.collected}/${d.expected}`)).toEqual(["P500 H:55/120", "U11:50/70"]);
  });

  it("filtres : statut, tableau, recherche sans accents", () => {
    expect(filterPaymentRows(board.rows, { status: "partial", drawId: "all", query: "" }).map((r) => r.teamId)).toEqual(["b", "u1"]);
    expect(filterPaymentRows(board.rows, { status: "all", drawId: "d2", query: "" }).map((r) => r.teamId)).toEqual(["u1", "u2"]);
    expect(filterPaymentRows(board.rows, { status: "all", drawId: "all", query: "roché" }).map((r) => r.teamId)).toEqual(["a"]);
  });

  it("export CSV", () => {
    const csv = paymentsCsv(i18nFr, board);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Équipe;Tableau;Statut;Dû;Payé;Reste;Monnaie;Moyens;Dernier paiement;Paiements (date, moyen, montant)");
    expect(lines[1]).toMatch(/^Lambert \/ Roche;P500 H;Payé;40,00;40,00;0,00;EUR;Mobile money, Espèces;2026-11-\d\d;2026-11-\d\d Espèces 20,00 \| 2026-11-\d\d Mobile money 20,00$/);
    expect(lines[4]).toBe("Offerts;P500 H;Offert;0,00;0,00;0,00;EUR;;;");
    expect(lines[6]).toBe("Sans joueurs;U11;Pas payé;;0,00;0,00;EUR;;;");
    expect(lines.at(-1)).toMatch(/^Retirés \/ Partis;P500 H;À rembourser;;30,00;;EUR;Chèque;/);
    expect(paymentsCsv(testI18n("en"), board).split("\r\n")[0]).toBe("Team,Category,Status,Due,Paid,Remaining,Currency,Methods,Last payment,\"Payments (date, method, amount)\"");
    expect(paymentsCsvFileName(i18nFr, "Open de padel du Lac 2026")).toBe("paiements-open-de-padel-du-lac-2026.csv");
  });

  it("franc CFA : montants entiers", () => {
    const base = input([pay("a", 5000, "mobile_money")]);
    base.draws[0].fee = { amount: 10000, per: "team" };
    const cfa = buildPaymentsBoard({ ...base, currency: "XOF" });
    expect(cfa.rows[0].remaining).toBe(5000);
    expect(cfa.rows[0].status).toBe("partial");
    expect(paymentsCsv(i18nFr, cfa).split("\r\n")[1]).toContain(";5000;");
  });
});

describe("formulaire", () => {
  it("valide montant, moyen, date, note", () => {
    const schema = paymentFormSchema("EUR");
    expect(schema.safeParse({ amount: "20", method: "cash", paidOn: "2026-11-24", note: "" }).success).toBe(true);
    const bad = schema.safeParse({ amount: "0", method: "bitcoin", paidOn: "hier", note: "x".repeat(201) });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues.map((i) => i.message).sort()).toEqual(
      ["errors.payments.amountInvalid", "errors.payments.dateInvalid", "errors.payments.methodRequired", "errors.payments.noteTooLong"].sort(),
    );
    expect(paymentFormSchema("XOF").safeParse({ amount: "12,5", method: "cash", paidOn: "2026-11-24", note: "" }).error!.issues[0].message).toBe("errors.payments.amountWhole");
  });
});
