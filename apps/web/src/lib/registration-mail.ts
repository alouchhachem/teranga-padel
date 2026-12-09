import "server-only";
import { cancelRegistrationPath, guestRegistrationEmail, publicTournamentPath, registrationDecisionEmail, siteUrl, signUpPath } from "@tournois/core";
import { localizedPath, type Locale } from "@tournois/i18n";
import { takeGuestRegistrationEmail, takeRegistrationNotifications, type TypedSupabaseClient } from "@tournois/supabase";
import { emailEnabled, sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";
import { i18nFor } from "@/lib/waitlist-mail";

/*
 * E-mails des inscriptions par lien, envoyés par le Resend du site (lib/email.ts) :
 *  - confirmation d'une demande sans compte : le navigateur remet le jeton à usage unique reçu de
 *    `register_team_guest` ; le site l'échange contre l'adresse (aucune adresse ne transite par le navigateur
 *    au-delà de celle que la personne vient de saisir) et un lien d'annulation tout neuf ;
 *  - validation / refus par l'organisateur (comptes et équipes sans compte) : envoyés avec la session de
 *    l'organisation, comme les e-mails de la liste d'attente (`take_registration_notifications`).
 * DÉSACTIVÉ tant que l'envoi n'est pas configuré : rien n'est lu (le jeton expire au bout d'une heure ; les
 * décisions restent en attente en base, abandonnées après 7 jours).
 */

/** Envoie l'e-mail de confirmation d'une demande sans compte. Ne lève jamais d'erreur. */
export async function sendGuestConfirmation(supabase: TypedSupabaseClient, token: string): Promise<boolean> {
  if (!emailEnabled()) {
    console.info("[e-mail] inscription sans compte : envoi d'e-mails non configuré, confirmation non envoyée.");
    return false;
  }
  try {
    const mail = await takeGuestRegistrationEmail(supabase, token);
    if (!mail) return false;
    const i18n = await i18nFor(mail.locale);
    const lang = i18n.locale as Locale;
    const content = guestRegistrationEmail(i18n, {
      team: mail.team,
      players: mail.players,
      draw: mail.draw,
      tournament: mail.tournament,
      waitlisted: mail.teamStatus === "waitlisted",
      fee: mail.fee,
      currency: mail.currency,
      instructions: mail.paymentInstructions,
      deadline: mail.paymentDeadline,
      signUpUrl: siteUrl(SITE_URL, localizedPath(lang, signUpPath(mail.email, publicTournamentPath(mail.publicSlug)))),
      cancelUrl: siteUrl(SITE_URL, localizedPath(lang, cancelRegistrationPath(mail.cancelToken))),
    });
    return (await sendEmail(mail.email, content)).sent;
  } catch (error) {
    console.error("[e-mail] inscription sans compte : envoi impossible :", error);
    return false;
  }
}

/** Envoie les e-mails de validation / refus d'un tableau (une seule fois chacun). Ne lève jamais d'erreur. */
export async function notifyRegistrationDecisions(supabase: TypedSupabaseClient, drawId: string | null | undefined): Promise<number> {
  if (!drawId) return 0;
  if (!emailEnabled()) {
    console.info(`[e-mail] décisions du tableau ${drawId} : envoi d'e-mails non configuré, rien n'est envoyé.`);
    return 0;
  }
  try {
    const items = await takeRegistrationNotifications(supabase, drawId);
    let sent = 0;
    for (const item of items) {
      if (!item.email) continue;
      const i18n = await i18nFor(item.locale);
      const lang = i18n.locale as Locale;
      const tournamentUrl = siteUrl(SITE_URL, localizedPath(lang, publicTournamentPath(item.publicSlug)));
      const content = registrationDecisionEmail(i18n, {
        name: item.displayName || item.players[0] || "",
        team: item.team,
        playerCount: item.players.length,
        draw: item.draw,
        tournament: item.tournament,
        accepted: item.accepted,
        guest: item.guest,
        fee: item.fee,
        currency: item.currency,
        instructions: item.paymentInstructions,
        deadline: item.paymentDeadline,
        url: item.guest ? tournamentUrl : siteUrl(SITE_URL, localizedPath(lang, "/mon-espace/inscriptions")),
        signUpUrl: item.guest ? siteUrl(SITE_URL, localizedPath(lang, signUpPath(item.email, publicTournamentPath(item.publicSlug)))) : null,
      });
      if ((await sendEmail(item.email, content)).sent) sent += 1;
    }
    return sent;
  } catch (error) {
    console.error("[e-mail] décisions d'inscription : envoi impossible :", error);
    return 0;
  }
}
