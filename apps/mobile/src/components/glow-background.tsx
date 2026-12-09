import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

/**
 * Fond en dégradé avec un halo lumineux derrière le logo, aux couleurs du thème.
 * `glow={false}` : dégradé seul (formulaires).
 * Dimensions relatives (%) : identique au rendu serveur et client, quelle que soit la taille d'écran.
 */
export function GlowBackground({ glow = true }: { glow?: boolean }) {
  const { colors } = useTheme();
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <LinearGradient id="base" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.background} />
          <Stop offset="1" stopColor={colors.backgroundDeep} />
        </LinearGradient>
        {/* userSpaceOnUse + % : un cercle (et non une ellipse étirée) quelle que soit la hauteur */}
        <RadialGradient id="glow" cx="50%" cy="36%" r="46%" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={colors.glow} stopOpacity={1} />
          <Stop offset="0.45" stopColor={colors.glow} stopOpacity={0.4} />
          <Stop offset="1" stopColor={colors.glow} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#base)" />
      {glow && <Rect width="100%" height="100%" fill="url(#glow)" />}
    </Svg>
  );
}
