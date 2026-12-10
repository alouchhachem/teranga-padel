import { getClubTournaments, type ClubTournament } from '@tournois/supabase';
import { Redirect, useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { ClubHeader, ClubTournamentCard } from '@/components/club';
import { EmptyCard, EmptyText, PillButton, SectionTitle } from '@/components/dashboard';
import { LoadState } from '@/components/tournament/ui';
import { useMyClubs } from '@/lib/club';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Espace club, accueil : les tournois créés par le club (à venir et en cours, puis terminés). */
export default function ClubTournamentsScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('mobile.club');
  const paddingTop = useScreenTopPadding();
  const { clubs, club, loading: clubsLoading, error: clubsError, reload: reloadClubs } = useMyClubs();
  const { data, loading, error, reload } = useData(`club-tournois:${club?.id ?? ''}`, () =>
    club ? getClubTournaments(supabase, club.id) : Promise.resolve([] as ClubTournament[]),
  );

  // Plus membre d'aucun club : retour à l'espace joueur.
  if (!clubsLoading && !clubsError && clubs.length === 0) return <Redirect href="/accueil" />;

  const tournaments = data ?? [];
  const current = tournaments.filter((x) => x.registrationStatus !== 'closed_final');
  const past = tournaments.filter((x) => x.registrationStatus === 'closed_final');
  const create = () => router.push('/nouveau-tournoi?espace=club');

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop }]}>
      <ClubHeader club={club} />

      <View style={styles.welcome}>
        <Text style={styles.title} accessibilityRole="header">
          {t('tournamentsTitle')}
        </Text>
        {club && (
          <Text style={styles.subtitle}>
            {club.name}
            {club.city ? ` · ${club.city}` : ''}
          </Text>
        )}
      </View>

      {clubsLoading || clubsError ? (
        <LoadState loading={clubsLoading} error={clubsError} onRetry={reloadClubs} />
      ) : (loading || error) && tournaments.length === 0 ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : tournaments.length === 0 ? (
        <EmptyCard>
          <EmptyText>{t('empty')}</EmptyText>
          <PillButton label={t('createFirst')} onPress={create} />
        </EmptyCard>
      ) : (
        <>
          <SectionTitle title={t('current', { count: current.length })} action={{ label: t('create'), onPress: create }} />
          {current.length === 0 ? (
            <EmptyCard>
              <EmptyText>{t('currentEmpty')}</EmptyText>
            </EmptyCard>
          ) : (
            current.map((x) => <ClubTournamentCard key={x.id} tournament={x} />)
          )}
          {past.length > 0 && (
            <>
              <SectionTitle title={t('past', { count: past.length })} />
              {past.map((x) => (
                <ClubTournamentCard key={x.id} tournament={x} />
              ))}
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 40, gap: 14 },
  welcome: { gap: 4, marginTop: 6 },
  title: { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 34, color: colors.text },
  subtitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.textMuted },
}));
