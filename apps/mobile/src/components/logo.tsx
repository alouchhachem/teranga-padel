import { BRAND_FULL_NAME, BRAND_NAME } from '@tournois/core';
import { Image, Text, View } from 'react-native';

import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/* Logo Teranga Padel : le « TP » à la balle. Blanc sur les thèmes sombres, vert sur les thèmes clairs. */
const MARK = { white: require('../../assets/images/logo-mark-white.png'), green: require('../../assets/images/logo-mark-green.png') };
const FULL = { white: require('../../assets/images/logo-full-white.png'), green: require('../../assets/images/logo-full-green.png') };
const MARK_RATIO = 954 / 622;
const FULL_RATIO = 921 / 714;

type Variant = 'white' | 'green';

function useVariant(variant?: Variant): Variant {
  const { scheme } = useTheme();
  return variant ?? (scheme === 'dark' ? 'white' : 'green');
}

/** Monogramme seul (en-têtes, petites tailles). */
export function LogoMark({ height = 28, variant }: { height?: number; variant?: Variant }) {
  const v = useVariant(variant);
  return (
    <Image
      source={MARK[v]}
      style={{ height, width: height * MARK_RATIO }}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
      aria-hidden
    />
  );
}

/** Logo complet avec « TERANGA PADEL » (écran d'accueil). */
export function LogoFull({ width = 240, variant }: { width?: number; variant?: Variant }) {
  const v = useVariant(variant);
  return (
    <Image
      source={FULL[v]}
      style={{ width, height: width / FULL_RATIO }}
      resizeMode="contain"
      accessibilityRole="image"
      accessibilityLabel={BRAND_FULL_NAME}
      accessibilityIgnoresInvertColors
    />
  );
}

/** Logo des en-têtes : monogramme et nom « TERANGA PADEL » (PADEL à l'accent du thème). */
export function BrandLogo({ markHeight = 26, fontSize = 18 }: { markHeight?: number; fontSize?: number }) {
  const styles = useStyles();
  return (
    <View style={styles.row} accessibilityRole="header" accessibilityLabel={BRAND_FULL_NAME}>
      <LogoMark height={markHeight} />
      <Text style={[styles.name, { fontSize, lineHeight: fontSize * 1.2 }]} numberOfLines={1} aria-hidden>
        {BRAND_NAME.start.toUpperCase()}
        <Text style={styles.accent}>{BRAND_NAME.end.toUpperCase()}</Text>
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  name: { flexShrink: 1, fontFamily: fontFamily.display, color: colors.text, letterSpacing: 0.5 },
  accent: { fontFamily: fontFamily.body, color: colors.accent, letterSpacing: 2 },
}));
