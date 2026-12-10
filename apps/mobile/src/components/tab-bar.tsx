import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useRouter, type Href } from 'expo-router';
import type { ComponentType } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { CalendarIcon, CupIcon, LogInIcon, PlusIcon, PodiumIcon, TeamIcon } from '@/components/icons';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type TabIcon = ComponentType<{ size?: number; color: string }>;

type Tab = {
  name: string;
  label: 'tournaments' | 'calendar' | 'ranking' | 'signIn' | 'myTournaments' | 'newTournament' | 'myClub';
  icon: TabIcon;
  /** Ouvre un écran hors de la barre (connexion, création de tournoi) au lieu d'un onglet. */
  href?: Href;
};

type Layout = { left: Tab[]; center: Tab; right: Tab[] };

/**
 * Joueur : Tournois à gauche, Classement au centre (bouton surélevé), Calendrier à droite.
 * Le Profil s'ouvre depuis l'avatar en haut à droite de l'onglet Tournois.
 */
const PLAYER: Layout = {
  left: [{ name: 'accueil', label: 'tournaments', icon: CupIcon }],
  center: { name: 'classement', label: 'ranking', icon: PodiumIcon },
  right: [{ name: 'calendrier', label: 'calendar', icon: CalendarIcon }],
};

/** Visiteur : même barre, sans Profil ; à droite, « Se connecter » ouvre la connexion. */
const VISITOR: Layout = {
  left: [
    { name: 'tournois', label: 'tournaments', icon: CupIcon },
    { name: 'calendrier', label: 'calendar', icon: CalendarIcon },
  ],
  center: { name: 'classement', label: 'ranking', icon: PodiumIcon },
  right: [{ name: 'connexion', label: 'signIn', icon: LogInIcon, href: '/connexion' }],
};

/** Club : Mes tournois à gauche, « + » au centre (création d'un tournoi du club), Mon club à droite. */
const CLUB: Layout = {
  left: [{ name: 'tournois', label: 'myTournaments', icon: CupIcon }],
  center: { name: 'nouveau', label: 'newTournament', icon: PlusIcon, href: '/nouveau-tournoi?espace=club' },
  right: [{ name: 'mon-club', label: 'myClub', icon: TeamIcon }],
};

const LAYOUTS = { player: PLAYER, visitor: VISITOR, club: CLUB };

/** Barre d'onglets du bas (thème Night Court). */
export function TabBar({
  state,
  emitter,
  navigateToTab,
  insets,
  variant = 'player',
}: BottomTabBarProps & { variant?: keyof typeof LAYOUTS }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.tabs');
  const router = useRouter();
  const focusedName = state.routes[state.index]?.name;
  const { left: LEFT, center: CENTER, right: RIGHT } = LAYOUTS[variant];
  const CenterIcon = CENTER.icon;

  const press = (tab: Tab) => {
    if (tab.href) {
      router.push(tab.href);
      return;
    }
    const route = state.routes.find((r) => r.name === tab.name);
    if (!route) return;
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (focusedName !== tab.name && !event.defaultPrevented) navigateToTab(route.key);
  };

  const item = (tab: Tab) => {
    const focused = focusedName === tab.name;
    const Icon = tab.icon;
    const color = focused ? colors.accent : colors.textMuted;
    return (
      <Pressable
        key={tab.name}
        role={tab.href ? 'link' : 'tab'}
        aria-selected={tab.href ? undefined : focused}
        accessibilityLabel={t(tab.label)}
        onPress={() => press(tab)}
        style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
        <View style={[styles.indicator, focused && { backgroundColor: colors.accent }]} />
        <Icon size={22} color={color} />
        <Text style={[styles.label, { color }]} numberOfLines={1}>
          {t(tab.label)}
        </Text>
      </Pressable>
    );
  };

  const centerFocused = focusedName === CENTER.name;
  return (
    <View
      role="tablist"
      aria-label={t('navigation')}
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
      <View style={styles.side}>{LEFT.map(item)}</View>
      <Pressable
        role={CENTER.href ? 'button' : 'tab'}
        aria-selected={CENTER.href ? undefined : centerFocused}
        accessibilityLabel={t(CENTER.label)}
        onPress={() => press(CENTER)}
        style={({ pressed }) => [styles.center, pressed && styles.pressed]}>
        <View style={[styles.centerButton, { backgroundColor: colors.accent }, !centerFocused && styles.centerIdle]}>
          <CenterIcon size={28} color={colors.onAccent} />
        </View>
        <Text style={[styles.label, { color: centerFocused ? colors.accent : colors.textMuted }]} numberOfLines={1}>
          {t(CENTER.label)}
        </Text>
      </Pressable>
      <View style={styles.side}>{RIGHT.map(item)}</View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    paddingHorizontal: 12,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  side: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  center: { width: 88, alignItems: 'center', gap: 3, marginTop: -30 },
  centerButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: colors.background,
    shadowColor: colors.accent,
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  centerIdle: { opacity: 0.85 },
  item: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3 },
  indicator: { position: 'absolute', top: -8, width: 28, height: 3, backgroundColor: 'transparent' },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  pressed: { opacity: 0.75 },
}));
