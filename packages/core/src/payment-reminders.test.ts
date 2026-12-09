import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LOCALES } from "@tournois/i18n";
import { intlTag } from "./i18n";
import {
  canRemindNow,
  defaultReminderText,
  fillReminderMessage,
  lastReminderLabel,
  messageSegments,
  nextReminderLabel,
  parsePaymentReminders,
  parseReminderResults,
  paymentInfoLines,
  paymentReminderEmail,
  reachLabel,
  reminderHistoryText,
  reminderResultSummary,
  reminderTokenLabels,
  teamPaymentHistory,
  toDisplayMessage,
  toStoredMessage,
  type TeamReminderInfo,
} from "./payment-reminders";
import { CURRENCIES, formatMoney, type PaymentRow } from "./payments";
import { guestRegistrationEmail } from "./guest-registration";
import { testI18n } from "./test-i18n";

const fr = testI18n("fr");
const MIGRATIONS = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));

/** Dernier bloc `$tag$…$tag$` des migrations (celui qui fait foi). */
function lastBlock(tag: string): Record<string, unknown> {
  let found: string | null = null;
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    for (const m of sql.matchAll(new RegExp(`\\$${tag}\\$(\\{[\\s\\S]*?\\})\\$${tag}\\$`, "g"))) found = m[1];
  }
  if (!found) throw new Error(`Aucun bloc $${tag}$`);
  return JSON.parse(found);
}

type MoneyFormat = { prefix: string; suffix: string; group: string; decimal: string; minGroup: number };

/** Même calcul que private.format_money (migration des relances). */
function sqlFormatMoney(f: MoneyFormat, amount: number, decimals: number): string {
  const v = Math.round(Math.abs(amount) * 10 ** decimals) / 10 ** decimals;
  let int = String(Math.trunc(v));
  const frac = v !== Math.trunc(v) ? f.decimal + String(Math.round((v - Math.trunc(v)) * 100)).padStart(2, "0") : "";
  let out = "";
  if (int.length >= f.minGroup) {
    while (int.length > 3) {
      out = f.group + int.slice(-3) + out;
      int = int.slice(0, -3);
    }
  }
  return f.prefix + int + out + frac + f.suffix;
}

describe("montants et dates écrits par la base (notifications)", () => {
  const money = lastBlock("money") as Record<string, MoneyFormat>;
  it("un format par langue et par monnaie", () => {
    expect(Object.keys(money).sort()).toEqual(LOCALES.flatMap((l) => CURRENCIES.map((c) => `${l}-${c}`)).sort());
  });
  for (const locale of LOCALES) {
    it(`${locale} : identiques à formatMoney`, () => {
      for (const currency of CURRENCIES) {
        for (const amount of currency === "XOF" ? [5, 2000, 15000, 20000, 1250000] : [5, 20.5, 2000, 15000, 1234.5, 1234567.89]) {
          expect(sqlFormatMoney(money[`${locale}-${currency}`], amount, currency === "XOF" ? 0 : 2), `${locale} ${currency} ${amount}`).toBe(formatMoney(locale, amount, currency));
        }
      }
    });
  }
  const texts = lastBlock("texts") as Record<string, Record<string, string>>;
  for (const locale of LOCALES) {
    it(`${locale} : mois et « jour mois » identiques à Intl`, () => {
      const months = texts[locale].months.split("|");
      const format = new Intl.DateTimeFormat(intlTag(locale), { day: "numeric", month: "long", timeZone: "UTC" });
      for (let m = 0; m < 12; m++) {
        const date = new Date(Date.UTC(2026, m, 14));
        expect(texts[locale].dayMonth.replace("{day}", "14").replace("{month}", months[m])).toBe(format.format(date));
      }
    });
  }
});

const info = (over: Partial<TeamReminderInfo> = {}): TeamReminderInfo => ({
  reach: "account",
  push: true,
  email: "a@b.c",
  phone: null,
  optedOut: false,
  confirmedAt: "2026-11-18T09:00:00Z",
  nextAt: null,
  history: [],
  ...over,
});

const row = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  teamId: "t1",
  teamName: "Team Baobab",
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
      id: "p1",
      teamId: "t1",
      drawId: "d1",
      teamLabel: "Team Baobab",
      drawLabel: "P250 Mixte",
      amount: 10000,
      method: "mobile_money",
      paidOn: "2026-11-19",
      note: null,
      createdByName: "Olivia",
      createdAt: "2026-11-19T10:00:00Z",
      updatedByName: null,
      cancelledAt: null,
      cancelledByName: null,
      cancelReason: null,
    },
  ],
  cancelled: [],
  ...over,
});

describe("équipes à relancer", () => {
  it("lecture de la base", () => {
    const data = parsePaymentReminders({
      instructions: "Wave",
      deadline: "2026-11-14",
      auto: ["week_before", "nope"],
      hour_count: 3,
      hour_limit: 200,
      teams: {
        t1: {
          reach: "guest",
          push: false,
          email: "x@resend.dev",
          phone: null,
          opted_out: false,
          confirmed_at: null,
          next_at: null,
          history: [{ id: "r1", at: "2026-11-22T10:00:00Z", kind: "manual", channel: "email", by: "Olivia", remaining: "10000.00", deliveries: [{ channel: "email", status: "ok", error: null }] }],
        },
      },
    });
    expect(data.auto).toEqual(["week_before"]);
    expect(data.teams.t1.reach).toBe("guest");
    expect(data.teams.t1.history[0].remaining).toBe(10000);
    expect(parseReminderResults({ results: [{ team_id: "t1", label: "A", status: "too_soon", next_at: "2026-11-26T09:42:00Z" }], sent: 0 }).results[0].status).toBe("too_soon");
  });

  it("relançable maintenant : doit payer, joignable, pas désinscrite, pas dans les 24 h", () => {
    const now = new Date("2026-11-25T12:00:00Z");
    expect(canRemindNow(row(), info(), now)).toBe(true);
    expect(canRemindNow(row({ status: "paid", remaining: 0 }), info(), now)).toBe(false);
    expect(canRemindNow(row(), info({ reach: "none" }), now)).toBe(false);
    expect(canRemindNow(row(), info({ optedOut: true }), now)).toBe(false);
    expect(canRemindNow(row(), info({ nextAt: "2026-11-26T09:42:00Z" }), now)).toBe(false);
    expect(canRemindNow(row(), info({ nextAt: "2026-11-25T09:42:00Z" }), now)).toBe(true);
  });

  it("contact et dernière relance (maquette)", () => {
    expect(reachLabel(fr, info())).toBe("Compte · 🔔 + ✉");
    expect(reachLabel(fr, info({ push: false }))).toBe("Compte · ✉");
    expect(reachLabel(fr, info({ reach: "guest", push: false }))).toBe("Sans compte · ✉");
    expect(reachLabel(fr, info({ reach: "none", phone: "+221" }))).toBe("Sans compte · ☎ seulement");
    const now = new Date("2026-11-25T12:00:00Z");
    expect(lastReminderLabel(fr, info(), now).text).toBe("Jamais relancée");
    expect(lastReminderLabel(fr, info({ history: [{ id: "r", at: "2026-11-22T11:00:00Z", kind: "manual", channel: "email", by: null, remaining: 1, deliveries: [] }] }), now).text).toBe("Relancée il y a 3 j");
    expect(lastReminderLabel(fr, info({ reach: "none" }), now)).toEqual({ text: "Pas d'e-mail", tone: "danger" });
    expect(nextReminderLabel(fr, "2026-11-26T09:42:00Z", now)).toBe("Prochaine relance possible demain à 09:42.");
    expect(nextReminderLabel(testI18n("en"), "2026-11-25T17:00:00Z", now)).toBe("Next reminder possible today at 17:00.");
  });

  it("résumé d'un envoi", () => {
    expect(reminderResultSummary(fr, [{ status: "sent" }, { status: "sent" }, { status: "too_soon" }, { status: "no_contact" }])).toBe(
      "2 relances envoyées · 1 déjà relancée il y a moins de 24 h · 1 sans e-mail (à relancer par téléphone)",
    );
    expect(reminderResultSummary(testI18n("pl"), [{ status: "sent" }, { status: "sent" }])).toBe("Wysłano 2 przypomnienia");
  });
});

describe("message et jetons", () => {
  const labels = reminderTokenLabels(fr);
  it("affiché ↔ enregistré", () => {
    const text = defaultReminderText(fr, { tournament: "Open de padel du Lac", deadline: "2026-11-14" });
    expect(text).toBe(
      "Bonjour, il reste [montant restant] à régler pour l'inscription de [nom de l'équipe] au tournoi « Open de padel du Lac ». Merci de régler avant le samedi 14 novembre.",
    );
    const stored = toStoredMessage(text, labels);
    expect(stored).toContain("il reste {amount} à régler pour l'inscription de {team} au");
    expect(toDisplayMessage(stored, labels)).toBe(text);
    expect(fillReminderMessage(stored, { amount: "10 000 F CFA", team: "Team Baobab" })).toContain("il reste 10 000 F CFA à régler pour l'inscription de Team Baobab");
  });
  it("jetons surlignés", () => {
    const parts = messageSegments("Il reste [montant restant] pour {team}.", labels);
    expect(parts.map((p) => p.token)).toEqual([null, "amount", null, "team", null]);
  });
});

describe("historique d'une équipe", () => {
  it("relance, acompte, validation (maquette)", () => {
    const history = teamPaymentHistory(
      fr,
      row(),
      info({ history: [{ id: "r1", at: "2026-11-22T10:00:00Z", kind: "manual", channel: "email", by: null, remaining: 10000, deliveries: [{ channel: "email", status: "ok", error: null }] }] }),
      "XOF",
    );
    expect(history.map((h) => h.text)).toEqual([
      "Relance par e-mail · envoyée",
      `Acompte ${formatMoney("fr", 10000, "XOF")} · Mobile money`,
      `Inscription validée · dû ${formatMoney("fr", 20000, "XOF")}`,
    ]);
  });
  it("relance automatique reçue par notification", () => {
    expect(
      reminderHistoryText(testI18n("en"), {
        id: "r",
        at: "",
        kind: "week_before",
        channel: "push_email",
        by: null,
        remaining: 1,
        deliveries: [
          { channel: "push", status: "ok", error: null },
          { channel: "email", status: "ok", error: null },
        ],
      }),
    ).toBe("Automatic reminder (7 days before) by notification and email · received");
  });
});

describe("e-mail de relance", () => {
  const data = {
    tournament: "Open de padel du Lac",
    team: "Les Lions du Lac",
    draw: "P250 Mixte",
    message: null,
    currency: "XOF" as const,
    due: 20000,
    paid: 0,
    remaining: 20000,
    instructions: "Wave ou Orange Money au 77 000 00 00 (nom : Club du Lac) · espèces à l'accueil du club.",
    deadline: "2026-11-14",
    tournamentUrl: "https://tournaone.com/t/open",
    unsubscribeUrl: "https://tournaone.com/relances/desinscription/abc",
    sponsors: [{ name: "Teranga Sport", logoUrl: null }],
  };
  it("français (maquette Relance-Email)", () => {
    const mail = paymentReminderEmail(fr, data);
    expect(mail.subject).toBe("Votre inscription est à régler · Open de padel du Lac");
    const amount = formatMoney("fr", 20000, "XOF");
    expect(mail.text).toContain(`Bonjour, il reste ${amount} à régler pour l'inscription de Les Lions du Lac (P250 Mixte) au tournoi « Open de padel du Lac ». Merci de régler avant le samedi 14 novembre.`);
    expect(mail.text).toContain(`Déjà réglé : ${formatMoney("fr", 0, "XOF")}`);
    expect(mail.text).toContain("Comment payer :\nWave ou Orange Money");
    expect(mail.text).toContain("Ne plus recevoir les relances : https://tournaone.com/relances/desinscription/abc");
    expect(mail.text).toContain("Avec le soutien de Teranga Sport.");
    expect(mail.html).toContain(`<strong>${amount}</strong>`);
    expect(mail.html).toContain('href="https://tournaone.com/relances/desinscription/abc"');
  });
  it("message de l'organisation : jetons remplis, HTML échappé", () => {
    const mail = paymentReminderEmail(fr, { ...data, message: "Salut <b>{team}</b>, reste {amount} !" });
    expect(mail.text).toContain(`Salut <b>Les Lions du Lac</b>, reste ${formatMoney("fr", 20000, "XOF")} !`);
    expect(mail.html).toContain("Salut &lt;b&gt;<strong>Les Lions du Lac</strong>&lt;/b&gt;");
  });
  for (const locale of LOCALES) {
    it(`${locale} : complet, sans clé manquante`, () => {
      const mail = paymentReminderEmail(testI18n(locale), data);
      expect(mail.subject).toContain("Open de padel du Lac");
      expect(mail.text).toContain(formatMoney(locale, 20000, "XOF"));
      expect(mail.html).not.toContain("{");
    });
  }
  it("e-mail de confirmation d'inscription : comment payer et date limite", () => {
    expect(paymentInfoLines(fr, { instructions: " Wave ", deadline: "2026-11-14" })).toEqual(["Comment payer : Wave", "Merci de régler avant le samedi 14 novembre."]);
    const mail = guestRegistrationEmail(fr, {
      team: "Team Baobab",
      players: ["Fatou", "Awa"],
      draw: "P250",
      tournament: "Open",
      waitlisted: false,
      fee: { amount: 10000, per: "player" },
      currency: "XOF",
      instructions: "Wave au 77",
      deadline: null,
      signUpUrl: "https://x/inscription",
      cancelUrl: "https://x/annuler",
    });
    expect(mail.text).toContain("Comment payer : Wave au 77");
  });
});
