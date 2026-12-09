"use server";

import { isCancelToken } from "@tournois/core";
import { cancelGuestRegistration, toDataError, type GuestCancelResult } from "@tournois/supabase";
import { sendGuestConfirmation } from "@/lib/registration-mail";
import { createClient } from "@/lib/supabase/server";

/*
 * Inscription sans compte (aucune session requise). La demande elle-même part du navigateur vers la base
 * (`register_team_guest`) pour que les limites par adresse IP s'appliquent à la vraie adresse de la personne ;
 * le site n'intervient que pour l'e-mail de confirmation et la page d'annulation.
 */

/** Envoie l'e-mail de confirmation contre le jeton à usage unique reçu de la base. */
export async function sendGuestConfirmationAction(token: string): Promise<{ sent: boolean }> {
  if (typeof token !== "string" || !/^[0-9a-f-]{36}$/i.test(token)) return { sent: false };
  const supabase = await createClient();
  return { sent: await sendGuestConfirmation(supabase, token) };
}

/** Annule la demande d'un lien d'annulation (usage unique). */
export async function cancelGuestRegistrationAction(token: string): Promise<{ ok: true; data: GuestCancelResult } | { ok: false; error: string }> {
  if (!isCancelToken(token)) return { ok: true, data: { status: "unknown", drawId: null } };
  try {
    const supabase = await createClient();
    const data = await cancelGuestRegistration(supabase, token);
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toDataError(error).message };
  }
}
