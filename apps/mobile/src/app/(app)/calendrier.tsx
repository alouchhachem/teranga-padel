import { formatDateLong } from '@tournois/core';
import type { PlayerMatch } from '@tournois/supabase';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { PlayerMatchCard } from '@/components/scores/player-match-card';
import { LoadState, Muted, Screen } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { usePlayerMatches } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Onglet Calendrier : matchs à venir du joueur dans les tournois où il est engagé, regroupés par jour. */
export default function CalendarTab() {
  const styles = useStyles();
  const t = useTranslations('mobile.calendar');
  const i18n = useCoreI18n();
  const { data, loading, error, reload } = usePlayerMatches();
  const upcoming = (data ?? [])
    .filter((m) => m.status !== 'finished')
    .sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999') || (a.start ?? 1e9) - (b.start ?? 1e9));
  const groups = new Map<string, PlayerMatch[]>();
  for (const m of upcoming) {
    const key = m.day ?? '';
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }

  return (
    <Screen>
      <Text style={styles.title} accessibilityRole="header">
        {t('title')}
      </Text>
      <Muted small>{t('intro')}</Muted>
      {!data ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : upcoming.length === 0 ? (
        <View style={styles.empty}>
          <Muted>{t('empty')}</Muted>
        </View>
      ) : (
        [...groups].map(([day, matches]) => (
          <View key={day || 'later'} style={styles.group}>
            <Text style={styles.day}>{day ? formatDateLong(i18n.locale, day) : t('unscheduled')}</Text>
            {matches.map((m) => (
              <PlayerMatchCard key={m.matchId} match={m} onChanged={reload} />
            ))}
          </View>
        ))
      )}
    </Screen>
  );
}

const useStyles = createThemedStyles((colors) => ({
  title: { fontFamily: fontFamily.display, fontSize: 30, lineHeight: 33, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  empty: { paddingVertical: 24 },
  group: { gap: 10 },
  day: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: colors.accent, textTransform: 'uppercase', letterSpacing: 0.5 },
}));
