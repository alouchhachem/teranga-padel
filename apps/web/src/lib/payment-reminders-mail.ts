import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, paymentReminderEmail, publicTournamentPath, reminderOptoutPath, siteUrl, type CoreI18n, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { finishNotificationEmails, takePaymentReminderEmails, type Database } from "@tournois/supabase";
import { emailEnabled, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";

/*
 * E-mails des relances de paiement. La base (pg_net) envoie à `POST /api/relances/emails` des jetons à usage unique ;
 * le site les échange contre l'adresse (compte, sinon e-mail de contact de l'équipe), la langue et le contenu de la
 * relance (`take_payment_reminder_emails`, clé publique, sans session : le jeton est l'autorisation), envoie par
 * Resend, puis rend compte (`finish_notification_emails`). Chaque e-mail porte un lien « Ne plus recevoir les
 * relances » tout neuf (seule son empreinte est gardée en base). Tant que l'envoi n'est pas configuré
 * (RESEND_API_KEY / EMAIL_FROM), rien n'est lu : les envois sont marqués « non envoyé : e-mails pas encore
 * configurés » et l'organisation le voit dans l'historique de l'équipe.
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

/** Envoie les e-mails des jetons reçus ; renvoie les comptes. Ne lève jamais d'erreur. */
export async function sendPaymentReminderEmails(secrets: string[]): Promise<{ sent: number; disabled: number; failed: number }> {
  const counts = { sent: 0, disabled: 0, failed: 0 };
  const supabase = anonClient();
  try {
    if (!emailEnabled()) {
      console.info(`[e-mail] relances : envoi d'e-mails non configuré, ${secrets.length} relance(s) non envoyée(s).`);
      counts.disabled = await finishNotificationEmails(supabase, secrets.map((secret) => ({ secret, sent: false, reason: "disabled" as const })));
      return counts;
    }
    const items = await takePaymentReminderEmails(supabase, secrets);
    const results: { secret: string; sent: boolean; reason?: "disabled" | "failed" }[] = [];
    for (const item of items) {
      const i18n = await i18nFor(item.locale);
      const lang = i18n.locale as Locale;
      const content = paymentReminderEmail(i18n, {
        tournament: item.tournament,
        team: item.team,
        draw: item.draw,
        message: item.message,
        currency: item.currency,
        due: item.due,
        paid: item.paid,
        remaining: item.remaining,
        instructions: item.instructions,
        deadline: item.deadline,
        tournamentUrl: siteUrl(SITE_URL, localizedPath(lang, publicTournamentPath(item.slug))),
        unsubscribeUrl: siteUrl(SITE_URL, localizedPath(lang, reminderOptoutPath(item.unsubscribeToken))),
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
    console.error("[e-mail] relances : envoi impossible :", error);
  }
  return counts;
}
