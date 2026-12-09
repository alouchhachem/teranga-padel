import { useRouter } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { ShareIcon } from '@/components/icons';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * « Partager le résultat » / « Partager le palmarès » : ouvre l'écran « Partager un visuel ».
 * `onAccent` : bouton posé sur le bandeau vainqueur.
 */
export function ShareButton({
  tournamentId,
  matchId,
  drawId,
  label,
  onAccent,
  onBeforeOpen,
}: {
  tournamentId: string;
  matchId?: string;
  drawId?: string;
  label: string;
  onAccent?: boolean;
  onBeforeOpen?: () => void;
}) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const color = onAccent ? colors.onAccent : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        onBeforeOpen?.();
        router.push({ pathname: '/partager', params: { tournoi: tournamentId, ...(matchId ? { match: matchId } : {}), ...(drawId ? { tableau: drawId } : {}) } });
      }}
      style={({ pressed }) => [styles.button, onAccent ? styles.onAccent : styles.outline, pressed && styles.pressed]}>
      <ShareIcon size={18} color={color} />
      <Text style={[styles.text, { color }]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((c) => ({
  button: { minHeight: 44, borderRadius: 22, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, alignSelf: 'flex-start' },
  outline: { borderColor: c.fieldBorder, backgroundColor: c.card },
  onAccent: { borderColor: c.onAccent, marginTop: 10 },
  text: { fontFamily: fontFamily.bodySemiBold, fontSize: 14 },
  pressed: { opacity: 0.7 },
}));
