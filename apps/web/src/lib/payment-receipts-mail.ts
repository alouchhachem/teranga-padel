import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, paymentReceiptEmail, publicTournamentPath, siteUrl, type CoreI18n, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { finishNotificationEmails, takePaymentReceiptEmails, type Database } from "@tournois/supabase";
import { emailEnabled, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";

/*
 * E-mails des reçus de paiement. La base (pg_net) envoie à `POST /api/recus/emails` des jetons à usage unique ; le
 * site les échange contre l'adresse (compte qui a inscrit l'équipe, sinon e-mail de contact), la langue et le contenu
 * du reçu (`take_payment_receipt_emails`, clé publique, sans session : le jeton est l'autorisation), envoie par
 * Resend, puis rend compte (`finish_notification_emails`). Pas de Reply-To : le tournoi n'a pas d'adresse de contact
 * de l'organisation, et l'adresse personnelle de l'organisateur n'est jamais transmise. Tant que l'envoi n'est pas
 * configuré (RESEND_API_KEY / EMAIL_FROM), rien n'est lu : les reçus sont marqués « non envoyé » dans l'historique.
 */

async function i18nFor(locale: string): Promise<CoreI18n> {
  const lang: Locale = (LOCALES as readonly string[]).includes(locale) ? (locale as Locale) : "fr";
  const messages = (await import(`@tournois/i18n/messages/${lang}.json`)).default;
  const translator = createTranslator({ locale: lang, messages, timeZone: TOURNAMENT_TIME_ZONE });
  return { t: translator as unknown as Translate, locale: lang };
}

function anonClient() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Envoie les reçus des jetons reçus ; renvoie les comptes. Ne lève jamais d'erreur. */
export async function sendPaymentReceiptEmails(secrets: string[]): Promise<{ sent: number; disabled: number; failed: number }> {
  const counts = { sent: 0, disabled: 0, failed: 0 };
  const supabase = anonClient();
  try {
    if (!emailEnabled()) {
      console.info(`[e-mail] reçus : envoi d'e-mails non configuré, ${secrets.length} reçu(s) non envoyé(s).`);
      counts.disabled = await finishNotificationEmails(supabase, secrets.map((secret) => ({ secret, sent: false, reason: "disabled" as const })));
      return counts;
    }
    const items = await takePaymentReceiptEmails(supabase, secrets);
    const results: { secret: string; sent: boolean; reason?: "disabled" | "failed" }[] = [];
    for (const item of items) {
      const i18n = await i18nFor(item.locale);
      const lang = i18n.locale as Locale;
      const content = paymentReceiptEmail(i18n, {
        number: item.number,
        tournament: item.tournament,
        startsOn: item.startsOn,
        endsOn: item.endsOn,
        venue: item.venue,
        city: item.city,
        team: item.team,
        draw: item.draw,
        players: item.players,
        amount: item.amount,
        method: item.method,
        paidOn: item.paidOn,
        collectedBy: item.collectedBy,
        currency: item.currency,
        due: item.due,
        waived: item.waived,
        paidTotal: item.paidTotal,
        tournamentUrl: siteUrl(SITE_URL, localizedPath(lang, publicTournamentPath(item.slug))),
        sponsors: item.sponsors,
      });
      const result = await sendEmail(item.email, content);
      results.push(result.sent ? { secret: item.secret, sent: true } : { secret: item.secret, sent: false, reason: result.reason });
      if (result.sent) counts.sent += 1;
      else if (result.reason === "disabled") counts.disabled += 1;
      else counts.failed += 1;
    }
    await finishNotificationEmails(supabase, results);
  } catch (error) {
    console.error("[e-mail] reçus : envoi impossible :", error);
  }
  return counts;
}
