import { useRouter, type Href } from 'expo-router';
import { ActivityIndicator, Pressable, Text } from 'react-native';

import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type Props = {
  label: string;
  /** danger : action définitive (suppression du compte), fond rouge */
  variant?: 'primary' | 'outline' | 'danger';
  /** Pendant une action en cours : bouton désactivé avec indicateur */
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
} & ({ href: Href; onPress?: never } | { onPress: () => void; href?: never });

/** Grand bouton arrondi des maquettes (libellé en capitales, police d'affichage). */
export function Button({ label, href, onPress, variant = 'primary', loading, disabled, accessibilityHint }: Props) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const primary = variant !== 'outline';
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      accessibilityHint={accessibilityHint}
      disabled={inactive}
      onPress={() => (href ? router.push(href) : onPress?.())}
      style={({ pressed }) => [
        styles.base,
        variant === 'danger' ? styles.danger : primary ? styles.primary : styles.outline,
        pressed && styles.pressed,
        inactive && styles.inactive,
      ]}>
      {loading ? (
        <ActivityIndicator color={variant === 'danger' ? colors.card : primary ? colors.onAccent : colors.text} />
      ) : (
        <Text style={[styles.label, variant === 'danger' ? styles.labelDanger : primary ? styles.labelPrimary : styles.labelOutline]}>
          {label.toUpperCase()}
        </Text>
      )}
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  base: {
    // Hauteur minimale : un libellé long passe sur deux lignes sans être coupé.
    minHeight: 56,
    paddingVertical: 8,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  primary: { backgroundColor: colors.accent },
  danger: { backgroundColor: colors.danger },
  outline: { borderWidth: 1, borderColor: colors.border },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  inactive: { opacity: 0.6 },
  label: { fontFamily: fontFamily.display, fontSize: 15, letterSpacing: 1, textAlign: 'center' },
  labelPrimary: { color: colors.onAccent },
  labelDanger: { color: colors.card },
  labelOutline: { color: colors.text },
}));
