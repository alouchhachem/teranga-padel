import { roleAccess } from '@tournois/core';
import { Tabs } from 'expo-router/js-tabs';
import { useTranslations } from 'use-intl';

import { LinkAccessBanner } from '@/components/tournament/link-access-banner';
import { BackOfficeTabBar } from '@/components/tournament/back-office-tab-bar';
import { useRouteParam, useTournament } from '@/lib/tournament-data';
import { useTheme } from '@/theme';

/**
 * Barre d'onglets du back-office (maquette Tournoi-Dashboard). L'arbitre ne voit que Matchs et Planning ;
 * une personne entrée par lien voit la bannière « Accès … par lien · sur cet appareil » au-dessus des onglets.
 */
export default function TournamentTabsLayout() {
  const { colors } = useTheme();
  const t = useTranslations('tournament.nav');
  const id = useRouteParam('id');
  const { data: tournament } = useTournament(id);
  const only = tournament && !roleAccess(tournament.myRole).fullMenu ? ['matchs', 'planning'] : null;
  const banner =
    tournament?.myViaLink && tournament.myRole ? <LinkAccessBanner tournamentId={id} role={tournament.myRole} name={tournament.myName} /> : null;
  return (
    <Tabs
      tabBar={(props) => <BackOfficeTabBar {...props} only={only} banner={banner} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="index" options={{ title: t('dashboard') }} />
      <Tabs.Screen name="matchs" options={{ title: t('matches') }} />
      <Tabs.Screen name="planning" options={{ title: t('planning') }} />
      <Tabs.Screen name="tableaux" options={{ title: t('draws') }} />
      <Tabs.Screen name="plus" options={{ title: t('more') }} />
    </Tabs>
  );
}
