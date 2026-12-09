import { describe, expect, it } from "vitest";
import { LOCALES } from "@tournois/i18n";
import {
  emptyPaymentReceipts,
  parsePaymentReceipts,
  parseReceiptResult,
  paymentReceiptEmail,
  receiptHistoryText,
  receiptRecipientLabel,
  receiptResendState,
  receiptResultMessage,
  receiptsInLastDay,
  type PaymentReceiptEmailData,
  type ReceiptSend,
} from "./payment-receipts";
import { parsePaymentReminders, teamPaymentHistory } from "./payment-reminders";
import { formatMoney, type PaymentRow } from "./payments";
import { testI18n } from "./test-i18n";

const fr = testI18n("fr");
const en = testI18n("en");
const NOW = new Date("2026-11-19T15:00:00Z");

const send = (over: Partial<ReceiptSend> = {}): ReceiptSend => ({
  id: "s1",
  at: "2026-11-19T14:00:00Z",
  kind: "auto",
  number: "OPL-0007",
  by: "Ousmane",
  status: "ok",
  error: null,
  ...over,
});

const base: PaymentReceiptEmailData = {
  number: "OPL-0007",
  tournament: "Open de padel du Lac",
  startsOn: "2026-11-14",
  endsOn: "2026-11-27",
  venue: "Club de padel du Lac",
  city: "Dakar",
  team: "Les Lions du Lac",
  draw: "P250 Mixte",
  players: ["Awa Diop", "Moussa Sarr"],
  amount: 10000,
  method: "mobile_money",
  paidOn: "2026-11-19",
  collectedBy: "Ousmane",
  currency: "XOF",
  due: 20000,
  waived: false,
  paidTotal: 10000,
  tournamentUrl: "https://tournaone.com/t/abc",
  sponsors: [{ name: "Teranga Sport", logoUrl: null }, { name: "Café Baobab", logoUrl: null }],
};

describe("données des reçus", () => {
  it("lit la réponse de la base", () => {
    const data = parsePaymentReceipts({
      default: false,
      day_limit: 3,
      recipients: { t1: { email: "awa@exemple.com", source: "contact" }, t2: { email: "lion@test.fr", source: "account" }, t3: { email: null } },
      payments: { p1: [{ id: "r1", at: "2026-11-19T14:00:00Z", kind: "resend", number: "OPL-0001", by: "Sofia", status: "pending", error: null }] },
    });
    expect(data.default).toBe(false);
    expect(Object.keys(data.recipients)).toEqual(["t1", "t2"]);
    expect(data.recipients.t2).toEqual({ email: "lion@test.fr", source: "account" });
    expect(data.payments.p1![0]).toMatchObject({ kind: "resend", number: "OPL-0001", status: "pending" });
    expect(parsePaymentReceipts(null)).toEqual(emptyPaymentReceipts());
    expect(parsePaymentReminders({ teams: {} }).receipts.default).toBe(true);
    expect(parsePaymentReminders({ teams: {}, receipts: { default: false } }).receipts.default).toBe(false);
  });

  it("destinataire affiché dans Encaisser", () => {
    expect(receiptRecipientLabel(fr, { email: "awa.diop@exemple.com", source: "contact" })).toBe("À awa.diop@exemple.com (contact de l'équipe)");
    expect(receiptRecipientLabel(fr, { email: "lion@test.fr", source: "account" })).toBe("À lion@test.fr (compte de l'équipe)");
    expect(receiptRecipientLabel(fr, undefined)).toBe("Pas d'e-mail pour cette équipe");
    for (const locale of LOCALES) expect(receiptRecipientLabel(testI18n(locale), undefined)).not.toMatch(/[{}]/);
  });

  it("« Renvoyer le reçu » : annulé, sans e-mail, limite de 3 par 24 h", () => {
    const to = { email: "a@b.c", source: "contact" as const };
    expect(receiptResendState({ cancelledAt: "2026-11-19T10:00:00Z" }, to, [], 3, NOW)).toBe("cancelled");
    expect(receiptResendState({ cancelledAt: null }, undefined, [], 3, NOW)).toBe("no_email");
    const three = [send(), send({ id: "s2" }), send({ id: "s3" })];
    expect(receiptsInLastDay(three, NOW)).toBe(3);
    expect(receiptResendState({ cancelledAt: null }, to, three, 3, NOW)).toBe("limit");
    expect(receiptResendState({ cancelledAt: null }, to, [...three.slice(1), send({ at: "2026-11-18T14:00:00Z" })], 3, NOW)).toBe("ok");
  });

  it("messages après un renvoi", () => {
    expect(receiptResultMessage(fr, parseReceiptResult({ status: "sent", number: "OPL-0007", email: "awa@exemple.com" }))).toBe("Reçu OPL-0007 envoyé à awa@exemple.com.");
    expect(receiptResultMessage(fr, parseReceiptResult({ status: "cancelled", number: "OPL-0005" }))).toBe("Paiement annulé ou remboursé : pas de reçu.");
    expect(receiptResultMessage(en, parseReceiptResult({ status: "limit", number: "OPL-0002" }))).toBe("Receipt OPL-0002: no more than 3 sends a day, try again tomorrow.");
    expect(parseReceiptResult({ status: "weird" }).status).toBe("not_found");
  });
});

describe("historique de l'équipe", () => {
  it("« Reçu OPL-0007 envoyé » selon l'état et le type d'envoi", () => {
    expect(receiptHistoryText(fr, send())).toBe("Reçu OPL-0007 envoyé");
    expect(receiptHistoryText(fr, send({ kind: "resend", by: "Camille" }))).toBe("Reçu OPL-0007 renvoyé · par Camille");
    expect(receiptHistoryText(fr, send({ status: "pending" }))).toBe("Reçu OPL-0007 en cours d'envoi");
    expect(receiptHistoryText(fr, send({ status: "failed", error: "email_unavailable" }))).toBe("Reçu OPL-0007 non envoyé");
    expect(receiptHistoryText(fr, send({ status: "skipped" }))).toBe("Reçu OPL-0007 non envoyé (paiement annulé)");
    expect(receiptHistoryText(en, send({ kind: "resend", by: null }))).toBe("Receipt OPL-0007 resent");
    for (const locale of LOCALES) {
      const text = receiptHistoryText(testI18n(locale), send());
      expect(text).toContain("OPL-0007");
      expect(text).not.toMatch(/[{}]/);
    }
  });

  it("entrées des reçus mêlées aux paiements", () => {
    const row: PaymentRow = {
      teamId: "t1",
      teamName: "Les Lions du Lac",
      drawId: "d1",
      drawName: "P250 Mixte",
      fee: { amount: 10000, per: "player" },
      playerCount: 2,
      due: 20000,
      paid: 10000,
      remaining: 10000,
      status: "partial",
      waived: false,
      payments: [
        {
          id: "p1", teamId: "t1", drawId: "d1", teamLabel: "Les Lions du Lac", drawLabel: "P250 Mixte", amount: 10000, method: "mobile_money",
          paidOn: "2026-11-19", note: null, createdByName: "Ousmane", createdAt: "2026-11-19T13:00:00Z", updatedByName: null,
          cancelledAt: null, cancelledByName: null, cancelReason: null, receiptNumber: "OPL-0007",
        },
      ],
      cancelled: [],
    };
    const receipts = { ...emptyPaymentReceipts(), payments: { p1: [send({ id: "r2", at: "2026-11-19T14:30:00Z", kind: "resend" }), send()] } };
    const entries = teamPaymentHistory(fr, row, undefined, "XOF", receipts);
    expect(entries.map((e) => e.text)).toEqual([
      "Reçu OPL-0007 renvoyé · par Ousmane",
      "Reçu OPL-0007 envoyé",
      `Acompte ${formatMoney("fr", 10000, "XOF")} · Mobile money`,
    ]);
    expect(entries[0]!.tone).toBe("ok");
    expect(teamPaymentHistory(fr, row, undefined, "XOF").length).toBe(1);
  });
});

describe("e-mail du reçu", () => {
  it("français, franc CFA, acompte : reste à payer", () => {
    const mail = paymentReceiptEmail(fr, base);
    expect(mail.subject).toBe("Reçu de paiement OPL-0007 · Open de padel du Lac");
    for (const part of [
      "Reçu n° OPL-0007",
      "Paiement reçu, merci !",
      "Montant reçu : 10 000 F CFA",
      "Date : Jeudi 19 novembre 2026",
      "Moyen : Mobile money",
      "Encaissé par : Ousmane (organisation)",
      "Inscription due : 20 000 F CFA",
      "Total réglé : 10 000 F CFA",
      "Reste à payer : 10 000 F CFA",
      "Joueurs : Awa Diop, Moussa Sarr · Tournoi du sam. 14 au ven. 27 novembre 2026, Club de padel du Lac, Dakar.",
      "il ne constitue pas une facture",
      "Avec le soutien de Teranga Sport et Café Baobab.",
      "Voir le tournoi : https://tournaone.com/t/abc",
    ])
      expect(mail.text).toContain(part);
    expect(mail.text).not.toContain("entièrement réglée");
    expect(mail.html).toContain("<strong>Les Lions du Lac</strong>");
    expect(mail.html).toContain("<strong>Open de padel du Lac</strong>");
    expect(mail.html).toContain("#B42318");
  });

  it("réglé en totalité : « Inscription entièrement réglée ✓ » à la place du reste", () => {
    const mail = paymentReceiptEmail(fr, { ...base, paidTotal: 20000 });
    expect(mail.text).toContain("Inscription entièrement réglée ✓");
    expect(mail.text).not.toContain("Reste à payer");
    expect(mail.html).toContain("Inscription entièrement réglée ✓");
  });

  it("anglais, euros, sans tableau, sans lieu, dû inconnu, sans sponsors", () => {
    const mail = paymentReceiptEmail(en, {
      ...base,
      currency: "EUR",
      amount: 20.5,
      due: null,
      paidTotal: 20.5,
      draw: null,
      venue: null,
      city: null,
      collectedBy: null,
      method: "card",
      sponsors: [],
    });
    expect(mail.subject).toBe("Payment receipt OPL-0007 · Open de padel du Lac");
    expect(mail.text).toContain("Amount received : €20.50");
    expect(mail.text).toContain("Received by : The tournament organisers");
    expect(mail.text).toContain("Total paid : €20.50");
    expect(mail.text).not.toContain("Entry fee due");
    expect(mail.text).not.toContain("Still to pay");
    expect(mail.text).not.toContain("fully paid");
    expect(mail.text).toMatch(/Tournament from .* 2026\./);
    expect(mail.text).toContain("have received your payment for the entry of Les Lions du Lac.");
    expect(mail.text).not.toContain("With the support");
  });

  it("équipe offerte", () => {
    const mail = paymentReceiptEmail(fr, { ...base, waived: true });
    expect(mail.text).toContain("Inscription due : Offerte");
    expect(mail.text).toContain("Inscription entièrement réglée ✓");
  });

  it("noms échappés dans le HTML", () => {
    const mail = paymentReceiptEmail(fr, { ...base, team: "<b>X</b> & co", tournament: "Open <script>" });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;b&gt;X&lt;/b&gt; &amp; co");
  });

  it("6 langues : aucun paramètre oublié", () => {
    for (const locale of LOCALES) {
      const i18n = testI18n(locale);
      for (const data of [base, { ...base, paidTotal: 20000, draw: null, venue: null, city: null, collectedBy: null }]) {
        const mail = paymentReceiptEmail(i18n, data);
        for (const s of [mail.subject, mail.text]) {
          expect(s).not.toMatch(/[{}\u0001]/);
          expect(s).toContain("OPL-0007");
        }
        expect(mail.html).not.toMatch(/\u0001/);
      }
    }
  });
});
