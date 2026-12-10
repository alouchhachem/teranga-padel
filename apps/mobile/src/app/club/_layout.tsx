import { Tabs } from 'expo-router/js-tabs';
import { useTranslations } from 'use-intl';

import { TabBar } from '@/components/tab-bar';
import { useTheme } from '@/theme';

/** Espace club : Mes tournois (accueil), « + » au centre pour créer un tournoi du club, Mon club à droite. */
export default function ClubTabsLayout() {
  const { colors } = useTheme();
  const t = useTranslations('mobile.tabs');
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} variant="club" />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="tournois" options={{ title: t('myTournaments') }} />
      <Tabs.Screen name="mon-club" options={{ title: t('myClub') }} />
    </Tabs>
  );
}
