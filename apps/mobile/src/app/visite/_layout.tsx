import { Tabs } from 'expo-router/js-tabs';
import { useTranslations } from 'use-intl';

import { TabBar } from '@/components/tab-bar';
import { useTheme } from '@/theme';

/** Espace visiteur (sans compte) : même rendu que l'espace joueur, sans Profil ni carte au classement. */
export default function VisitorTabsLayout() {
  const { colors } = useTheme();
  const t = useTranslations('mobile.tabs');
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} variant="visitor" />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="tournois" options={{ title: t('tournaments') }} />
      <Tabs.Screen name="calendrier" options={{ title: t('calendar') }} />
      <Tabs.Screen name="classement" options={{ title: t('ranking') }} />
    </Tabs>
  );
}
