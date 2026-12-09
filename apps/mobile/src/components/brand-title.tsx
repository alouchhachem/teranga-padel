import { BRAND_NAME } from '@tournois/core';
import { Text } from 'react-native';

import { createThemedStyles, fontFamily } from '@/theme';

export function BrandTitle({ size = 52 }: { size?: number }) {
  const styles = useStyles();
  return (
    <Text style={[styles.title, { fontSize: size, lineHeight: size * 1.15 }]} accessibilityRole="header">
      {BRAND_NAME.start}
      <Text style={styles.accent}>{BRAND_NAME.end}</Text>
    </Text>
  );
}

const useStyles = createThemedStyles((colors) => ({
  title: { fontFamily: fontFamily.display, color: colors.text, textAlign: 'center' },
  accent: { color: colors.accent },
}));
