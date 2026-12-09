import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenTopPadding } from '@/components/auth-screen';
import { GlowBackground } from '@/components/glow-background';
import { createThemedStyles, fontFamily } from '@/theme';

/**
 * Écran « message » centré (maquette E-mail envoyé) : pastille avec icône, titre, texte,
 * puis les actions en bas de l'écran.
 */
export function StatusScreen({
  icon,
  title,
  children,
  actions,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const paddingTop = useScreenTopPadding();
  return (
    <View style={styles.root}>
      <GlowBackground />
      <View style={[styles.content, { paddingTop, paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.center}>
          <View style={styles.badge}>{icon}</View>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {children}
        </View>
        {actions && <View style={styles.actions}>{actions}</View>}
      </View>
    </View>
  );
}

/** Paragraphe d'un StatusScreen ; `strong` met une partie en valeur. */
export function StatusText({ children, small }: { children: ReactNode; small?: boolean }) {
  const styles = useStyles();
  return <Text style={[styles.text, small && styles.small]}>{children}</Text>;
}

export function Strong({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <Text style={styles.strong}>{children}</Text>;
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  badge: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: fontFamily.display,
    fontSize: 30,
    lineHeight: 33,
    color: colors.text,
    textAlign: 'center',
  },
  text: {
    maxWidth: 300,
    fontFamily: fontFamily.body,
    fontSize: 16,
    lineHeight: 22,
    color: colors.textMuted,
    textAlign: 'center',
  },
  small: { maxWidth: 320, fontSize: 14, lineHeight: 20 },
  strong: { fontFamily: fontFamily.bodySemiBold, color: colors.text },
  actions: { gap: 12 },
}));
