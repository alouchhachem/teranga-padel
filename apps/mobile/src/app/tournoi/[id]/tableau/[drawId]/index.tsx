import { drawValuesFrom } from '@tournois/core';
import { getDraw } from '@tournois/supabase';
import { useTranslations } from 'use-intl';

import { DrawForm } from '@/components/tournament/draw-form';
import { LoadState, Screen, ScreenHeader } from '@/components/tournament/ui';
import { supabase } from '@/lib/supabase';
import { useRouteParam } from '@/lib/tournament-data';
import { useData } from '@/lib/use-data';

/** Modifier un tableau. */
export default function EditDrawScreen() {
  const tr = useTranslations('draws.form');
  const drawId = useRouteParam('drawId');
  const { data: d, loading, error, reload } = useData(`modifier:${drawId}`, async () => {
    const draw = await getDraw(supabase, drawId);
    if (!draw) throw { code: 'P0002' };
    return draw;
  });
  if (!d) {
    return (
      <Screen>
        <ScreenHeader icon="close" title={tr('editTitle')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  const t = d.tournament;
  const initial = drawValuesFrom(
    {
      name: d.name,
      kind: d.kind,
      startsOn: d.startsOn,
      endsOn: d.endsOn,
      teamCount: d.teamCount,
      poolCount: d.poolCount,
      qualifiedCount: d.qualifiedCount,
      pointsWin: d.pointsPerWin,
      pointsDraw: d.pointsPerDraw,
      pointsLoss: d.pointsPerLoss,
      matchMinutes: d.matchMinutes,
      marginMinutes: d.matchMarginMinutes,
      goldenPoint: d.goldenPoint,
      standing: d.standing,
      registrationLink: d.registrationLink,
      formats: d.formats,
    },
    t.sport,
  );
  return (
    <DrawForm
      key={d.id}
      tournament={{ id: t.id, name: t.name, sport: t.sport, startsOn: t.startsOn, endsOn: t.endsOn, courtCount: t.courtCount }}
      drawId={d.id}
      initial={initial}
      registeredTeams={d.registeredTeams}
    />
  );
}
