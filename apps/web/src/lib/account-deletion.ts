import "server-only";
import { createTranslator } from "next-intl";
import { TOURNAMENT_TIME_ZONE, accountDeletedEmail, siteUrl, type Translate } from "@tournois/core";
import { LOCALES, localizedPath, type Locale } from "@tournois/i18n";
import { deleteMyAccount, type AccountDeletionResult, type TypedSupabaseClient } from "@tournois/supabase";
import { sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/i18n-server";

/*
 * Suppression du compte côté site : formulaire de Mon espace (action serveur, session des cookies) et app
 * (route /api/compte/supprimer, jeton de la session). Le client Supabase est TOUJOURS celui de la personne
 * (jamais la clé « service ») : la base ne supprime que le compte de ce jeton.
 * Après la suppression, e-mail de confirmation dans la langue du compte, si l'envoi est configuré (Resend) ;
 * sinon rien n'est envoyé (journal du serveur).
 */

export type DeletionOutcome = AccountDeletionResult & { emailed: boolean };

/** `token` : jeton de l'app (client sans session) ; absent pour le site (session des cookies). */
export async function deleteAccountAndNotify(
  supabase: TypedSupabaseClient,
  transfers: Record<string, string>,
  token?: string,
): Promise<DeletionOutcome> {
  const { data } = await supabase.auth.getUser(token);
  const user = data.user;
  if (!user) throw new Error("session");
  // Adresse, nom et langue lus AVANT la suppression (ensuite, plus rien ne les relie au compte).
  const { data: profile } = await supabase.from("profiles").select("display_name, locale").eq("id", user.id).maybeSingle();
  const email = user.email ?? "";
  const name = (profile?.display_name || String(user.user_metadata?.display_name ?? "") || email.split("@")[0]).split(/\s+/)[0];
  const lang: Locale = (LOCALES as readonly string[]).includes(profile?.locale ?? "") ? (profile!.locale as Locale) : "fr";

  const result = await deleteMyAccount(supabase, user.id, transfers);

  let emailed = false;
  if (email && !user.is_anonymous) {
    try {
      const messages = (await import(`@tournois/i18n/messages/${lang}.json`)).default;
      const t = createTranslator({ locale: lang, messages, timeZone: TOURNAMENT_TIME_ZONE }) as unknown as Translate;
      const content = accountDeletedEmail({ t, locale: lang }, { name, email, url: siteUrl(SITE_URL, localizedPath(lang, "/")) });
      emailed = (await sendEmail(email, content)).sent;
    } catch (error) {
      console.error("[e-mail] confirmation de suppression du compte impossible :", error);
    }
  }
  return { ...result, emailed };
}
