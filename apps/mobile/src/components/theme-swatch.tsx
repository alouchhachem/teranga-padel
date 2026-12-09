import { AUTO_DARK_THEME, DEFAULT_THEME, themes, type ThemePreference } from '@tournois/core';
import { View } from 'react-native';
import Svg, { Circle, Polygon, Rect } from 'react-native-svg';

import { createThemedStyles } from '@/theme';

const SIZE = 52;

/**
 * Miniature d'un thème : son fond, une barre de texte et une pastille d'accent.
 * `auto` : fond coupé en diagonale entre le thème clair et le thème sombre.
 */
export function ThemeSwatch({ preference }: { preference: ThemePreference }) {
  const styles = useStyles();
  const light = themes[DEFAULT_THEME].colors;
  const dark = themes[AUTO_DARK_THEME].colors;
  const theme = preference === 'auto' ? null : themes[preference].colors;

  return (
    <View style={styles.frame} aria-hidden>
      <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        {theme ? (
          <>
            <Rect width={SIZE} height={SIZE} fill={theme.background} />
            <Rect x={10} y={14} width={24} height={6} rx={3} fill={theme.text} />
            <Circle cx={36} cy={35} r={7} fill={theme.accent} />
          </>
        ) : (
          <>
            <Polygon points={`0,0 ${SIZE},0 0,${SIZE}`} fill={light.background} />
            <Polygon points={`${SIZE},0 ${SIZE},${SIZE} 0,${SIZE}`} fill={dark.background} />
            <Rect x={8} y={12} width={18} height={6} rx={3} fill={light.text} />
            <Circle cx={36} cy={36} r={7} fill={dark.accent} />
          </>
        )}
      </Svg>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  frame: {
    width: SIZE,
    height: SIZE,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
}));
