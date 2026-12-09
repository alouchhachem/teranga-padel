import { useTranslations } from 'use-intl';

import { PlayerMatchCard as Card } from '@/components/scores/player-match-card';
import { H2, LoadState, Muted, Screen, ScreenHeader } from '@/components/tournament/ui';
import { usePlayerMatches } from '@/lib/tournament-data';
/** « Mes matchs à valider » (minimal, avant la page joueur du lot 6). */
export default function MyMatchesScreen() {
  const t = useTranslations('playerMatches');
  const { data, loading, error, reload } = usePlayerMatches();
  const toValidate = (data ?? []).filter((m) => m.report && m.report.teamId !== m.myTeam && m.report.status === 'pending');
  const rest = (data ?? []).filter((m) => !toValidate.includes(m));
  return (
    <Screen>
      <ScreenHeader fallback="/profil" title={t('title')} />
      <Muted small>{t('intro')}</Muted>
      {!data ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <Muted>{t('empty')}</Muted>
      ) : (
        <>
          {toValidate.length > 0 && <H2>{t('toValidate', { count: toValidate.length })}</H2>}
          {toValidate.map((m) => (
            <Card key={m.matchId} match={m} onChanged={reload} />
          ))}
          <H2>{t('all')}</H2>
          {rest.map((m) => (
            <Card key={m.matchId} match={m} onChanged={reload} />
          ))}
        </>
      )}
    </Screen>
  );
}
