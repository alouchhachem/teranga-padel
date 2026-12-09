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
 * « À l'affiche » : carrousel des tournois publics en cours et à venir. Chaque carte montre l'affiche du
 * tournoi en fond, un bandeau avec l'état (en direct, en cours, à venir), les dates, le lieu, les catégories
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
            <View key={item.id} style={[styles.dot, i === index && { width: 22, backgroundColor: colors.accent }]} />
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
  const height = Math.round(width * 1.18);

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${tournament.name} · ${t('open')}`}
      onPress={() => router.push({ pathname: '/t/[slug]', params: { slug: tournament.publicSlug } })}
      style={({ pressed }) => [styles.card, { width, height }, pressed && styles.pressed]}>
      {poster ? (
        <Image source={{ uri: poster.url }} resizeMode="cover" style={styles.poster} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.poster, styles.noPoster]}>
          <CupIcon size={96} color={colors.accent} />
        </View>
      )}

      {tournament.categories.length > 0 && (
        <View style={styles.asps}>
          <View style={[styles.aspsDot, { backgroundColor: colors.accent }]} />
          <Text style={styles.aspsText}>{t('asps')}</Text>
        </View>
      )}

      <View style={[styles.panel, { borderLeftColor: colors.accent }]}>
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={[styles.status, { color: statusColor }]}>
            {status === 'upcoming' ? t('upcoming', { count: days }) : t(status)}
          </Text>
        </View>
        <Text style={styles.name} numberOfLines={2}>
          {tournament.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatDateArrow(i18n.locale, tournament.startsOn, tournament.endsOn)} · {tournament.venue}
        </Text>
        {tournament.categories.length > 0 && (
          <View style={styles.chips}>
            {tournament.categories.map((c) => (
              <View key={`${c.category}-${c.gender}`} style={[styles.chip, { borderColor: colors.accent }]}>
                <Text style={[styles.chipText, { color: colors.accent }]}>
                  {t(c.gender === 'F' ? 'women' : 'men', { category: c.category })}
                </Text>
              </View>
            ))}
          </View>
        )}
        <View style={styles.footer}>
          <Text style={styles.pairs}>{t('pairs', { count: tournament.teamCount })}</Text>
          <View style={[styles.cta, { backgroundColor: colors.accent }]}>
            <Text style={[styles.ctaText, { color: colors.onAccent }]}>{t('open')}</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  section: { gap: 12 },
  title: { fontFamily: fontFamily.display, fontSize: 22, lineHeight: 26, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  card: { borderRadius: 26, overflow: 'hidden', backgroundColor: colors.card, justifyContent: 'flex-end' },
  poster: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  noPoster: { alignItems: 'center', justifyContent: 'center' },
  asps: {
    position: 'absolute',
    top: 14,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(11,12,10,0.82)',
  },
  aspsDot: { width: 7, height: 7, borderRadius: 4 },
  aspsText: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: '#F4F5F0', letterSpacing: 0.6, textTransform: 'uppercase' },
  panel: {
    margin: 10,
    padding: 16,
    gap: 6,
    borderRadius: 20,
    borderLeftWidth: 4,
    backgroundColor: 'rgba(11,12,10,0.9)',
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  status: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  name: { fontFamily: fontFamily.display, fontSize: 24, lineHeight: 27, color: '#F4F5F0', fontStyle: 'italic', textTransform: 'uppercase' },
  meta: { fontFamily: fontFamily.body, fontSize: 14, color: 'rgba(244,245,240,0.72)' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  chip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  pairs: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: '#F4F5F0' },
  cta: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999 },
  ctaText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.borderSubtle },
  pressed: { opacity: 0.9 },
}));
