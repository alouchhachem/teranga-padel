import "server-only";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, siteUrl, waitlistPromotedEmail, type CoreI18n, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { takeWaitlistNotifications, type TypedSupabaseClient } from "@tournois/supabase";
import { emailEnabled, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";

/*
 * E-mail des joueurs sortis de la liste d'attente (promotion automatique, en base). Envoyé par la session de
 * l'organisateur (ou d'un co-organisateur) après une action qui libère une place : `take_waitlist_notifications`
 * ne renvoie l'adresse des joueurs qu'à l'équipe d'organisation du tableau. Jamais la clé « service ».
 * DÉSACTIVÉ tant que l'envoi n'est pas configuré (RESEND_API_KEY, EMAIL_FROM : voir lib/email.ts) : les e-mails
 * restent alors en attente en base, rien n'est lu ni envoyé.
 */

/** Traducteur des e-mails dans la langue du destinataire (français si inconnue). */
export async function i18nFor(locale: string): Promise<CoreI18n> {
  const lang: Locale = (LOCALES as readonly string[]).includes(locale) ? (locale as Locale) : "fr";
  const messages = (await import(`@tournois/i18n/messages/${lang}.json`)).default;
  const translator = createTranslator({ locale: lang, messages, timeZone: TOURNAMENT_TIME_ZONE });
  return { t: translator as unknown as Translate, locale: lang };
}

/** Envoie les e-mails des joueurs promus d'un tableau (une seule fois chacun). Ne lève jamais d'erreur. */
export async function notifyWaitlistPromotions(supabase: TypedSupabaseClient, drawId: string | null | undefined): Promise<number> {
  if (!drawId) return 0;
  if (!emailEnabled()) {
    console.info(`[e-mail] liste d'attente du tableau ${drawId} : envoi d'e-mails non configuré, rien n'est envoyé.`);
    return 0;
  }
  try {
    const items = await takeWaitlistNotifications(supabase, drawId);
    let sent = 0;
    for (const item of items) {
      if (!item.email) continue;
      const i18n = await i18nFor(item.locale);
      const path = localizedPath(i18n.locale as Locale, `/t/${item.publicSlug}/inscription/${item.drawId}`);
      const content = waitlistPromotedEmail(i18n, {
        name: item.displayName.split(/\s+/)[0] || item.displayName,
        team: item.team,
        draw: item.draw,
        tournament: item.tournament,
        confirmed: item.confirmed,
        url: siteUrl(SITE_URL, path),
      });
      const result = await sendEmail(item.email, content);
      if (result.sent) sent += 1;
    }
    return sent;
  } catch (error) {
    console.error("[e-mail] liste d'attente : envoi impossible :", error);
    return 0;
  }
}
