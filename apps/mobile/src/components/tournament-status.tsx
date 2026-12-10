import type { DrawPlaces, RegistrationStatus } from '@tournois/supabase';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { createThemedStyles, fontFamily, useTheme } from '@/theme';

const CORAL = '#FF7A66';

/** Couleur d'un statut : inscription ouverte (accent), fermée (corail), clôturé (atténué). */
function useStatusColor(status: RegistrationStatus) {
  const { colors } = useTheme();
  return status === 'open' ? colors.accent : status === 'closed' ? CORAL : colors.textMuted;
}

/** Statut du tournoi : « Inscription ouverte », « Inscription fermée » ou « Clôturé ». */
export function StatusPill({ status, small = false }: { status: RegistrationStatus; small?: boolean }) {
  const styles = useStyles();
  const t = useTranslations('mobile.tournamentStatus');
  const color = useStatusColor(status);
  return (
    <View style={[styles.pill, small && styles.pillSmall, { borderColor: color }]}>
      {!small && <View style={[styles.dot, { backgroundColor: color }]} />}
      <Text style={[styles.pillText, small && styles.pillTextSmall, { color }]} numberOfLines={1}>
        {t(status)}
      </Text>
    </View>
  );
}

/** Badge des tournois comptant pour le classement ASPS. */
export function OfficialBadge({ small = false }: { small?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.tournamentStatus');
  return (
    <View style={[styles.official, small && styles.officialSmall, { backgroundColor: colors.accent }]}>
      <Text style={[styles.officialText, small && styles.officialTextSmall, { color: colors.onAccent }]} numberOfLines={1}>
        {t('official')}
      </Text>
    </View>
  );
}

/** Nom court d'un tableau : sa catégorie ASPS (« P500 H ») ou son nom. */
export function useDrawShortName() {
  const t = useTranslations('mobile.featured');
  return (d: DrawPlaces) => (d.category ? t(d.gender === 'F' ? 'women' : 'men', { category: d.category }) : d.name);
}

/** Places disponibles par catégorie : « P500 H · 3 places », « P100 F · Complet ». */
export function PlacesChips({ draws, small = false }: { draws: DrawPlaces[]; small?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.tournamentStatus');
  const short = useDrawShortName();
  if (!draws.length) return null;
  return (
    <View style={styles.chips}>
      {draws.map((d) => {
        const left = Math.max(0, d.capacity - d.confirmed);
        const color = left > 0 ? colors.accent : colors.textMuted;
        return (
          <View
            key={d.id}
            accessibilityLabel={`${short(d)} : ${t('places', { count: left })}`}
            style={[styles.chip, small && styles.chipSmall, { borderColor: color }]}>
            <Text style={[styles.chipText, small && styles.chipTextSmall, { color }]} numberOfLines={1}>
              {short(d)} · {t('places', { count: left })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = createThemedStyles(() => ({
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  pillSmall: { paddingHorizontal: 6, paddingVertical: 2 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 0.8, textTransform: 'uppercase' },
  pillTextSmall: { fontSize: 10, letterSpacing: 0.2 },
  official: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  officialSmall: { paddingHorizontal: 5, paddingVertical: 2, borderRadius: 5 },
  officialTextSmall: { fontSize: 10, letterSpacing: 0 },
  officialText: { fontFamily: fontFamily.display, fontSize: 11, letterSpacing: 0.6, fontStyle: 'italic' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  chipSmall: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  chipTextSmall: { fontSize: 11 },
}));
