import { BRAND_NAME, formatDateArrow } from '@tournois/core';
import type { ClubTournament, MyClub } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { CupIcon } from '@/components/icons';
import { OfficialBadge, PlacesChips, StatusPill } from '@/components/tournament-status';
import { TrophyIcon } from '@/components/trophy-icon';
import { useCoreI18n } from '@/lib/i18n';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** En-tête de l'espace club : logo, nom du club, pastille du club (ouvre « Mon club »). */
export function ClubHeader({ club }: { club: MyClub | null }) {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('mobile.club');
  const locale = useLocale();
  const initial = club?.name.trim().charAt(0).toLocaleUpperCase(locale) || '?';
  return (
    <View style={styles.header}>
      <View style={styles.logo} accessibilityRole="header" accessibilityLabel="Teranga Padel">
        <TrophyIcon size={30} />
        <Text style={styles.logoText}>
          {BRAND_NAME.start}
          <Text style={styles.accentText}>{BRAND_NAME.end}</Text>
        </Text>
      </View>
      <View style={styles.spaceTag}>
        <Text style={styles.spaceTagText}>{t('space')}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={club ? club.name : t('space')}
        onPress={() => router.navigate('/club/mon-club')}
        style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
        <Text style={styles.avatarText}>{initial}</Text>
      </Pressable>
    </View>
  );
}

/** Carte d'un tournoi du club : affiche, statut (brouillon, inscriptions), dates, lieu et places par catégorie. */
export function ClubTournamentCard({ tournament }: { tournament: ClubTournament }) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.club');
  const i18n = useCoreI18n();
  const poster = tournament.media.poster;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${tournament.name} · ${t('manage')}`}
      onPress={() => router.push({ pathname: '/tournoi/[id]', params: { id: tournament.id } })}
      style={({ pressed }) => [
        styles.card,
        { borderLeftColor: tournament.published ? colors.accent : colors.borderSubtle },
        pressed && styles.pressed,
      ]}>
      {poster ? (
        <Image source={{ uri: poster.url }} resizeMode="cover" style={styles.poster} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.poster, styles.noPoster]}>
          <CupIcon size={30} color={colors.accent} />
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.statusRow}>
          {tournament.published ? (
            <StatusPill status={tournament.registrationStatus} small />
          ) : (
            <View style={styles.draft}>
              <Text style={styles.draftText}>{t('draft')}</Text>
            </View>
          )}
          {tournament.official && <OfficialBadge small />}
        </View>
        <Text style={styles.name} numberOfLines={2}>
          {tournament.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatDateArrow(i18n.locale, tournament.startsOn, tournament.endsOn)} · {tournament.venue}
        </Text>
        {tournament.draws.length > 0 ? (
          <PlacesChips draws={tournament.draws} small />
        ) : (
          <Text style={styles.meta}>{t('noDraws')}</Text>
        )}
      </View>
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  logoText: { fontFamily: fontFamily.display, fontSize: 22, color: colors.text },
  accentText: { color: colors.accent },
  spaceTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  spaceTagText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.accent,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: fontFamily.display, fontSize: 18, color: colors.onAccent },
  card: {
    flexDirection: 'row',
    gap: 10,
    padding: 10,
    borderRadius: 20,
    borderLeftWidth: 4,
    backgroundColor: colors.card,
  },
  poster: { width: 72, height: 90, borderRadius: 12, backgroundColor: colors.background },
  noPoster: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 3, justifyContent: 'center' },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  draft: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.textMuted,
  },
  draftText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  name: { fontFamily: fontFamily.display, fontSize: 17, lineHeight: 20, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  pressed: { opacity: 0.85 },
}));
