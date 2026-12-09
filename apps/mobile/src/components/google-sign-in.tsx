import { OAUTH_ERROR_MESSAGES, isOAuthErrorKind } from '@tournois/supabase';
import { useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useLocale, useTranslations } from 'use-intl';

import { FormMessage } from '@/components/form';
import { signInWithGoogle } from '@/lib/oauth';
import { createThemedStyles, fontFamily } from '@/theme';

/** Logo « G » officiel de Google (4 couleurs), jamais recoloré ni déformé (règles de marque de Google Identity). */
export function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

/** Séparateur « ou » entre Google et le formulaire e-mail / mot de passe. */
export function OrSeparator() {
  const styles = useStyles();
  const t = useTranslations('auth.google');
  return (
    <View style={styles.separator} accessibilityRole="none">
      <View style={styles.line} />
      <Text style={styles.or}>{t('or')}</Text>
      <View style={styles.line} />
    </View>
  );
}

/**
 * « Continuer avec Google » (connexion et création de compte) selon les règles de marque de Google : fond blanc,
 * bordure #747775, texte #1F1F1F, logo à gauche. En cas de réussite, la session change et les routes protégées mènent
 * au tableau de bord. `?erreur=` : retour en échec sur le web (page /auth/google).
 */
export function GoogleSignIn({ terms }: { terms?: ReactNode }) {
  const styles = useStyles();
  const t = useTranslations('auth.google');
  const locale = useLocale();
  const { erreur } = useLocalSearchParams<{ erreur?: string }>();
  const [error, setError] = useState<string | null>(isOAuthErrorKind(erreur) ? OAUTH_ERROR_MESSAGES[erreur] : null);
  const [loading, setLoading] = useState(false);

  async function press() {
    setError(null);
    setLoading(true);
    const result = await signInWithGoogle(locale);
    setLoading(false);
    if (!result.ok) setError(OAUTH_ERROR_MESSAGES[result.error]);
  }

  return (
    <View style={styles.root}>
      <FormMessage message={error} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('continue')}
        accessibilityState={{ disabled: loading, busy: loading }}
        disabled={loading}
        onPress={press}
        testID="google-sign-in"
        style={({ pressed }) => [styles.button, pressed && styles.pressed, loading && styles.inactive]}>
        {loading ? <ActivityIndicator color="#1F1F1F" /> : <GoogleLogo />}
        <Text style={styles.label}>{loading ? t('redirecting') : t('continue')}</Text>
      </Pressable>
      {terms}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { gap: 12 },
  button: {
    minHeight: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#747775',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
    paddingVertical: 8,
  },
  pressed: { backgroundColor: '#F8F9FA', transform: [{ scale: 0.98 }] },
  inactive: { opacity: 0.6 },
  // Police du système (Roboto sur Android, comme le demandent les règles de Google ; SF sur iOS), graisse moyenne.
  label: { fontSize: 15, fontWeight: '500', color: '#1F1F1F', textAlign: 'center', flexShrink: 1 },
  separator: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
  or: { fontFamily: fontFamily.body, fontSize: 14, color: colors.textMuted },
}));
