import { Tabs } from 'expo-router/js-tabs';
import { useTranslations } from 'use-intl';

import { TabBar } from '@/components/tab-bar';
import { useTheme } from '@/theme';

/** Espace connecté : barre d'onglets du bas (Accueil, Explorer, +, Alertes, Profil). */
export default function AppTabsLayout() {
  const { colors } = useTheme();
  const t = useTranslations('mobile.tabs');
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="accueil" options={{ title: t('home') }} />
      <Tabs.Screen name="explorer" options={{ title: t('explore') }} />
      <Tabs.Screen name="creer" options={{ title: t('create') }} />
      <Tabs.Screen name="alertes" options={{ title: t('alerts') }} />
      <Tabs.Screen name="profil" options={{ title: t('profile') }} />
    </Tabs>
  );
}
