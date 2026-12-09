import type { Sponsor } from '@tournois/core';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { fontFamily } from '@/theme';

/**
 * Logo d'un sponsor (image publique du bucket, contenue sans recadrage) ou, sans logo, son nom, sur une vignette
 * claire (les logos sont faits pour un fond blanc). `style` règle la taille de la vignette.
 */
export function SponsorMark({
  sponsor,
  style,
  textSize = 14,
  decorative = false,
}: {
  sponsor: Pick<Sponsor, 'name' | 'logoUrl'>;
  style?: StyleProp<ViewStyle>;
  textSize?: number;
  /** Le nom est déjà lu à côté (bouton, liste) : l'image n'est pas annoncée. */
  decorative?: boolean;
}) {
  return (
    <View style={[styles.tile, style]}>
      {sponsor.logoUrl ? (
        <Image
          source={{ uri: sponsor.logoUrl }}
          resizeMode="contain"
          style={styles.image}
          accessible={!decorative}
          accessibilityLabel={decorative ? undefined : sponsor.name}
        />
      ) : (
        <Text numberOfLines={1} style={[styles.name, { fontSize: textSize }]}>
          {sponsor.name}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 12, backgroundColor: '#FFFFFF', padding: 6 },
  image: { width: '100%', height: '100%' },
  name: { fontFamily: fontFamily.display, color: '#0B2423', textAlign: 'center' },
});
