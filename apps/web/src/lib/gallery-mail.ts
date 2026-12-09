import "server-only";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, galleryReminderEmail, siteUrl, type CoreI18n, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { takeGalleryReminders } from "@tournois/supabase";
import { emailEnabled, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";
import { createServiceClient } from "@/lib/supabase/service";

/*
 * E-mail « vos photos seront supprimées dans 2 jours » aux contributeurs d'une galerie. La file
 * (`gallery_reminders`) est remplie chaque nuit par la base (`gallery_purge`) ; elle est lue ici par la tâche
 * planifiée du site (`/api/galerie/rappels`) avec le client « service ».
 * DÉSACTIVÉ tant que l'envoi n'est pas configuré (RESEND_API_KEY, EMAIL_FROM, SUPABASE_SERVICE_ROLE_KEY) : la
 * file n'est alors pas lue, rien n'est marqué envoyé. Le bandeau « Suppression dans 2 jours » de l'onglet
 * Photos prévient de toute façon les visiteurs.
 */

async function i18nFor(locale: string): Promise<CoreI18n> {
  const lang: Locale = (LOCALES as readonly string[]).includes(locale) ? (locale as Locale) : "fr";
  const messages = (await import(`@tournois/i18n/messages/${lang}.json`)).default;
  const translator = createTranslator({ locale: lang, messages, timeZone: TOURNAMENT_TIME_ZONE });
  return { t: translator as unknown as Translate, locale: lang };
}

/** Envoie les rappels en attente. Ne lève jamais d'erreur ; renvoie le nombre d'e-mails envoyés (ou null : désactivé). */
export async function sendGalleryReminders(): Promise<number | null> {
  if (!emailEnabled()) {
    console.info("[e-mail] galerie photos : envoi d'e-mails non configuré, rappels non envoyés.");
    return null;
  }
  const service = createServiceClient();
  if (!service) {
    console.info("[e-mail] galerie photos : SUPABASE_SERVICE_ROLE_KEY absente, rappels non envoyés.");
    return null;
  }
  try {
    const items = await takeGalleryReminders(service);
    let sent = 0;
    for (const item of items) {
      if (!item.email) continue;
      const i18n = await i18nFor(item.locale);
      const path = `${localizedPath(i18n.locale as Locale, `/t/${item.publicSlug}`)}?onglet=photos`;
      const content = galleryReminderEmail(i18n, {
        name: item.displayName.split(/\s+/)[0] || item.displayName,
        tournament: item.tournament,
        until: item.until,
        photos: item.photos,
        url: siteUrl(SITE_URL, path),
        sponsors: item.sponsors,
      });
      if ((await sendEmail(item.email, content)).sent) sent += 1;
    }
    return sent;
  } catch (error) {
    console.error("[e-mail] galerie photos : rappels impossibles :", error);
    return 0;
  }
}
