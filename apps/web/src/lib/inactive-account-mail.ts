import "server-only";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, inactiveAccountEmail, siteUrl, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { finishInactiveAccountNotice, takeInactiveAccountNotices } from "@tournois/supabase";
import { emailEnabled, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";
import { createServiceClient } from "@/lib/supabase/service";

/*
 * E-mail « votre compte sera supprimé le … » aux comptes inactifs depuis 3 ans (moins 30 jours). La file
 * (`private.inactive_account_notices`) est remplie chaque nuit par la base (`retention_nightly`) ; elle est lue ici
 * par la tâche planifiée du site (`/api/comptes/inactifs`) avec le client « service », comme les rappels de la
 * galerie. Chaque résultat est rendu à la base (`finish_inactive_account_notice`) : envoyé, ou raison de l'échec.
 * La base ne supprime un compte qu'après un avertissement envoyé (ou tenté 3 fois, un jour d'écart) et au moins
 * 30 jours plus tard. DÉSACTIVÉ tant que l'envoi n'est pas configuré (RESEND_API_KEY, EMAIL_FROM,
 * SUPABASE_SERVICE_ROLE_KEY) : la file n'est alors pas lue et aucun compte n'est supprimé.
 */

/** Envoie les avertissements en attente. Ne lève jamais d'erreur ; renvoie le nombre d'e-mails envoyés (ou null : désactivé). */
export async function sendInactiveAccountNotices(): Promise<number | null> {
  if (!emailEnabled()) {
    console.info("[e-mail] comptes inactifs : envoi d'e-mails non configuré, avertissements non envoyés.");
    return null;
  }
  const service = createServiceClient();
  if (!service) {
    console.info("[e-mail] comptes inactifs : SUPABASE_SERVICE_ROLE_KEY absente, avertissements non envoyés.");
    return null;
  }
  try {
    const items = await takeInactiveAccountNotices(service);
    let sent = 0;
    for (const item of items) {
      const lang: Locale = (LOCALES as readonly string[]).includes(item.locale) ? (item.locale as Locale) : "fr";
      let ok = false;
      let reason = "failed";
      try {
        const messages = (await import(`@tournois/i18n/messages/${lang}.json`)).default;
        const t = createTranslator({ locale: lang, messages, timeZone: TOURNAMENT_TIME_ZONE }) as unknown as Translate;
        const content = inactiveAccountEmail(
          { t, locale: lang },
          {
            name: item.displayName.split(/\s+/)[0] || item.displayName,
            email: item.email,
            deleteOn: item.deleteOn,
            lastActivity: item.lastActivity,
            tournaments: item.tournaments,
            url: siteUrl(SITE_URL, localizedPath(lang, "/connexion")),
          },
        );
        const result = await sendEmail(item.email, content);
        ok = result.sent;
        if (!result.sent) reason = result.reason;
      } catch (error) {
        console.error("[e-mail] comptes inactifs : avertissement impossible :", error);
      }
      if (ok) sent += 1;
      await finishInactiveAccountNotice(service, item.userId, ok, ok ? undefined : reason).catch((error) =>
        console.error("[e-mail] comptes inactifs : résultat non enregistré :", error),
      );
    }
    return sent;
  } catch (error) {
    console.error("[e-mail] comptes inactifs : avertissements impossibles :", error);
    return 0;
  }
}
