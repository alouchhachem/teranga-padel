import { logoMark } from '@tournois/core';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme';

/**
 * Logo Teranga Padel (T-trophée dans l'anneau). Suit le thème : anneau et étoile à l'accent,
 * T à la couleur du texte. `accent` / `ink` forcent d'autres couleurs.
 */
export function TrophyIcon({ size = 56, accent, ink }: { size?: number; accent?: string; ink?: string }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox={logoMark.viewBox}>
      {logoMark.accent.map((d) => (
        <Path key={d} d={d} fill={accent ?? colors.accent} />
      ))}
      {logoMark.ink.map((d) => (
        <Path key={d} d={d} fill={ink ?? colors.text} />
      ))}
    </Svg>
  );
}
