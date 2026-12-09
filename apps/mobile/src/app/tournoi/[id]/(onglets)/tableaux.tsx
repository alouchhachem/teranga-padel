import {
  drawKindLabel,
  drawPeriodLabel,
  estimateMatches,
  formatDateArrow,
  participantNoun,
  qualificationText,
  scoreFormatLabel,
} from '@tournois/core';
import { useRouter } from 'expo-router';
import { Share, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { Badge, LoadState, Muted, PillButton, ProgressBar, Screen, ScreenHeader } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { canEditTournament, shareableRegistrationUrl, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Tableaux du tournoi (maquette Tournoi-Tableaux). */
export default function DrawsScreen() {
  const router = useRouter();
  const styles = useStyles();
  const tr = useTranslations('draws.list');
  const shareT = useTranslations('registration.share');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);

  if (!t) {
    return (
      <Screen>
        <ScreenHeader fallback="/accueil" title={tr('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  const canEdit = canEditTournament(t.myRole);
  const openTeams = (drawId: string) => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]/equipes', params: { id, drawId } });
  const edit = (drawId: string) => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]', params: { id, drawId } });
  // Partage du lien public d'inscription (feuille de partage du téléphone).
  const share = (drawId: string) =>
    Share.share({ message: shareT('message', { url: shareableRegistrationUrl(t.publicSlug, drawId) }) }).catch(() => {});

  return (
    <Screen>
      <ScreenHeader onBack={() => router.navigate({ pathname: '/tournoi/[id]', params: { id } })} kicker={t.name} title={tr('title')} />
      {canEdit && <Button label={`+  ${tr('new')}`} onPress={() => router.push({ pathname: '/tournoi/[id]/tableau/nouveau', params: { id } })} />}
      {t.draws.length === 0 && (
        <View style={[styles.card, styles.dashed]}>
          <Muted>{tr('empty')}</Muted>
        </View>
      )}
      {t.draws.map((d) => {
        const empty = d.registeredTeams === 0;
        const shape = { teams: d.teamCount, pools: d.poolCount, qualified: d.qualifiedCount };
        const kind = d.kind === 'team' ? '' : ` · ${drawKindLabel(i18n, d.kind, 'short')}`;
        return (
          <View key={d.id} style={[styles.card, empty && styles.dashed]}>
            <View style={styles.top}>
              <View style={styles.flex}>
                <Text style={[styles.name, !empty && styles.accent]}>{d.name}</Text>
                <Text style={styles.meta}>
                  {drawPeriodLabel(i18n, d, t)} · {formatDateArrow(i18n.locale, d.startsOn, d.endsOn)}
                  {kind}
                </Text>
              </View>
              {empty ? <Badge label={tr('noTeam')} tone="warning" /> : <Badge label={tr('pointsPerWin', { count: d.pointsPerWin })} />}
            </View>
            {empty ? (
              <Text style={styles.body}>{tr('emptyText', { kind: d.kind, count: d.teamCount, pools: d.poolCount })}</Text>
            ) : (
              <>
                <View style={styles.stats}>
                  {[
                    { key: 'teams', value: `${d.registeredTeams}/${d.teamCount}`, label: participantNoun(i18n, d.kind, d.teamCount) },
                    { key: 'pools', value: String(d.poolCount), label: tr('pools', { count: d.poolCount }) },
                    { key: 'matches', value: String(estimateMatches(shape).total), label: tr('matches', { count: estimateMatches(shape).total }) },
                  ].map((s) => (
                    <View key={s.key} style={styles.stat}>
                      <Text style={styles.statValue}>{s.value}</Text>
                      <Text style={styles.statLabel} numberOfLines={1}>
                        {s.label}
                      </Text>
                    </View>
                  ))}
                </View>
                <View style={styles.progress}>
                  <View style={styles.between}>
                    <Text style={styles.body}>{tr('registrations')}</Text>
                    <Text style={styles.body}>
                      {d.registeredTeams} / {d.teamCount}
                    </Text>
                  </View>
                  <ProgressBar value={(d.registeredTeams / d.teamCount) * 100} label={tr('registrationsLabel', { draw: d.name })} />
                  <Text style={styles.meta}>
                    {qualificationText(i18n, shape)} ·{' '}
                    {tr('poolFormat', { format: d.formats.poules ? scoreFormatLabel(i18n, d.formats.poules, t.sport, false) : tr('formatToChoose') })}
                  </Text>
                </View>
              </>
            )}
            <View style={styles.actions}>
              <PillButton grow label={empty ? tr('addTeams', { kind: d.kind }) : tr('manageTeams')} onPress={() => openTeams(d.id)} />
              {canEdit &&
                (empty ? (
                  <PillButton
                    grow
                    label={tr('registrationLink')}
                    variant="outline"
                    onPress={() => (d.registrationLink ? share(d.id) : edit(d.id))}
                  />
                ) : (
                  <PillButton label={tr('edit')} variant="outline" onPress={() => edit(d.id)} />
                ))}
            </View>
            {!empty && (
              <PillButton
                label={tr('poolsAndMatches')}
                variant="outline"
                onPress={() => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]/poules', params: { id, drawId: d.id } })}
              />
            )}
            {d.pendingTeams > 0 && (
              <Text accessibilityRole="link" onPress={() => openTeams(d.id)} style={styles.warning}>
                {tr('pending', { count: d.pendingTeams })} →
              </Text>
            )}
            {canEdit && empty && (
              <Text accessibilityRole="link" onPress={() => edit(d.id)} style={styles.link}>
                {tr('editDraw')}
              </Text>
            )}
          </View>
        );
      })}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  card: { padding: 18, borderRadius: 24, backgroundColor: c.card, gap: 12 },
  dashed: { backgroundColor: 'transparent', borderWidth: 2, borderStyle: 'dashed', borderColor: c.fieldBorder },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  name: { fontFamily: fontFamily.display, fontSize: 26, lineHeight: 30, color: c.text },
  accent: { color: c.accent },
  meta: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  body: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 14, backgroundColor: c.background },
  statValue: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  statLabel: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  progress: { gap: 6 },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', gap: 8 },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  warning: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.warning },
}));
