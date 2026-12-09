import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ActivityIndicator } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { GoogleLogo } from '@/components/google-sign-in';
import { StatusScreen, StatusText } from '@/components/status-screen';
import { useAuth } from '@/lib/auth';
import { completeOAuthReturn } from '@/lib/oauth';
import { useTheme } from '@/theme';

/**
 * Adresse de retour de « Continuer avec Google » (`tournois://auth/google`, `exp://…/--/auth/google`, /auth/google sur
 * le web) : termine la connexion (`?code=…`, un seul échange même si le bouton l'a déjà reçu), puis tableau de bord ;
 * en échec (`?error=…`), retour à la connexion avec le message.
 */
export default function GoogleReturnScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { session, anonymous } = useAuth();
  const t = useTranslations('auth.google');
  const locale = useLocale();
  const params = useLocalSearchParams<{ code?: string; error?: string; error_code?: string; error_description?: string }>();
  const started = useRef(false);
  const signedIn = !!session && !anonymous;

  const { code, error, error_code: errorCode, error_description: errorDescription } = params;
  const hasReturn = !!code || !!error;

  useEffect(() => {
    if (!hasReturn || started.current) return;
    started.current = true;
    completeOAuthReturn({ code, error, error_code: errorCode, error_description: errorDescription }, locale).then((result) => {
      if (!result.ok) router.replace({ pathname: '/connexion', params: { erreur: result.error } });
    });
  }, [hasReturn, code, error, errorCode, errorDescription, locale, router]);

  // Sans paramètre (lien déjà traité par le bouton) : la session décide, sinon retour à la connexion.
  useEffect(() => {
    if (hasReturn) return;
    const timer = setTimeout(() => router.replace('/connexion'), 4000);
    return () => clearTimeout(timer);
  }, [hasReturn, router]);

  // La session est connue de l'app : tableau de bord.
  useEffect(() => {
    if (signedIn) router.replace('/accueil');
  }, [signedIn, router]);

  return (
    <StatusScreen icon={<GoogleLogo size={40} />} title={t('completing')}>
      <StatusText>{t('continue')}</StatusText>
      <ActivityIndicator color={colors.accent} />
    </StatusScreen>
  );
}
