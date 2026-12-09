/**
 * Suppression du compte : mot de confirmation, transferts choisis par tournoi, e-mail de confirmation.
 * Les données (résumé, suppression) sont dans `@tournois/supabase` (queries/account.ts) ; la base fait le reste
 * (`delete_my_account`, voir supabase/migrations/20261203000000_suppression_compte.sql).
 */
import { emailLayout, type EmailContent } from "./feedback";
import type { CoreI18n } from "./i18n";
import { formatLegalDate } from "./legal";

/** Texte tapé = mot de confirmation de la langue (« SUPPRIMER », « DELETE »…), sans tenir compte de la casse. */
export function deletionConfirmed(input: string, word: string, locale: string): boolean {
  const clean = (s: string) => s.normalize("NFC").trim().toLocaleUpperCase(locale);
  return clean(word).length > 0 && clean(input) === clean(word);
}

/** Tournoi possédé et co-organisateurs (avec compte) à qui le transférer. */
export type DeletionTournamentChoice = { id: string; candidates: { userId: string }[] };

/**
 * Transferts à envoyer à `delete_my_account` : `{ "<tournoi>": "<co-organisateur>" }`, seulement pour les choix
 * valides (un candidat du tournoi) ; un tournoi sans choix est supprimé.
 */
export function deletionTransfers(
  tournaments: DeletionTournamentChoice[],
  choices: Record<string, string | null | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of tournaments) {
    const target = choices[t.id];
    if (target && t.candidates.some((c) => c.userId === target)) out[t.id] = target;
  }
  return out;
}

/** E-mail « votre compte a été supprimé » (dans la langue du compte). */
export function accountDeletedEmail(i18n: CoreI18n, data: { name: string; email: string; url: string }): EmailContent {
  const t = i18n.t;
  const subject = t("emails.accountDeleted.subject");
  const hello = t("emails.accountDeleted.hello", { name: data.name });
  const text = t("emails.accountDeleted.text", { email: data.email });
  const files = t("emails.accountDeleted.files");
  const notYou = t("emails.accountDeleted.notYou");
  const open = t("emails.accountDeleted.open");
  const signature = t("emails.accountDeleted.signature");
  return {
    subject,
    text: [hello, "", text, "", files, "", notYou, "", `${open} : ${data.url}`, "", signature].join("\n"),
    html: emailLayout([{ text: hello }, { text }, { text: files }, { text: notYou }, { text: signature }], { href: data.url, label: open }),
  };
}

/**
 * E-mail « votre compte sera supprimé le … » (comptes inactifs depuis 3 ans, envoyé 30 jours avant ; voir
 * supabase/migrations/20261208000000_nettoyage_donnees.sql). Dates au format AAAA-MM-JJ ; `tournaments` : nombre
 * de tournois dont le compte est propriétaire (phrase sur le transfert seulement s'il y en a).
 */
export function inactiveAccountEmail(
  i18n: CoreI18n,
  data: { name: string; email: string; deleteOn: string; lastActivity: string; tournaments: number; url: string },
): EmailContent {
  const t = i18n.t;
  const date = formatLegalDate(i18n, data.deleteOn);
  const subject = t("emails.inactiveAccount.subject", { date });
  const hello = data.name ? t("emails.inactiveAccount.hello", { name: data.name }) : t("emails.inactiveAccount.helloAnonymous");
  const intro = t("emails.inactiveAccount.intro", { email: data.email, since: formatLegalDate(i18n, data.lastActivity), date });
  const keep = t("emails.inactiveAccount.keep");
  const tournaments = data.tournaments > 0 ? t("emails.inactiveAccount.tournaments", { count: data.tournaments }) : null;
  const open = t("emails.inactiveAccount.open");
  const signature = t("emails.inactiveAccount.signature");
  const paragraphs = [hello, intro, keep, ...(tournaments ? [tournaments] : []), signature];
  return {
    subject,
    text: [hello, "", intro, "", keep, "", ...(tournaments ? [tournaments, ""] : []), `${open} : ${data.url}`, "", signature].join("\n"),
    html: emailLayout(
      paragraphs.map((text) => ({ text })),
      { href: data.url, label: open },
    ),
  };
}
