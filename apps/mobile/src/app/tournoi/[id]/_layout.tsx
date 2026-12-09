import { Stack, useLocalSearchParams } from 'expo-router';

import { TournamentIdContext } from '@/lib/tournament-data';
import { useTheme } from '@/theme';

/** Back-office d'un tournoi : onglets (tableau de bord, matchs, planning, tableaux, plus) et écrans de saisie. */
export default function TournamentLayout() {
  const { colors } = useTheme();
  // Relaie l'identifiant aux onglets : ouverts depuis la barre, ils ne reçoivent pas `[id]` sur mobile.
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const tournamentId = (Array.isArray(id) ? id[0] : id) ?? '';
  return (
    <TournamentIdContext value={tournamentId}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
    </TournamentIdContext>
  );
}
