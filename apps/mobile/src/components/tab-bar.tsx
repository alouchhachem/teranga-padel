import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useRouter } from 'expo-router';
import type { ComponentType } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { CalendarIcon, CupIcon, LogInIcon, PodiumIcon, UserIcon } from '@/components/icons';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type TabIcon = ComponentType<{ size?: number; color: string }>;

type Tab = { name: string; label: 'tournaments' | 'calendar' | 'ranking' | 'profile' | 'signIn'; icon: TabIcon; href?: '/connexion' };

type Layout = { left: Tab[]; center: Tab; right: Tab[] };

/** Joueur : Tournois et Calendrier à gauche, Classement au centre (bouton surélevé), Profil à droite. */
const PLAYER: Layout = {
  left: [
    { name: 'accueil', label: 'tournaments', icon: CupIcon },
    { name: 'calendrier', label: 'calendar', icon: CalendarIcon },
  ],
  center: { name: 'classement', label: 'ranking', icon: PodiumIcon },
  right: [{ name: 'profil', label: 'profile', icon: UserIcon }],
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

/** Barre d'onglets du bas (thème Night Court). */
export function TabBar({ state, emitter, navigateToTab, insets, visitor = false }: BottomTabBarProps & { visitor?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.tabs');
  const router = useRouter();
  const focusedName = state.routes[state.index]?.name;
  const { left: LEFT, center: CENTER, right: RIGHT } = visitor ? VISITOR : PLAYER;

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
        role="tab"
        aria-selected={centerFocused}
        accessibilityLabel={t(CENTER.label)}
        onPress={() => press(CENTER)}
        style={({ pressed }) => [styles.center, pressed && styles.pressed]}>
        <View style={[styles.centerButton, { backgroundColor: colors.accent }, !centerFocused && styles.centerIdle]}>
          <PodiumIcon size={28} color={colors.onAccent} />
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
