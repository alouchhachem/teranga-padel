import { BRAND_NAME, sportLabel, withAlpha } from '@tournois/core';
import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { BellIcon, PlusIcon, SearchIcon } from '@/components/icons';
import { TrophyIcon } from '@/components/trophy-icon';
import { useCoreI18n } from '@/lib/i18n';
import type { FollowedTournament, LiveTournament, OrganizedTournament } from '@/lib/tournaments';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** En-tête de l'espace connecté : logo, cloche (alertes) et avatar (initiale du nom). */
export function DashboardHeader({ displayName }: { displayName: string }) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.dashboard');
  const initial = displayName.trim().charAt(0).toLocaleUpperCase(useLocale()) || '?';
  return (
    <View style={styles.header}>
      <View style={styles.logo} accessibilityRole="header" accessibilityLabel="Teranga Padel">
        <TrophyIcon size={30} />
        <Text style={styles.logoText}>
          {BRAND_NAME.start}
          <Text style={styles.accentText}>{BRAND_NAME.end}</Text>
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('alerts')}
        onPress={() => router.navigate('/alertes')}
        style={({ pressed }) => [styles.roundButton, pressed && styles.pressed]}>
        <BellIcon size={20} color={colors.text} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('profileOf', { name: displayName })}
        onPress={() => router.navigate('/profil')}
        style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
        <Text style={styles.avatarText}>{initial}</Text>
      </Pressable>
    </View>
  );
}

/** Faux champ de recherche qui ouvre l'écran Recherche. */
export function SearchLink({ href = '/recherche' }: { href?: Href }) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.dashboard');
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel={t('search')}
      onPress={() => router.push(href)}
      style={({ pressed }) => [styles.searchLink, pressed && styles.pressed]}>
      <SearchIcon size={20} color={colors.textMuted} />
      <Text style={styles.searchPlaceholder}>{t('searchPlaceholder')}</Text>
    </Pressable>
  );
}

/** Titre de section, avec un lien « Tout voir » facultatif. */
export function SectionTitle({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionTitleRow}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      {action && (
        <Text accessibilityRole="link" onPress={action.onPress} style={styles.sectionAction}>
          {action.label}
        </Text>
      )}
    </View>
  );
}

/** Carte « En direct » d'un tournoi suivi en cours (sans score de match). */
export function LiveTournamentCard({ tournament, onOpen }: { tournament: LiveTournament; onOpen: () => void }) {
  const styles = useStyles();
  const t = useTranslations('mobile.dashboard');
  const i18n = useCoreI18n();
  const details = [sportLabel(i18n, tournament.sport), tournament.city, tournament.club].filter(Boolean).join(' · ');
  const stats = [
    { label: t('phase'), value: tournament.phase },
    { label: t('teams'), value: String(tournament.teamCount) },
    { label: t('final'), value: tournament.finalTime ?? '—' },
  ];
  return (
    <View style={styles.liveCard}>
      <View style={styles.liveTop}>
        <View style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <Text style={styles.liveSmall}>{t('live').toLocaleUpperCase(i18n.locale)}</Text>
        </View>
        <Text style={styles.liveSmall}>{i18n.t('core.dates.dayOf', { day: tournament.currentDay, total: tournament.totalDays })}</Text>
      </View>
      <View style={styles.liveTitleBlock}>
        <Text style={styles.liveName}>{tournament.name}</Text>
        <Text style={styles.liveDetails}>{details}</Text>
      </View>
      <View style={styles.liveStats}>
        {stats.map((stat) => (
          <View key={stat.label} style={styles.liveStat}>
            <Text style={styles.liveStatLabel}>{stat.label}</Text>
            <Text style={styles.liveStatValue} numberOfLines={2}>
              {stat.value}
            </Text>
          </View>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onOpen}
        style={({ pressed }) => [styles.liveButton, pressed && styles.pressed]}>
        <Text style={styles.liveButtonText}>{t('viewTournament')}</Text>
      </Pressable>
    </View>
  );
}

/** Tuiles des tournois organisés (deux par ligne). */
export function OrganizedTiles({
  tournaments,
  onOpen,
}: {
  tournaments: OrganizedTournament[];
  onOpen: (id: string) => void;
}) {
  const styles = useStyles();
  const t = useTranslations('mobile.dashboard');
  return (
    <View style={styles.tiles}>
      {tournaments.map((tournament) => (
        <Pressable
          key={tournament.id}
          accessibilityRole="button"
          onPress={() => onOpen(tournament.id)}
          style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
          <Text style={styles.tileName} numberOfLines={2}>
            {tournament.name}
          </Text>
          {tournament.status === 'draft' ? (
            <>
              <Text style={[styles.tileValue, styles.tileDraft]}>{t('draft')}</Text>
              <Text style={styles.tileCaption}>{t('toPublish')}</Text>
            </>
          ) : (
            <>
              <Text style={styles.tileValue}>
                {tournament.registeredTeams}/{tournament.maxTeams}
              </Text>
              <Text style={styles.tileCaption}>{t('registeredTeams', { count: tournament.registeredTeams })}</Text>
            </>
          )}
        </Pressable>
      ))}
    </View>
  );
}

/** Liste des tournois suivis. */
export function FollowedList({
  tournaments,
  onOpen,
}: {
  tournaments: FollowedTournament[];
  onOpen: (slug: string) => void;
}) {
  const styles = useStyles();
  const i18n = useCoreI18n();
  return (
    <View style={styles.list}>
      {tournaments.map((tournament, index) => (
        <Pressable
          key={tournament.id}
          accessibilityRole="button"
          onPress={() => onOpen(tournament.slug)}
          style={({ pressed }) => [
            styles.listRow,
            index < tournaments.length - 1 && styles.listRowDivider,
            pressed && styles.pressed,
          ]}>
          <View style={styles.listText}>
            <Text style={styles.listName}>{tournament.name}</Text>
            <Text style={styles.listDetails}>
              {sportLabel(i18n, tournament.sport)} · {tournament.city}
            </Text>
          </View>
          <Text style={[styles.listWhen, tournament.soon && styles.listWhenSoon]}>{tournament.nextLabel}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Carte blanche d'état vide. */
export function EmptyCard({ children, row }: { children: ReactNode; row?: boolean }) {
  const styles = useStyles();
  return <View style={[styles.emptyCard, row && styles.emptyCardRow]}>{children}</View>;
}

export function EmptyText({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <Text style={styles.emptyText}>{children}</Text>;
}

export function EmptyStrong({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <Text style={styles.emptyStrong}>{children}</Text>;
}

/** Bouton contour discret (« Trouver un tournoi »). */
export function PillButton({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
      <Text style={styles.pillText}>{label}</Text>
    </Pressable>
  );
}

/** Pastille ronde « + » (rappel du bouton central de la barre d'onglets). */
export function PlusBadge() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.plusBadge} aria-hidden>
      <PlusIcon size={22} color={colors.onAccent} />
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  pressed: { opacity: 0.8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  logoText: { fontFamily: fontFamily.display, fontSize: 22, color: colors.text },
  accentText: { color: colors.accent },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: fontFamily.display, fontSize: 16, color: colors.onAccent },
  searchLink: {
    height: 50,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 25,
    backgroundColor: colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchPlaceholder: { fontFamily: fontFamily.body, fontSize: 15, color: colors.placeholder },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sectionTitle: { fontFamily: fontFamily.display, fontSize: 20, lineHeight: 26, color: colors.text },
  sectionAction: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.accent },
  liveCard: { padding: 20, borderRadius: 24, backgroundColor: colors.accent, gap: 12 },
  liveTop: { flexDirection: 'row', justifyContent: 'space-between' },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
  liveSmall: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: colors.onAccent },
  liveTitleBlock: { gap: 2 },
  liveName: { fontFamily: fontFamily.display, fontSize: 24, lineHeight: 27, color: colors.onAccent },
  liveDetails: { fontFamily: fontFamily.body, fontSize: 14, color: withAlpha(colors.onAccent, 0.8) },
  liveStats: { flexDirection: 'row', gap: 8 },
  liveStat: {
    flex: 1,
    padding: 10,
    borderRadius: 14,
    backgroundColor: withAlpha(colors.onAccent, 0.12),
    gap: 2,
  },
  liveStatLabel: { fontFamily: fontFamily.body, fontSize: 11, color: withAlpha(colors.onAccent, 0.8) },
  liveStatValue: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.onAccent },
  liveButton: {
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: colors.onAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.text },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.card,
    gap: 6,
  },
  tileName: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.text },
  tileValue: { fontFamily: fontFamily.display, fontSize: 26, lineHeight: 30, color: colors.accent },
  tileDraft: { fontSize: 20, color: colors.textMuted },
  tileCaption: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  list: { borderRadius: 18, backgroundColor: colors.card },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 14,
  },
  listRowDivider: { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  listText: { flex: 1 },
  listName: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: colors.text },
  listDetails: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  listWhen: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  listWhenSoon: { fontFamily: fontFamily.bodySemiBold, color: colors.accent },
  emptyCard: { padding: 18, borderRadius: 18, backgroundColor: colors.card, gap: 10 },
  emptyCardRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  emptyText: { flexShrink: 1, fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: colors.textMuted },
  emptyStrong: { fontFamily: fontFamily.bodySemiBold, color: colors.text },
  pill: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  pillText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.accent },
  plusBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
