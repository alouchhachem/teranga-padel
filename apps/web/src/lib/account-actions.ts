"use server";

import { getLocale, getTranslations } from "next-intl/server";
import { deletionConfirmed } from "@tournois/core";
import { getDataErrorMessage } from "@tournois/supabase";
import { isLocale, type Locale } from "@tournois/i18n";
import { redirect } from "@/i18n/navigation";
import { deleteAccountAndNotify } from "@/lib/account-deletion";
import { DEMO_SESSION_ENABLED } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Erreur à afficher (clé traduisible ou texte déjà traduit). */
export type DeleteAccountState = { error?: string; confirmError?: boolean } | null;

/**
 * Supprime le compte connecté (Mon espace → Compte → Supprimer mon compte) : mot de confirmation revérifié ici,
 * transferts choisis par tournoi (`transfers`, JSON), puis déconnexion et retour à l'accueil avec un message.
 */
export async function deleteAccount(_prev: DeleteAccountState, formData: FormData): Promise<DeleteAccountState> {
  const value = formData.get("locale");
  const locale: Locale = isLocale(value) ? value : ((await getLocale()) as Locale);
  const t = await getTranslations({ locale, namespace: "account.delete" });
  const typed = String(formData.get("confirm") ?? "");
  if (!deletionConfirmed(typed, t("confirmWord"), locale)) return { confirmError: true };
  if (DEMO_SESSION_ENABLED) return { error: "errors.data.forbidden" };

  let transfers: Record<string, string> = {};
  try {
    const parsed = JSON.parse(String(formData.get("transfers") ?? "{}")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      transfers = Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === "string"));
    }
  } catch {
    return { error: "errors.data.invalid" };
  }

  const supabase = await createClient();
  try {
    await deleteAccountAndNotify(supabase, transfers);
  } catch (error) {
    return { error: getDataErrorMessage(error) };
  }
  // Le compte n'existe plus : la session de cet appareil est fermée (cookies retirés, sans appel au serveur).
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  return redirect({ href: "/?compte=supprime", locale });
}
