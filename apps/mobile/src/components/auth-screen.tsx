import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { GlowBackground } from '@/components/glow-background';
import { ChevronLeftIcon } from '@/components/icons';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** Bouton rond « Retour » des maquettes. */
export function BackButton({ fallback = '/' }: { fallback?: Href }) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('common');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('back')}
      hitSlop={4}
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
      style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
      <ChevronLeftIcon color={colors.text} />
    </Pressable>
  );
}

/** Marge haute des écrans : zone de la barre d'état, au moins 56 comme dans les maquettes. */
export function useScreenTopPadding() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.top + 12, 56);
}

/**
 * Mise en page des écrans d'authentification (maquettes Auth-*) : bouton retour, titre,
 * sous-titre, formulaire, puis un pied de page collé en bas.
 */
export function AuthScreen({
  title,
  subtitle,
  children,
  footer,
  back = '/',
  gap = 22,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Destination du bouton retour s'il n'y a pas d'historique ; `null` : pas de bouton */
  back?: Href | null;
  gap?: number;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const paddingTop = useScreenTopPadding();
  return (
    <View style={styles.root}>
      <GlowBackground glow={false} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingTop, paddingBottom: Math.max(insets.bottom, 0) + 32, gap },
          ]}>
          {back !== null && <BackButton fallback={back} />}
          <View style={styles.heading}>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
          </View>
          {children}
          {footer && <View style={styles.footer}>{footer}</View>}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Ligne de pied de page : « Pas encore de compte ? Créer un compte ». */
export function FooterLink({ text, linkLabel, onPress }: { text: string; linkLabel: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Text style={styles.footerText}>
      {text}{' '}
      <Text accessibilityRole="link" onPress={onPress} style={styles.footerLink}>
        {linkLabel}
      </Text>
    </Text>
  );
}

/** Lien texte en couleur d'accent (ex. « Mot de passe oublié ? »). */
export function TextLink({ label, onPress, align = 'flex-start' }: { label: string; onPress: () => void; align?: 'flex-start' | 'flex-end' | 'center' }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.textLink, { alignSelf: align }, pressed && styles.pressed]}>
      <Text style={styles.textLinkLabel}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 24,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  heading: { gap: 6 },
  title: { fontFamily: fontFamily.display, fontSize: 34, lineHeight: 36, color: colors.text },
  subtitle: { fontFamily: fontFamily.body, fontSize: 16, lineHeight: 22, color: colors.textMuted },
  footer: { marginTop: 'auto', paddingTop: 8 },
  footerText: { fontFamily: fontFamily.body, fontSize: 15, color: colors.textMuted, textAlign: 'center' },
  footerLink: { fontFamily: fontFamily.bodySemiBold, color: colors.accent },
  textLink: { paddingVertical: 4 },
  textLinkLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.accent },
}));
