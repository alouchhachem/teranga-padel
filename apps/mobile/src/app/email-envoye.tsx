import { getAuthError } from '@tournois/supabase';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { MailIcon } from '@/components/icons';
import { StatusScreen, StatusText, Strong } from '@/components/status-screen';
import { authRedirectUrl } from '@/lib/auth';
import { useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * « Confirmez votre e-mail » (maquette Auth-EmailEnvoye), après l'inscription (`type=inscription`)
 * ou une demande de nouveau mot de passe (`type=recuperation`).
 */
export default function EmailSentScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('auth.emailSent');
  const errorText = useErrorText();
  const params = useLocalSearchParams<{ email?: string; type?: string }>();
  const email = typeof params.email === 'string' ? params.email : '';
  const recovery = params.type === 'recuperation';
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

  async function resend() {
    if (!email) {
      router.replace(recovery ? '/mot-de-passe-oublie' : '/inscription');
      return;
    }
    setSending(true);
    setFeedback(null);
    try {
      const { error } = recovery
        ? await supabase.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl(true) })
        : await supabase.auth.resend({
            type: 'signup',
            email,
            options: { emailRedirectTo: authRedirectUrl() },
          });
      setFeedback(
        error
          ? { error: true, text: getAuthError(error).message }
          : { error: false, text: t('resent') },
      );
    } catch (error) {
      setFeedback({ error: true, text: getAuthError(error).message });
    } finally {
      setSending(false);
    }
  }

  const address = (chunks: React.ReactNode) => (email ? <Strong>{chunks}</Strong> : chunks);
  const values = { email: email || t('yourAddress'), address };

  return (
    <StatusScreen
      icon={<MailIcon color={colors.accent} />}
      title={recovery ? t('titleRecoveryPlain') : t('titleSignupPlain')}
      actions={
        <>
          <Button label={t('backToSignIn')} onPress={() => router.replace('/connexion')} />
          <Button label={t('resend')} variant="outline" onPress={resend} loading={sending} />
        </>
      }>
      <StatusText>{recovery ? t.rich('recoveryText', values) : t.rich('signupText', values)}</StatusText>
      <StatusText small>{t('spam')}</StatusText>
      {feedback && (
        <Text
          role="status"
          accessibilityLiveRegion="polite"
          style={[styles.feedback, feedback.error && styles.feedbackError]}>
          {errorText(feedback.text)}
        </Text>
      )}
    </StatusScreen>
  );
}

const useStyles = createThemedStyles((colors) => ({
  feedback: {
    maxWidth: 320,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
    color: colors.accent,
    textAlign: 'center',
  },
  feedbackError: { color: colors.danger },
}));
