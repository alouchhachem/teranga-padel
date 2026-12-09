import { Link } from 'expo-router';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { GlowBackground } from '@/components/glow-background';
import { createThemedStyles, fontFamily } from '@/theme';

/** Écran provisoire pour les fonctionnalités pas encore développées. */
export function ComingSoon({
  title,
  text,
  back = true,
  children,
}: {
  title: string;
  text?: string;
  /** Lien « Retour » vers l'accueil (inutile dans un onglet) */
  back?: boolean;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const t = useTranslations('common');
  return (
    <View style={styles.root}>
      <GlowBackground />
      <SafeAreaView style={styles.safeArea}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.text}>{text ?? t('comingSoon')}</Text>
        {children}
        {back && (
          <Link href="/" style={styles.link}>
            ← {t('back')}
          </Link>
        )}
      </SafeAreaView>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  safeArea: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  title: { fontFamily: fontFamily.display, fontSize: 32, color: colors.text, textAlign: 'center' },
  text: { fontFamily: fontFamily.body, fontSize: 16, lineHeight: 22, color: colors.textMuted, textAlign: 'center', maxWidth: 320 },
  link: { fontFamily: fontFamily.body, fontSize: 16, color: colors.accent, marginTop: 12, padding: 12 },
}));
