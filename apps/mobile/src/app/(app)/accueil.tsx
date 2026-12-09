import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import {
  DashboardHeader,
  EmptyCard,
  EmptyStrong,
  EmptyText,
  FollowedList,
  LiveTournamentCard,
  OrganizedTiles,
  PillButton,
  PlusBadge,
  SearchLink,
  SectionTitle,
} from '@/components/dashboard';
import { FeaturedTournaments } from '@/components/featured-tournaments';
import { LoadState } from '@/components/tournament/ui';
import { useAuth, useDisplayName } from '@/lib/auth';
import { useCoreI18n } from '@/lib/i18n';
import { takePendingPath } from '@/lib/public';
import { useDashboardData } from '@/lib/tournaments';
import { createThemedStyles, fontFamily } from '@/theme';

/** Tableau de bord (maquettes Dash-CD-Nouveau et Dash-CD-Actif). */
export default function DashboardScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('mobile.home');
  const paddingTop = useScreenTopPadding();
  const displayName = useDisplayName();
  const firstName = displayName.split(/\s+/)[0] || displayName;
  const { session } = useAuth();
  const i18n = useCoreI18n();
  const { live, organized, followed, followedCount, loading, error, reload } = useDashboardData(session?.user.id ?? null, i18n);
  const isNew = !loading && !error && !live && organized.length === 0 && followed.length === 0;
  // Page publique d'un tournoi suivi ; « Tout voir » : la recherche (tournois suivis marqués).
  const openFollowed = (slug: string) => router.push({ pathname: '/t/[slug]', params: { slug } });
  const openSearch = () => router.push('/recherche');
  // Retour après connexion depuis « Suivre ce tournoi » : la page du tournoi est rouverte.
  useFocusEffect(
    useCallback(() => {
      const pending = takePendingPath();
      if (pending) router.push(pending as Href);
    }, [router]),
  );
  const openOrganized = (id: string) => router.push({ pathname: '/tournoi/[id]', params: { id } });

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop }]}>
      <DashboardHeader displayName={displayName} />

      <View style={styles.welcome}>
        <Text style={styles.title} accessibilityRole="header">
          {t('welcome', { name: firstName })}
        </Text>
        {isNew && <Text style={styles.subtitle}>{t('welcomeNew')}</Text>}
      </View>

      <FeaturedTournaments />

      <PillButton label={t('createTournament')} onPress={() => router.push('/nouveau-tournoi')} />

      <SearchLink />

      {(loading || error) && organized.length === 0 ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : isNew ? (
        <>
          <SectionTitle title={t('followed')} />
          <EmptyCard>
            <EmptyText>{t('followedEmptyNew')}</EmptyText>
            <PillButton label={t('findTournament')} onPress={() => router.push('/recherche')} />
          </EmptyCard>

          <SectionTitle title={t('organized')} />
          <EmptyCard row>
            <PlusBadge />
            <EmptyText>{t.rich('organizedEmpty', { strong: (chunks) => <EmptyStrong>{chunks}</EmptyStrong> })}</EmptyText>
          </EmptyCard>
        </>
      ) : (
        <>
          {live && <LiveTournamentCard tournament={live} onOpen={() => openFollowed(live.slug)} />}
          {organized.length > 0 && (
            <>
              <SectionTitle title={t('organized')} />
              <OrganizedTiles tournaments={organized} onOpen={openOrganized} />
            </>
          )}
          {followed.length === 0 && (
            <>
              <SectionTitle title={t('followed')} />
              <EmptyCard>
                <EmptyText>{t('followedEmpty')}</EmptyText>
              </EmptyCard>
            </>
          )}
          {followed.length > 0 && (
            <>
              <SectionTitle
                title={t('followed')}
                action={{ label: t('seeAll', { count: followedCount }), onPress: openSearch }}
              />
              <FollowedList tournaments={followed} onOpen={openFollowed} />
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 16,
  },
  welcome: { gap: 4 },
  title: { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 31, color: colors.text },
  subtitle: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: colors.textMuted },
}));
