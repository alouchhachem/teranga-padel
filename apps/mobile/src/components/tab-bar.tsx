import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { ComponentType } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { BellIcon, HomeIcon, PlusIcon, SearchIcon, UserIcon } from '@/components/icons';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type TabIcon = ComponentType<{ size?: number; color: string }>;

/** Onglets de l'espace connecté, dans l'ordre de la maquette ; `creer` est le bouton rond central. */
const TABS: { name: string; label: 'home' | 'explore' | 'create' | 'alerts' | 'profile'; icon: TabIcon | null }[] = [
  { name: 'accueil', label: 'home', icon: HomeIcon },
  { name: 'explorer', label: 'explore', icon: SearchIcon },
  { name: 'creer', label: 'create', icon: null },
  { name: 'alertes', label: 'alerts', icon: BellIcon },
  { name: 'profil', label: 'profile', icon: UserIcon },
];

/** Barre d'onglets du bas (maquettes Dash-CD) : 4 onglets et un bouton « + » rond au centre (création d'un tournoi). */
export function TabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const styles = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const t = useTranslations('mobile.tabs');
  const focusedName = state.routes[state.index]?.name;

  return (
    <View
      role="tablist"
      aria-label={t('navigation')}
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
      {TABS.map((tab) => {
        const route = state.routes.find((r) => r.name === tab.name);
        if (!route) return null;
        const focused = focusedName === tab.name;
        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };

        if (!tab.icon) {
          return (
            <Pressable
              key={tab.name}
              role="tab"
              aria-selected={focused}
              accessibilityLabel={t(tab.label)}
              // Le « + » ouvre l'assistant de création par-dessus les onglets.
              onPress={() => router.push('/nouveau-tournoi')}
              style={({ pressed }) => [styles.plus, pressed && styles.pressed]}>
              <PlusIcon size={24} color={colors.onAccent} />
            </Pressable>
          );
        }

        const Icon = tab.icon;
        const color = focused ? colors.accent : colors.textMuted;
        return (
          <Pressable
            key={tab.name}
            role="tab"
            aria-selected={focused}
            accessibilityLabel={t(tab.label)}
            onPress={onPress}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
            <Icon size={22} color={color} />
            <Text style={[styles.label, { color }]} numberOfLines={1}>
              {t(tab.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 8,
    paddingHorizontal: 12,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  item: { minWidth: 56, minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 11 },
  plus: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.75 },
}));
