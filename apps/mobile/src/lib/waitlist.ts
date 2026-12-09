import { DEFAULT_SITE_URL } from '@tournois/core';

import { supabase } from '@/lib/supabase';

/**
 * Après une action de l'organisation qui a pu libérer une place (équipe supprimée, refusée, effectif augmenté) :
 * le site envoie l'e-mail des joueurs sortis de la liste d'attente, s'il est configuré. Aucune attente ni
 * erreur pour l'utilisateur.
 */
export function notifyWaitlist(drawId: string) {
  supabase.auth
    .getSession()
    .then(({ data }) => {
      const token = data.session?.access_token;
      if (!token) return;
      const base = (process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
      return fetch(`${base}/api/attente/notifier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ drawId }),
      });
    })
    .catch(() => {});
}
