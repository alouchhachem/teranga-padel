import {
  boardChampions,
  boardStandings,
  boardTeamName,
  formatScore,
  knockoutMatchLabel,
  matchSides,
  phaseLabel,
  poolLabel,
  qualificationRule,
  scoreFormatLabel,
  type BoardMatch,
  type DrawPhase,
  showsSetAndGameDiff,
  signedDiff as signed,
} from '@tournois/core';
import type { BoardContext } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { Badge, H2, LoadState, Muted, Screen, ScreenHeader } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { useBoard, useRouteParam } from '@/lib/tournament-data';
import { ShareButton } from '@/components/share/share-button';
import { createThemedStyles, fontFamily } from '@/theme';

/** Matchs d'un tableau : poules (rencontres et classement), phase finale remplie automatiquement, consolante, vainqueur. */
export default function DrawMatchesScreen() {
  const router = useRouter();
  const styles = useStyles();
  const tr = useTranslations('matches');
  const tShare = useTranslations('share');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const drawId = useRouteParam('drawId');
  const { data: board, loading, error, reload } = useBoard(id);
  const draw = board?.draws.find((d) => d.id === drawId);

  if (!board || !draw) {
    return (
      <Screen>
        <ScreenHeader fallback={{ pathname: '/tournoi/[id]/tableaux', params: { id } }} title={tr('title')} />
        <LoadState loading={loading} error={error ?? (board ? 'errors.data.drawNotFound' : null)} onRetry={reload} />
      </Screen>
    );
  }
  const sport = board.tournament.sport;
  const matches = board.matches.filter((m) => m.drawId === drawId);
  const pools = board.pools.filter((p) => p.drawId === drawId).sort((a, b) => a.position - b.position);
  const standings = boardStandings(board, drawId);
  const setsAndGames = showsSetAndGameDiff(board.tournament.sport);
  const champions = boardChampions(board).get(drawId);
  const rule = qualificationRule({ teams: draw.qualifiedCount, pools: Math.max(1, pools.length), qualified: draw.qualifiedCount });
  const unscheduled = matches.filter((m) => !m.courtId || m.day === null).length;
  const finished = matches.filter((m) => m.status === 'finished').length;
  const open = (m: BoardMatch) => router.push({ pathname: '/tournoi/[id]/match/[matchId]', params: { id, matchId: m.id } });
  const format = (phase: DrawPhase, bracket: 'main' | 'consolation' = 'main') => {
    const f = bracket === 'consolation' ? draw.consolationFormats[phase] : draw.formats[phase];
    return f ? scoreFormatLabel(i18n, f, sport, false) : undefined;
  };

  return (
    <Screen>
      <ScreenHeader fallback={{ pathname: '/tournoi/[id]/tableau/[drawId]/poules', params: { id, drawId } }} kicker={draw.name} title={tr('title')} />
      {matches.length === 0 ? (
        <View style={styles.card}>
          <Muted>{tr('notGenerated')}</Muted>
          <Button label={tr('generate')} onPress={() => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]/poules', params: { id, drawId } })} />
        </View>
      ) : (
        <>
          {!!champions?.champion && (
            <View style={styles.champion}>
              <Text style={styles.championKicker}>🏆 {tr('champion').toLocaleUpperCase(i18n.locale)}</Text>
              <Text style={styles.championName}>{boardTeamName(i18n, board, champions.champion)}</Text>
              {!!champions.consolation && <Text style={styles.championSmall}>{tr('consolationChampion', { team: boardTeamName(i18n, board, champions.consolation) })}</Text>}
              <ShareButton tournamentId={id} drawId={drawId} label={tShare('openPalmares')} onAccent />
            </View>
          )}
          <View style={styles.row}>
            <Badge label={tr('toSchedule', { count: unscheduled })} tone={unscheduled ? 'warning' : 'accent'} />
            <Badge label={tr('played', { done: finished, total: matches.length })} />
          </View>
          <H2 aside={format('poules')}>{phaseLabel(i18n, 'poules')}</H2>
          {pools.map((pool) => {
            const list = matches.filter((m) => m.poolId === pool.id);
            const s = standings.find((x) => x.pool.id === pool.id);
            return (
              <View key={pool.id} style={styles.list}>
                <View style={[styles.poolHead, styles.divider]}>
                  <Text style={styles.poolName}>{poolLabel(i18n, pool.position)}</Text>
                  <Text style={styles.small}>
                    {s?.complete ? tr('poolDone') : tr('poolProgress', { done: list.filter((m) => m.status === 'finished').length, total: list.length })}
                  </Text>
                </View>
                {s && s.rows.length > 0 && (
                  <View style={[styles.standing, styles.standingHead, styles.divider]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <Text style={[styles.rank, styles.headText]}>#</Text>
                    <Text style={[styles.team, styles.headText]}>{tr('team')}</Text>
                    <Text style={[styles.played, styles.headText]}>{tr('playedShort')}</Text>
                    {setsAndGames ? (
                      <>
                        <Text style={[styles.played, styles.headText]}>{tr('winsShort')}</Text>
                        <Text style={[styles.played, styles.headText]}>{tr('lossesShort')}</Text>
                        <Text style={[styles.cell, styles.headText]} numberOfLines={1}>
                          {tr('setDiffShort')}
                        </Text>
                        <Text style={[styles.cell, styles.headText]} numberOfLines={1}>
                          {tr('gameDiffShort')}
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text style={[styles.cell, styles.headText]} numberOfLines={1}>
                          {tr('diffShort')}
                        </Text>
                        <Text style={[styles.points, styles.headText]}>{tr('pointsShort')}</Text>
                      </>
                    )}
                  </View>
                )}
                {s?.rows.map((r) => (
                  <View key={r.teamId} style={[styles.standing, styles.divider]}>
                    <Text style={[styles.rank, r.rank <= rule.perPool && styles.accent]}>{r.rank}</Text>
                    <Text style={styles.team} numberOfLines={1}>
                      {boardTeamName(i18n, board, r.teamId)}
                    </Text>
                    <Text style={styles.played} accessibilityLabel={tr('playedTitle')}>
                      {r.played}
                    </Text>
                    {setsAndGames ? (
                      <>
                        <Text style={[styles.played, styles.strong]} accessibilityLabel={tr('winsTitle')}>
                          {r.wins}
                        </Text>
                        <Text style={styles.played} accessibilityLabel={tr('lossesTitle')}>
                          {r.losses}
                        </Text>
                        <Text style={styles.cell} accessibilityLabel={tr('setDiffTitle')}>
                          {signed(r.mainFor - r.mainAgainst)}
                        </Text>
                        <Text style={styles.cell} accessibilityLabel={tr('gameDiffTitle')}>
                          {signed(r.secondFor - r.secondAgainst)}
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text style={styles.cell} accessibilityLabel={tr('diffTitle')}>
                          {signed(r.mainFor - r.mainAgainst)}
                        </Text>
                        <Text style={styles.points}>{tr('pointsValue', { points: r.points })}</Text>
                      </>
                    )}
                  </View>
                ))}
                {list.map((m, i) => (
                  <Pressable key={m.id} accessibilityRole="button" onPress={() => open(m)} style={({ pressed }) => [styles.match, i < list.length - 1 && styles.divider, pressed && styles.pressed]}>
                    <Text style={styles.number}>{tr('number', { number: m.number })}</Text>
                    <MatchLine board={board} match={m} />
                  </Pressable>
                ))}
              </View>
            );
          })}
          <Bracket board={board} list={matches.filter((m) => !m.poolId && m.bracket === 'main')} title={tr('knockout')} hint={tr('placesHint')} onOpen={open} format={(p) => format(p)} />
          <Bracket
            board={board}
            list={matches.filter((m) => m.bracket === 'consolation')}
            title={i18n.t('core.consolation.title')}
            hint={i18n.t('core.consolation.mode', { mode: draw.consolation })}
            onOpen={open}
            format={(p) => format(p, 'consolation')}
          />
        </>
      )}
    </Screen>
  );
}

function MatchLine({ board, match }: { board: BoardContext; match: BoardMatch }) {
  const styles = useStyles();
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const done = match.status === 'finished';
  const score = done ? (match.finish === 'walkover' ? i18n.t('scores.status.walkover') : formatScore(i18n, match.score, board.tournament.sport)) : '–';
  return (
    <>
      <Text style={[styles.team, styles.right, done && match.winner === match.teamA && styles.accent]} numberOfLines={1}>
        {sides.a.text}
      </Text>
      <Text style={done ? styles.score : styles.vs}>{match.status === 'in_progress' ? i18n.t('scores.status.live') : score}</Text>
      <Text style={[styles.team, done && match.winner === match.teamB && styles.accent]} numberOfLines={1}>
        {sides.b.text}
      </Text>
    </>
  );
}

function Bracket({
  board,
  list,
  title,
  hint,
  onOpen,
  format,
}: {
  board: BoardContext;
  list: BoardMatch[];
  title: string;
  hint: string;
  onOpen: (m: BoardMatch) => void;
  format: (phase: DrawPhase) => string | undefined;
}) {
  const styles = useStyles();
  const tr = useTranslations('matches');
  const i18n = useCoreI18n();
  const phases = [...new Set(list.map((m) => m.phase))];
  if (!phases.length) return null;
  return (
    <>
      <H2 aside={hint}>{title}</H2>
      {phases.map((phase) => (
        <View key={phase} style={styles.phase}>
          <View style={styles.phaseHead}>
            <Text style={styles.phaseName}>{phaseLabel(i18n, phase)}</Text>
            {!!format(phase) && <Text style={styles.small}>{format(phase)}</Text>}
          </View>
          {list
            .filter((m) => m.phase === phase)
            .sort((a, b) => a.slot - b.slot)
            .map((m) => {
              const sides = matchSides(i18n, board, m);
              const done = m.status === 'finished';
              return (
                <Pressable key={m.id} accessibilityRole="button" onPress={() => onOpen(m)} style={({ pressed }) => [styles.ko, m.status === 'in_progress' && styles.koLive, pressed && styles.pressed]}>
                  <View style={styles.koHead}>
                    <Text style={styles.koLabel}>{knockoutMatchLabel(i18n, m.phase, m.slot)}</Text>
                    <Text style={styles.koLabel}>{tr('number', { number: m.number })}</Text>
                  </View>
                  {(
                    [
                      [sides.a, m.teamA],
                      [sides.b, m.teamB],
                    ] as const
                  ).map(([side, team], i) => (
                    <Text key={i} style={[styles.koTeam, side.place && styles.place, done && m.winner === team && styles.accent]} numberOfLines={1}>
                      {done && m.winner === team ? '✓ ' : ''}
                      {side.text}
                    </Text>
                  ))}
                  {done && <Text style={styles.score}>{m.finish === 'walkover' ? i18n.t('scores.status.walkover') : formatScore(i18n, m.score, board.tournament.sport)}</Text>}
                </Pressable>
              );
            })}
        </View>
      ))}
    </>
  );
}

const useStyles = createThemedStyles((c) => ({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  card: { padding: 16, borderRadius: 18, backgroundColor: c.card, gap: 12 },
  champion: { padding: 16, borderRadius: 18, backgroundColor: c.accent, gap: 2 },
  championKicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.onAccent },
  championName: { fontFamily: fontFamily.display, fontSize: 22, color: c.onAccent },
  championSmall: { fontFamily: fontFamily.body, fontSize: 13, color: c.onAccent },
  list: { borderRadius: 18, backgroundColor: c.card },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  pressed: { opacity: 0.75 },
  poolHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, paddingVertical: 12, paddingHorizontal: 16 },
  poolName: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  small: { flexShrink: 1, fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  standing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 16 },
  rank: { width: 18, fontFamily: fontFamily.display, fontSize: 14, color: c.text },
  cell: { width: 40, textAlign: 'center', fontFamily: fontFamily.body, fontSize: 13, color: c.text },
  played: { width: 20, textAlign: 'center', fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  standingHead: { paddingVertical: 6 },
  strong: { fontFamily: fontFamily.display, color: c.text },
  headText: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: c.textMuted },
  points: { width: 48, textAlign: 'right', fontFamily: fontFamily.display, fontSize: 13, color: c.text },
  accent: { color: c.accent },
  match: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 14 },
  number: { width: 34, fontFamily: fontFamily.display, fontSize: 11, color: c.textMuted },
  team: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  right: { textAlign: 'right' },
  vs: { fontFamily: fontFamily.body, fontSize: 11, color: c.textMuted },
  score: { fontFamily: fontFamily.display, fontSize: 12, color: c.text },
  phase: { gap: 8 },
  phaseHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  phaseName: { fontFamily: fontFamily.display, fontSize: 16, color: c.text },
  ko: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16, backgroundColor: c.card, gap: 2, borderWidth: 2, borderColor: 'transparent' },
  koLive: { borderColor: c.accent },
  koHead: { flexDirection: 'row', justifyContent: 'space-between' },
  koLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: c.textMuted },
  koTeam: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  place: { fontFamily: fontFamily.body, color: c.textMuted },
}));
