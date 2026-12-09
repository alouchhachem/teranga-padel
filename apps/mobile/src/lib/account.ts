import { DEFAULT_SITE_URL } from '@tournois/core';
import { DataError, deleteMyAccount, getDataErrorMessage } from '@tournois/supabase';

import { supabase } from '@/lib/supabase';

/*
 * Suppression du compte depuis l'app (Profil → Supprimer mon compte).
 *
 * D'abord par le site (`POST <site>/api/compte/supprimer`, jeton de la session) : même traitement que sur le site,
 * puis e-mail de confirmation (Resend du site). Si le site ne répond pas (hors ligne, panne, ancienne version du
 * site), l'app supprime directement le compte avec la même fonction partagée (`deleteMyAccount`), sans e-mail.
 * Jamais de clé « service » : seule la session de la personne est utilisée.
 */

/** Message « Compte supprimé » à montrer une fois sur l'accueil (après la déconnexion). */
let deletedNotice = false;
export function markAccountDeleted() {
  deletedNotice = true;
}
export function takeAccountDeletedNotice(): boolean {
  const value = deletedNotice;
  deletedNotice = false;
  return value;
}

/** Supprime le compte de la session ; lève une DataError (clé traduisible) si rien n'a été supprimé. */
export async function deleteAccount(accessToken: string, userId: string, transfers: Record<string, string>): Promise<void> {
  const base = (process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(`${base}/api/compte/supprimer`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ transfers }),
      signal: controller.signal,
    });
    if (response.ok) return;
    // Refus de la base (transfert invalide, accès par lien…) : rien n'a été supprimé, on l'affiche.
    if (response.status === 400) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (body?.error) throw new DataError('invalid', body.error);
    }
  } catch (error) {
    if (error instanceof DataError) throw error;
    // Site injoignable : suppression directe ci-dessous.
  } finally {
    clearTimeout(timer);
  }
  try {
    await deleteMyAccount(supabase, userId, transfers);
  } catch (error) {
    // Le site a peut-être supprimé le compte sans que la réponse arrive : plus de compte = suppression faite.
    if (getDataErrorMessage(error) === 'errors.sql.accountNotFound') return;
    throw error;
  }
}
