import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, callEmail, siteUrl, type CoreI18n, type DeliveryReason, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { finishNotificationEmails, takeNotificationEmails, type Database } from "@tournois/supabase";
import { emailEnabled, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";

/*
 * E-mails de secours des appels et des annonces. La base (pg_net) envoie à `POST /api/appels/emails` des jetons à
 * usage unique ; le site les échange contre l'adresse et le texte (`take_notification_emails`, clé publique, sans
 * session : le jeton est l'autorisation), envoie par Resend, puis rend compte (`finish_notification_emails`).
 * Tant que l'envoi n'est pas configuré (RESEND_API_KEY / EMAIL_FROM, voir lib/email.ts), rien n'est lu : les envois
 * sont marqués « non envoyé : e-mails pas encore configurés » et l'équipe d'organisation le voit dans le détail.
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
export async function sendNotificationEmails(secrets: string[]): Promise<{ sent: number; disabled: number; failed: number }> {
  const counts = { sent: 0, disabled: 0, failed: 0 };
  const supabase = anonClient();
  try {
    if (!emailEnabled()) {
      console.info(`[e-mail] appels : envoi d'e-mails non configuré, ${secrets.length} e-mail(s) de secours non envoyé(s).`);
      counts.disabled = await finishNotificationEmails(supabase, secrets.map((secret) => ({ secret, sent: false, reason: "disabled" as const })));
      return counts;
    }
    const items = await takeNotificationEmails(supabase, secrets);
    const results: { secret: string; sent: boolean; reason?: "disabled" | "failed" }[] = [];
    for (const item of items) {
      const i18n = await i18nFor(item.locale);
      const path = item.matchId
        ? `${localizedPath(i18n.locale as Locale, `/t/${item.slug}/direct`)}?match=${item.matchId}`
        : localizedPath(i18n.locale as Locale, `/t/${item.slug}`);
      const content = callEmail(i18n, {
        title: item.title,
        body: item.body,
        tournament: item.tournament,
        url: siteUrl(SITE_URL, path),
        kind: item.kind,
        reason: item.reason as DeliveryReason | null,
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
    console.error("[e-mail] appels : envoi impossible :", error);
  }
  return counts;
}
