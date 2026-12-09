import { tournamentInitials } from '@tournois/core';
import { Image, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { fontFamily, useTheme } from '@/theme';

/**
 * Logo du tournoi (maquette Logo-Affiche) : l'image dans un rond blanc cerclé de la couleur du thème, ou, sans
 * logo, les initiales du tournoi sur la couleur du thème. Décoratif : le nom du tournoi est écrit à côté.
 */
export function TournamentLogo({
  name,
  logoUrl,
  size,
  fontSize = Math.round(size * 0.31),
  style,
}: {
  name: string;
  logoUrl: string | null | undefined;
  size: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const base: ViewStyle = { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' };
  if (logoUrl) {
    return (
      <View aria-hidden style={[base, { backgroundColor: '#FFFFFF', borderWidth: Math.max(2, Math.round(size * 0.035)), borderColor: colors.accent }, style]}>
        <Image source={{ uri: logoUrl }} resizeMode="contain" style={{ width: size * 0.7, height: size * 0.7 }} />
      </View>
    );
  }
  return (
    <View aria-hidden style={[base, { backgroundColor: colors.accent }, style]}>
      <Text style={{ fontFamily: fontFamily.display, fontSize, color: colors.onAccent }}>{tournamentInitials(name)}</Text>
    </View>
  );
}
