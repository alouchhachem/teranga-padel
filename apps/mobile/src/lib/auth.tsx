import type { Session } from '@supabase/supabase-js';
import { getMyProfile, type Tables } from '@tournois/supabase';
import * as Linking from 'expo-linking';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useLocaleSettings } from '@/lib/i18n';
import { disablePush, forgetPushToken } from '@/lib/push-token';
import { forgetStoredSession, supabase } from '@/lib/supabase';

export type Profile = Tables<'profiles'>;

type AuthContextValue = {
  session: Session | null;
  /** Profil public (nom affiché…) ; `null` tant qu'il n'est pas chargé ou introuvable */
  profile: Profile | null;
  /** `false` tant que la session enregistrée n'a pas été lue */
  ready: boolean;
  /** Session factice de développement (EXPO_PUBLIC_DEMO_SESSION=1) */
  demo: boolean;
  /** Session ouverte sans compte par un lien d'équipe (arbitre, co-organisateur) : back-office de ses tournois seulement */
  anonymous: boolean;
  /** `accountDeleted` : le compte n'existe plus, la session est seulement oubliée sur l'appareil (aucun appel). */
  signOut: (options?: { accountDeleted?: boolean }) => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Adresse vers laquelle pointent les liens des e-mails (confirmation, nouveau mot de passe) :
 * tournois://auth/confirm dans l'app installée, exp://…/--/auth/confirm dans Expo Go,
 * http(s)://…/auth/confirm sur le web ; …/auth/confirm/recuperation pour « mot de passe oublié ».
 * Jamais de paramètre : Supabase (ou nos modèles d'e-mail) ajoute « ?code=… » / « ?token_hash=… ».
 */
export function authRedirectUrl(recovery = false) {
  return Linking.createURL(recovery ? 'auth/confirm/recuperation' : 'auth/confirm');
}

/**
 * Mode démo, réservé au développement : une session factice permet d'afficher l'espace connecté
 * sans backend Supabase. Jamais actif dans un build de production (__DEV__ est faux).
 */
const DEMO_ENABLED = __DEV__ && process.env.EXPO_PUBLIC_DEMO_SESSION === '1';
const DEMO_USER_ID = '00000000-0000-4000-8000-000000000000';
const DEMO_SESSION = {
  access_token: 'demo',
  refresh_token: 'demo',
  token_type: 'bearer',
  expires_in: 3600,
  user: {
    id: DEMO_USER_ID,
    email: 'alex@exemple.fr',
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: { display_name: 'Alex Martin' },
    created_at: '2026-11-14T00:00:00Z',
  },
} as Session;
const DEMO_PROFILE: Profile = {
  id: DEMO_USER_ID,
  display_name: 'Alex Martin',
  avatar_url: null,
  locale: 'fr',
  notify_push: true,
  notify_email: true,
  created_at: '2026-11-14T00:00:00Z',
  updated_at: '2026-11-14T00:00:00Z',
};

/** Session Supabase et profil de l'utilisateur connecté, pour toute l'app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(DEMO_ENABLED ? DEMO_SESSION : null);
  // Profil associé à un utilisateur : s'il ne correspond plus à la session, il est ignoré.
  const [loadedProfile, setLoadedProfile] = useState<{ userId: string; profile: Profile | null } | null>(
    DEMO_ENABLED ? { userId: DEMO_USER_ID, profile: DEMO_PROFILE } : null,
  );
  const [ready, setReady] = useState(DEMO_ENABLED);
  const [demo, setDemo] = useState(DEMO_ENABLED);

  useEffect(() => {
    if (DEMO_ENABLED) return;
    let cancelled = false;
    // getSession lit le stockage local (pas de réseau) ; un échec ne doit pas bloquer l'app.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!cancelled) setSession(data.session);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id ?? null;
  const profile = loadedProfile && loadedProfile.userId === userId ? loadedProfile.profile : null;

  const refreshProfile = useCallback(async () => {
    if (DEMO_ENABLED || !userId) return;
    try {
      const next = await getMyProfile(supabase);
      setLoadedProfile({ userId, profile: next });
    } catch {
      // Réseau indisponible : on garde le profil connu ; l'écran se rabat sur l'e-mail.
    }
  }, [userId]);

  useEffect(() => {
    if (DEMO_ENABLED || !userId) return;
    let cancelled = false;
    getMyProfile(supabase)
      .then((next) => {
        if (!cancelled) setLoadedProfile({ userId, profile: next });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const signOut = useCallback(async (options?: { accountDeleted?: boolean }) => {
    if (demo) {
      setDemo(false);
      setSession(null);
      return;
    }
    if (options?.accountDeleted) {
      // Compte supprimé : jetons déjà effacés en base, session révoquée. On l'oublie sur l'appareil, sans appel au
      // serveur (sans session enregistrée, signOut ne fait que prévenir l'app : SIGNED_OUT).
      await forgetPushToken();
      await forgetStoredSession();
    } else {
      // Ce téléphone ne reçoit plus les notifications du compte (avant de perdre la session).
      await disablePush();
    }
    // scope « local » : déconnecte cet appareil même si le serveur est injoignable.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    setSession(null);
  }, [demo]);

  const anonymous = session?.user.is_anonymous === true;
  const value = useMemo<AuthContextValue>(
    () => ({ session, profile, ready, demo, anonymous, signOut, refreshProfile }),
    [session, profile, ready, demo, anonymous, signOut, refreshProfile],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth() doit être utilisé dans <AuthProvider>.');
  return value;
}

/** Nom affiché de l'utilisateur, avec repli sur les métadonnées puis l'e-mail. */
export function useDisplayName(): string {
  const { session, profile } = useAuth();
  const metaName = session?.user.user_metadata?.display_name;
  return (
    profile?.display_name ??
    (typeof metaName === 'string' && metaName.trim() ? metaName.trim() : null) ??
    session?.user.email?.split('@')[0] ??
    '—'
  );
}

/**
 * Langue du compte : la langue affichée par l'app est enregistrée sur le profil de l'utilisateur
 * connecté (profiles.locale, recopiée par la base dans les métadonnées lues par les e-mails).
 * À placer sous <AuthProvider> et <LocaleProvider>.
 */
export function ProfileLocaleSync() {
  const { profile, demo, anonymous, refreshProfile } = useAuth();
  const { locale, ready } = useLocaleSettings();
  const userId = anonymous ? undefined : profile?.id;
  const saved = profile?.locale;
  useEffect(() => {
    if (!ready || demo || !userId || saved === locale) return;
    let cancelled = false;
    supabase
      .from('profiles')
      .update({ locale })
      .eq('id', userId)
      .then(({ error }) => {
        if (!cancelled && !error) refreshProfile();
      });
    return () => {
      cancelled = true;
    };
  }, [ready, demo, userId, saved, locale, refreshProfile]);
  return null;
}
