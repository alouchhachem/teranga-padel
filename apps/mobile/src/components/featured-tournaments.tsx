import { formatDateArrow, todayIso } from '@tournois/core';
import { getFeaturedTournaments, type FeaturedTournament } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useTranslations } from 'use-intl';

import { CupIcon } from '@/components/icons';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

const AQUA = '#3DD9C6';
const CORAL = '#FF7A66';
const GAP = 12;

/**
 * « À l'affiche » : carrousel compact des tournois publics en cours et à venir. Chaque carte montre la miniature
 * de l'affiche, puis l'état (en direct, en cours, à venir), les dates, le lieu, les catégories
 * ASPS et le nombre de paires ; toucher la carte ouvre la page publique du tournoi.
 */
export function FeaturedTournaments({ horizontalPadding = 20 }: { horizontalPadding?: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.featured');
  const { width } = useWindowDimensions();
  const featured = useData('featured-tournaments', () => getFeaturedTournaments(supabase));
  const [index, setIndex] = useState(0);
  const items = featured.data ?? [];
  if (!items.length) return null;

  // Largeur d'une carte : l'écran (au plus 560) moins les marges ; la suivante dépasse un peu s'il y en a plusieurs.
  const available = Math.min(width, 560) - horizontalPadding * 2;
  const cardWidth = items.length > 1 ? available - 28 : available;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / (cardWidth + GAP));
    if (i !== index) setIndex(Math.max(0, Math.min(items.length - 1, i)));
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title} accessibilityRole="header">
        {t('title')}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={cardWidth + GAP}
        decelerationRate="fast"
        onScroll={onScroll}
        scrollEventThrottle={32}
        style={{ marginHorizontal: -horizontalPadding }}
        contentContainerStyle={{ paddingHorizontal: horizontalPadding, gap: GAP }}>
        {items.map((item) => (
          <FeaturedCard key={item.id} tournament={item} width={cardWidth} />
        ))}
      </ScrollView>
      {items.length > 1 && (
        <View style={styles.dots} aria-hidden>
          {items.map((item, i) => (
            <View key={item.id} style={[styles.dot, i === index && { width: 16, backgroundColor: colors.accent }]} />
          ))}
        </View>
      )}
    </View>
  );
}

function FeaturedCard({ tournament, width }: { tournament: FeaturedTournament; width: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.featured');
  const i18n = useCoreI18n();
  const router = useRouter();
  const today = todayIso();
  const status = tournament.liveCount > 0 ? 'live' : tournament.startsOn <= today ? 'ongoing' : 'upcoming';
  const days = Math.round((Date.parse(`${tournament.startsOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const statusColor = status === 'live' ? CORAL : status === 'ongoing' ? AQUA : colors.accent;
  const poster = tournament.media.poster;

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${tournament.name} · ${t('open')}`}
      onPress={() => router.push({ pathname: '/t/[slug]', params: { slug: tournament.publicSlug } })}
      style={({ pressed }) => [styles.card, { width, borderLeftColor: colors.accent }, pressed && styles.pressed]}>
      {poster ? (
        <Image source={{ uri: poster.url }} resizeMode="cover" style={styles.poster} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.poster, styles.noPoster]}>
          <CupIcon size={36} color={colors.accent} />
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={[styles.status, { color: statusColor }]} numberOfLines={1}>
            {status === 'upcoming' ? t('upcoming', { count: days }) : t(status)}
          </Text>
          {tournament.categories.length > 0 && <Text style={[styles.asps, { color: colors.accent }]}>ASPS</Text>}
        </View>
        <Text style={styles.name} numberOfLines={2}>
          {tournament.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatDateArrow(i18n.locale, tournament.startsOn, tournament.endsOn)} · {tournament.venue}
        </Text>
        <View style={styles.chips}>
          {tournament.categories.map((c) => (
            <View key={`${c.category}-${c.gender}`} style={[styles.chip, { borderColor: colors.accent }]}>
              <Text style={[styles.chipText, { color: colors.accent }]}>
                {t(c.gender === 'F' ? 'women' : 'men', { category: c.category })}
              </Text>
            </View>
          ))}
          <Text style={styles.pairs}>{t('pairs', { count: tournament.teamCount })}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  section: { gap: 10 },
  title: { fontFamily: fontFamily.display, fontSize: 18, lineHeight: 22, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 10,
    borderRadius: 20,
    borderLeftWidth: 4,
    backgroundColor: colors.card,
  },
  poster: { width: 84, height: 105, borderRadius: 12, backgroundColor: colors.background },
  noPoster: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 3, justifyContent: 'center' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  status: { flexShrink: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
  asps: { marginLeft: 'auto', fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1 },
  name: { fontFamily: fontFamily.display, fontSize: 17, lineHeight: 20, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, marginTop: 3 },
  chip: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, borderWidth: 1 },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 11 },
  pairs: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: colors.text, marginLeft: 2 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.borderSubtle },
  pressed: { opacity: 0.85 },
}));
