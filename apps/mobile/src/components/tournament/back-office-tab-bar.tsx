import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { ComponentType, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { CalendarIcon, CupIcon, DotsIcon, GridIcon, PenIcon } from '@/components/icons';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type TabIcon = ComponentType<{ size?: number; color: string }>;

const TABS: { name: string; label: 'dashboard' | 'matches' | 'planning' | 'draws' | 'more'; icon: TabIcon }[] = [
  { name: 'index', label: 'dashboard', icon: GridIcon },
  { name: 'matchs', label: 'matches', icon: PenIcon },
  { name: 'planning', label: 'planning', icon: CalendarIcon },
  { name: 'tableaux', label: 'draws', icon: CupIcon },
  { name: 'plus', label: 'more', icon: DotsIcon },
];

/**
 * Onglets du back-office d'un tournoi. `only` : onglets permis (arbitre : Matchs et Planning) ; `banner` :
 * bannière de la personne entrée par lien, affichée au-dessus des onglets.
 */
export function BackOfficeTabBar({
  state,
  emitter,
  navigateToTab,
  insets,
  only = null,
  banner = null,
}: BottomTabBarProps & { only?: string[] | null; banner?: ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('tournament.nav');
  const focusedName = state.routes[state.index]?.name;
  return (
    <View>
    {banner}
    <View role="tablist" aria-label={t('label')} style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
      {TABS.filter((tab) => !only || only.includes(tab.name)).map((tab) => {
        const route = state.routes.find((r) => r.name === tab.name);
        if (!route) return null;
        const focused = focusedName === tab.name;
        const color = focused ? colors.accent : colors.textMuted;
        const Icon = tab.icon;
        return (
          <Pressable
            key={tab.name}
            role="tab"
            aria-selected={focused}
            accessibilityLabel={t(tab.label)}
            onPress={() => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigateToTab(route.key);
            }}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
            <Icon size={22} color={color} />
            <Text style={[styles.label, { color }]} numberOfLines={1}>
              {t(`${tab.label}Short`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 8,
    paddingHorizontal: 8,
    backgroundColor: c.card,
    borderTopWidth: 1,
    borderTopColor: c.borderSubtle,
  },
  item: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, textAlign: 'center' },
  pressed: { opacity: 0.75 },
}));
