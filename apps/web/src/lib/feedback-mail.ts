import "server-only";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, feedbackAdminEmail, feedbackReplyEmail, siteUrl, type CoreI18n, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { takeFeedbackNotification, type AdminFeedbackItem } from "@tournois/supabase";
import { emailEnabled, sendEmail, type EmailResult } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";
import { createServiceClient } from "@/lib/supabase/service";

/*
 * E-mails des « Suggestions et problèmes » : notification à l'administrateur à chaque nouvelle demande, et
 * réponse à l'auteur s'il l'a demandé. Dans la langue du destinataire (6 langues, @tournois/i18n).
 * Désactivés proprement tant que l'envoi n'est pas configuré (voir lib/email.ts).
 */

async function i18nFor(locale: string): Promise<CoreI18n> {
  const lang: Locale = (LOCALES as readonly string[]).includes(locale) ? (locale as Locale) : "fr";
  const messages = (await import(`@tournois/i18n/messages/${lang}.json`)).default;
  const translator = createTranslator({ locale: lang, messages, timeZone: TOURNAMENT_TIME_ZONE });
  return { t: translator as unknown as Translate, locale: lang };
}

/** Notifie les administrateurs d'une nouvelle demande (une seule fois). Ne lève jamais d'erreur. */
export async function notifyNewFeedback(id: string): Promise<EmailResult> {
  try {
    if (!emailEnabled()) {
      console.info(`[e-mail] nouvelle demande ${id} : notification non envoyée (envoi d'e-mails non configuré).`);
      return { sent: false, reason: "disabled" };
    }
    const service = createServiceClient();
    if (!service) {
      console.info(`[e-mail] nouvelle demande ${id} : notification non envoyée (SUPABASE_SERVICE_ROLE_KEY absente).`);
      return { sent: false, reason: "disabled" };
    }
    const item = await takeFeedbackNotification(service, id);
    if (!item) return { sent: false, reason: "failed" };
    let result: EmailResult = { sent: false, reason: "failed" };
    for (const admin of item.admins) {
      const i18n = await i18nFor(admin.locale);
      const content = feedbackAdminEmail(i18n, {
        kind: item.kind,
        message: item.message,
        author: item.authorName,
        authorEmail: item.authorEmail,
        replyByEmail: item.replyByEmail,
        context: item.context,
        inboxUrl: siteUrl(SITE_URL, localizedPath(i18n.locale as Locale, "/mon-espace/admin/retours")),
      });
      result = await sendEmail(admin.email, content);
    }
    return result;
  } catch (error) {
    console.error("[e-mail] notification impossible :", error);
    return { sent: false, reason: "failed" };
  }
}

/** Envoie la réponse de l'administrateur à l'auteur (s'il a demandé une réponse par e-mail). */
export async function sendFeedbackReply(item: AdminFeedbackItem): Promise<EmailResult> {
  if (!item.reply || !item.replyByEmail || !item.authorEmail) return { sent: false, reason: "failed" };
  try {
    const i18n = await i18nFor(item.authorLocale);
    const content = feedbackReplyEmail(i18n, {
      name: item.authorName.split(/\s+/)[0] || item.authorName,
      message: item.message,
      reply: item.reply,
      status: item.status,
      requestsUrl: siteUrl(SITE_URL, localizedPath(i18n.locale as Locale, "/mon-espace/retours")),
    });
    return await sendEmail(item.authorEmail, content);
  } catch (error) {
    console.error("[e-mail] réponse impossible :", error);
    return { sent: false, reason: "failed" };
  }
}
