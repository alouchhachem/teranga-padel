"use server";

import { isLocale } from "@tournois/i18n";
import { createClient } from "@/lib/supabase/server";

/**
 * Enregistre la langue choisie sur le profil de l'utilisateur connecté (sans effet pour un visiteur).
 * La base la recopie dans les métadonnées du compte : les e-mails partent dans cette langue.
 */
export async function saveLocaleAction(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  const supabase = await createClient();
  try {
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub;
    if (!userId) return;
    await supabase.from("profiles").update({ locale }).eq("id", userId);
  } catch {
    // Hors ligne ou session expirée : le choix reste mémorisé sur ce navigateur (cookie).
  }
}
