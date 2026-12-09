import type { EmailOtpType } from '@supabase/supabase-js';
import { getAuthError } from '@tournois/supabase';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { LockIcon, MailIcon } from '@/components/icons';
import { StatusScreen, StatusText } from '@/components/status-screen';
import { useAuth } from '@/lib/auth';
import { useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/theme';

const OTP_TYPES: readonly EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'];

function isOtpType(value: unknown): value is EmailOtpType {
  return typeof value === 'string' && (OTP_TYPES as readonly string[]).includes(value);
}

/**
 * Lien profond des e-mails (routes auth/confirm et auth/confirm/recuperation). Deux formats :
 * - lien standard de Supabase (e-mails par défaut) : `?code=…` (PKCE), ou `?error=…` si expiré ;
 * - lien de nos modèles personnalisés : `?token_hash=…&type=email|recovery`.
 * Ouvre la session, puis mène au tableau de bord, ou à « Nouveau mot de passe » pour une récupération.
 */
export function EmailLinkScreen({ recovery }: { recovery: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuth();
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const errorText = useErrorText();
  const params = useLocalSearchParams<{ token_hash?: string; type?: string; code?: string; error?: string }>();
  const tokenHash = typeof params.token_hash === 'string' ? params.token_hash : '';
  const code = typeof params.code === 'string' ? params.code : '';
  const type = params.type;
  const isRecovery = recovery || type === 'recovery';
  const validLink = !params.error && ((!!tokenHash && isOtpType(type)) || !!code);
  const [target, setTarget] = useState<Href | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmedElsewhere, setConfirmedElsewhere] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!validLink || started.current) return;
    started.current = true;
    const done = isRecovery ? '/nouveau-mot-de-passe' : '/accueil';
    const request = tokenHash && isOtpType(type)
      ? supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : supabase.auth.exchangeCodeForSession(code);
    request
      .then(({ error: linkError }) => {
        if (!linkError) setTarget(done);
        // Lien ouvert sur un autre appareil que celui de l'inscription : l'adresse est déjà
        // confirmée par Supabase, mais la session ne peut pas s'ouvrir ici.
        else if (code && !isRecovery) setConfirmedElsewhere(true);
        else setError(getAuthError(linkError).message);
      })
      .catch((linkError: unknown) => setError(getAuthError(linkError).message));
  }, [validLink, tokenHash, type, code, isRecovery]);

  // On attend que la session soit connue de l'app : les routes protégées l'exigent.
  useEffect(() => {
    if (target && session) router.replace(target);
  }, [target, session, router]);

  const message = !validLink ? t('invalidLink.incomplete') : error ? errorText(error) : null;

  if (confirmedElsewhere) {
    return (
      <StatusScreen
        icon={<MailIcon color={colors.accent} />}
        title={t('emailConfirmed.title')}
        actions={<Button label={common('signIn')} onPress={() => router.replace('/connexion')} />}>
        <StatusText>{t('emailConfirmed.text')}</StatusText>
      </StatusScreen>
    );
  }

  if (message) {
    return (
      <StatusScreen
        icon={<MailIcon color={colors.danger} />}
        title={t('invalidLink.title')}
        actions={
          <>
            <Button label={t('invalidLink.backToSignIn')} onPress={() => router.replace('/connexion')} />
            <Button label={t('invalidLink.forgot')} variant="outline" onPress={() => router.replace('/mot-de-passe-oublie')} />
          </>
        }>
        <StatusText>{message}</StatusText>
      </StatusScreen>
    );
  }

  return (
    <StatusScreen
      icon={isRecovery ? <LockIcon color={colors.accent} /> : <MailIcon color={colors.accent} />}
      title={t('checking.title')}>
      <StatusText>{t('checking.text')}</StatusText>
      <ActivityIndicator color={colors.accent} />
    </StatusScreen>
  );
}
