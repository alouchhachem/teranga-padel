import { initialDrawValues } from '@tournois/core';
import { useTranslations } from 'use-intl';

import { DrawForm } from '@/components/tournament/draw-form';
import { LoadState, Screen, ScreenHeader } from '@/components/tournament/ui';
import { useRouteParam, useTournament } from '@/lib/tournament-data';

/** Nouveau tableau. */
export default function NewDrawScreen() {
  const tr = useTranslations('draws.form');
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  if (!t) {
    return (
      <Screen>
        <ScreenHeader icon="close" title={tr('newTitle')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  const tournament = { id: t.id, name: t.name, sport: t.sport, startsOn: t.startsOn, endsOn: t.endsOn, courtCount: t.courts.length };
  return <DrawForm key={t.id} tournament={tournament} drawId={null} initial={initialDrawValues(tournament)} />;
}
