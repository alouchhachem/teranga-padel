import { formatDateArrow, sportLabel, todayIso } from '@tournois/core';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { StatusPill } from '@/components/tournament-status';
import { LoadState, Muted, Screen } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { usePublicTournamentSearch, type PublicTournament } from '@/lib/tournaments';
import { createThemedStyles, fontFamily } from '@/theme';

/** Onglet Calendrier du visiteur : les prochains tournois publics, regroupés par mois. */
export default function VisitorCalendarTab() {
  const styles = useStyles();
  const t = useTranslations('mobile.calendar');
  const i18n = useCoreI18n();
  const router = useRouter();
  const { results, loading, error } = usePublicTournamentSearch('', null);
  const today = todayIso();
  const upcoming = results.filter((r) => r.endsOn >= today).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const groups = new Map<string, PublicTournament[]>();
  for (const r of upcoming) {
    const key = r.startsOn.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const month = (key: string) =>
    new Intl.DateTimeFormat(i18n.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`));

  return (
    <Screen>
      <Text style={styles.title} accessibilityRole="header">
        {t('visitorTitle')}
      </Text>
      <Muted small>{t('visitorIntro')}</Muted>
      {loading && upcoming.length === 0 ? (
        <LoadState loading error={null} onRetry={() => {}} />
      ) : upcoming.length === 0 ? (
        <View style={styles.empty}>
          <Muted>{error ? t('visitorError') : t('visitorEmpty')}</Muted>
        </View>
      ) : (
        [...groups].map(([key, tournaments]) => (
          <View key={key} style={styles.group}>
            <Text style={styles.day}>{month(key)}</Text>
            {tournaments.map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="link"
                onPress={() => router.push({ pathname: '/t/[slug]', params: { slug: r.publicSlug } })}
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                <Text style={styles.name}>{r.name}</Text>
                <Text style={styles.details}>
                  {sportLabel(i18n, r.sport)} · {r.city} · {formatDateArrow(i18n.locale, r.startsOn, r.endsOn)}
                </Text>
                <StatusPill status={r.registrationStatus} small />
                {r.liveCount > 0 && <Text style={styles.live}>● {i18n.t('discover.live', { count: r.liveCount })}</Text>}
              </Pressable>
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
  card: { gap: 4, padding: 16, borderRadius: 18, backgroundColor: colors.card },
  name: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.text },
  details: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  live: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: colors.accent },
  pressed: { opacity: 0.75 },
}));
