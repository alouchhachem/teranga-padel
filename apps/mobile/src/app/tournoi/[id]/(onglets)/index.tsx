import {
  roleAccess,
  boardChampions,
  boardTeamName,
  boardTodo,
  conflictLabel,
  courtNow,
  matchSides,
  matchStage,
  matchTimeRange,
  minutesToTime,
  nowLocal,
  drawPeriodLabel,
  formatDateLong,
  formatDateRange,
  sportLabel,
  todayIso,
  tournamentDayIndex,
  freePlaces,
  waitlistTodo,
} from '@tournois/core';
import { getDataErrorMessage, publishTournament } from '@tournois/supabase';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { PlusIcon } from '@/components/icons';
import {
  Badge,
  Card,
  ErrorText,
  H2,
  LoadState,
  Muted,
  PillButton,
  ProgressBar,
  Screen,
  ScreenHeader,
  StatTile,
  WarningCard,
} from '@/components/tournament/ui';
import { useDisplayName } from '@/lib/auth';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useBoard, useMatchStats, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Tableau de bord du tournoi (maquette Tournoi-Dashboard) : terrains (match en cours, prochain match),
 * avancement et vainqueurs des tableaux, « À traiter » (conflits, scores manquants ou contestés, inscriptions…).
 */
export default function TournamentDashboardScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const tr = useTranslations('tournament.dashboard');
  const wt = useTranslations('waitlist.todo');
  const publishT = useTranslations('tournament.publish');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const matchStats = useMatchStats(id);
  const boardData = useBoard(id);
  const displayName = useDisplayName();
  const [confirming, setConfirming] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  if (!t) {
    return (
      <Screen>
        <ScreenHeader fallback="/accueil" title={i18n.t('tournament.fallbackName')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }

  // Arbitre : pas de tableau de bord, seulement Matchs & scores et le planning.
  if (!roleAccess(t.myRole).fullMenu) return <Redirect href={{ pathname: '/tournoi/[id]/matchs', params: { id } }} />;
  const firstName = (t.myName ?? displayName).split(/\s+/)[0] || displayName;
  const canEdit = canEditTournament(t.myRole);
  const today = todayIso();
  const dayIndex = tournamentDayIndex(t.startsOn, t.endsOn, today);
  const registered = t.draws.reduce((sum, d) => sum + d.registeredTeams, 0);
  const planned = t.draws.reduce((sum, d) => sum + d.teamCount, 0);
  const emptyDraws = t.draws.filter((d) => d.registeredTeams === 0 && d.pendingTeams === 0);
  const pendingDraws = t.draws.filter((d) => d.pendingTeams > 0);
  // Liste d'attente qui ne monte pas toute seule alors que des places sont libres.
  const waitlistCounts = (d: (typeof t.draws)[number]) => ({
    teamCount: d.teamCount,
    confirmed: d.registeredTeams,
    reserved: d.reservedTeams,
    waitlisted: d.waitlistedTeams,
    generated: d.generated,
    autoAccept: d.waitlistAutoAccept,
  });
  const waitlistDraws = t.draws.filter((d) => waitlistTodo(waitlistCounts(d)) > 0);
  const stats = matchStats.data ?? {};
  const scheduledDraws = t.draws.filter((d) => (stats[d.id]?.unscheduled ?? 0) > 0);
  const unscheduled = scheduledDraws.reduce((sum, d) => sum + stats[d.id].unscheduled, 0);
  const board = boardData.data;
  const now = nowLocal();
  const todoItems = board ? boardTodo(board, now) : [];
  const courtsNow = board ? courtNow(board, now) : new Map();
  const champions = board ? boardChampions(board) : new Map();
  const otherTime = (oid: string) => {
    const m = board?.matches.find((x) => x.id === oid);
    const r = board && m ? matchTimeRange(board, m) : null;
    return board && m && r ? { court: board.courts.find((c) => c.id === m.courtId)?.name ?? '', start: r.start, end: r.end, number: m.number } : null;
  };
  const openMatch = (matchId: string) => router.push({ pathname: '/tournoi/[id]/match/[matchId]', params: { id, matchId } });
  const todo = emptyDraws.length + pendingDraws.length + waitlistDraws.length + (unscheduled > 0 ? 1 : 0) + (t.draws.length ? 0 : 1) + todoItems.length;
  const go = {
    newDraw: () => router.push({ pathname: '/tournoi/[id]/tableau/nouveau', params: { id } }),
    teams: (drawId: string) => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]/equipes', params: { id, drawId } }),
    draws: () => router.navigate({ pathname: '/tournoi/[id]/tableaux', params: { id } }),
    settings: () => router.push({ pathname: '/tournoi/[id]/parametres', params: { id } }),
  };

  const publish = async () => {
    setPublishing(true);
    setPublishError(null);
    try {
      await publishTournament(supabase, id);
      setConfirming(false);
      await reload();
    } catch (e) {
      setPublishError(getDataErrorMessage(e));
    } finally {
      setPublishing(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader
        fallback="/accueil"
        kicker={`${sportLabel(i18n, t.sport)} · ${t.city}`}
        title={t.name}
        right={t.status === 'draft' ? <Badge label={tr('draft')} tone="warning" /> : <Badge label={tr('published')} tone="accent" />}
      />

      <View>
        <Text style={styles.date}>
          {dayIndex
            ? `${formatDateLong(i18n.locale, today)} · ${i18n.t('core.dates.dayOf', { day: dayIndex.day, total: dayIndex.total })}`
            : formatDateRange(i18n, t.startsOn, t.endsOn)}
        </Text>
        <Text style={styles.hello}>{tr.rich('hello', { name: firstName, accent: (chunks) => <Text style={styles.accent}>{chunks}</Text> })}</Text>
      </View>

      {t.status === 'draft' && canEdit && (
        <Card style={styles.publishCard}>
          <Text style={styles.publishTitle}>{tr('draftTitle')}</Text>
          <Muted small>{tr('draftText', { visibility: t.visibility })}</Muted>
          {confirming ? (
            <>
              <Muted small>{t.visibility === 'public' ? publishT('confirmPublic') : publishT('confirmPrivate')}</Muted>
              <View style={styles.row}>
                <PillButton label={publishing ? publishT('publishing') : publishT('confirm')} onPress={publish} disabled={publishing} />
                <PillButton label={publishT('cancel')} variant="outline" onPress={() => setConfirming(false)} disabled={publishing} />
              </View>
            </>
          ) : (
            <View style={styles.row}>
              <PillButton label={publishT('publish')} onPress={() => setConfirming(true)} />
            </View>
          )}
          <ErrorText message={publishError} />
        </Card>
      )}

      {canEdit && (
        <View style={styles.row}>
          <PillButton label={tr('newDraw')} icon={<PlusIcon size={18} color={colors.onAccent} />} onPress={go.newDraw} />
          <PillButton label={tr('settings')} variant="outline" onPress={go.settings} />
        </View>
      )}

      <View style={styles.grid}>
        <StatTile
          label={tr('statDraws')}
          value={t.draws.length}
          hint={t.draws.length ? tr('statDrawsEmpty', { count: emptyDraws.length }) : tr('statDrawsNone')}
        />
        <StatTile label={tr('statTeams')} value={registered} accent hint={planned ? tr('statTeamsPlanned', { count: planned }) : tr('statTeamsNone')} />
        <StatTile label={tr('statCourts')} value={t.courts.length} hint={t.courts.map((c) => c.name).join(', ')} />
        <StatTile label={tr('statDays')} value={t.days.length} hint={formatDateRange(i18n, t.startsOn, t.endsOn, false)} />
      </View>

      <H2 aside={tr('courtCount', { count: t.courts.length })}>{tr('courts')}</H2>
      <View style={styles.grid}>
        {t.courts.map((court) => {
          const c = courtsNow.get(court.id);
          const current = c?.current ?? null;
          const next = c?.next ?? null;
          const live = current?.status === 'in_progress';
          const sides = board && current ? matchSides(i18n, board, current) : null;
          return (
            <Pressable key={court.id} disabled={!current} onPress={() => current && openMatch(current.id)} style={[styles.court, live && styles.courtLive]}>
              <View style={styles.courtHead}>
                <Text style={[styles.courtName, live && styles.onAccent]} numberOfLines={1}>
                  {board?.courts.find((x) => x.id === court.id)?.name ?? court.name}
                </Text>
                <Text style={[styles.free, live && styles.onAccent]}>
                  {(live ? tr('courtLive') : current ? tr('courtScheduled') : tr('courtFree')).toLocaleUpperCase(i18n.locale)}
                </Text>
              </View>
              <Text style={[styles.small, live && styles.onAccent]} numberOfLines={2}>
                {sides
                  ? `${sides.a.text} – ${sides.b.text}`
                  : next && next.start !== null
                    ? tr('courtNext', { time: minutesToTime(next.start), day: next.day === now.day ? 'today' : 'later' })
                    : tr('courtNoMatch')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <H2 action={{ label: tr('manage'), onPress: go.draws }}>{tr('progress')}</H2>
      {t.draws.length === 0 ? (
        <Card style={styles.pad}>
          <Muted>{tr('noDraws')}</Muted>
        </Card>
      ) : (
        <Card>
          {t.draws.map((d, i) => {
            const pct = d.teamCount ? Math.round((d.registeredTeams / d.teamCount) * 100) : 0;
            return (
              <Pressable
                key={d.id}
                accessibilityRole="button"
                accessibilityLabel={tr('drawA11y', { draw: d.name, registered: d.registeredTeams, count: d.teamCount })}
                onPress={() => go.teams(d.id)}
                style={[styles.drawRow, i < t.draws.length - 1 && styles.divider]}>
                <View style={styles.between}>
                  <Text style={styles.drawName}>{d.name}</Text>
                  <Text style={[styles.pct, !d.registeredTeams && styles.mutedText]}>
                    {d.registeredTeams ? i18n.t('tournament.percent', { value: pct / 100 }) : '—'}
                  </Text>
                </View>
                <ProgressBar value={pct} label={tr('progressLabel', { draw: d.name })} />
                <View style={styles.between}>
                  <Text style={[styles.small, styles.flex]}>
                    {drawPeriodLabel(i18n, d, t)} · {tr('drawLine', { kind: d.kind, registered: d.registeredTeams, count: d.teamCount, pools: d.poolCount })}
                  </Text>
                  <Text style={d.registeredTeams >= d.teamCount ? styles.done : styles.link}>
                    {board && champions.get(d.id)?.champion
                      ? `🏆 ${boardTeamName(i18n, board, champions.get(d.id)!.champion)}`
                      : d.registeredTeams >= d.teamCount
                        ? tr('drawFull')
                        : d.registeredTeams
                          ? tr('drawRegistrations')
                          : tr('drawAddTeams')}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </Card>
      )}

      <View style={styles.between}>
        <H2>{tr('todo')}</H2>
        {todo > 0 && <Badge label={tr('todoCount', { count: todo })} tone="warning" />}
      </View>
      {t.draws.length === 0 && (
        <WarningCard
          title={tr('noDrawTitle')}
          text={tr('noDrawText')}
          action={canEdit ? { label: tr('noDrawAction'), onPress: go.newDraw } : undefined}
        />
      )}
      {pendingDraws.map((d) => (
        <WarningCard
          key={`p-${d.id}`}
          title={tr('pendingTitle', { draw: d.name, count: d.pendingTeams })}
          text={tr('pendingText', { kind: d.kind, registered: d.registeredTeams, count: d.teamCount })}
          action={{ label: tr('pendingAction'), onPress: () => go.teams(d.id) }}
        />
      ))}
      {waitlistDraws.map((d) => (
        <WarningCard
          key={`w-${d.id}`}
          title={wt('title', { draw: d.name, count: d.waitlistedTeams })}
          text={wt('text', { free: freePlaces(waitlistCounts(d)) })}
          action={{ label: wt('action'), onPress: () => go.teams(d.id) }}
        />
      ))}
      {board &&
        todoItems.map((item) => {
          const m = item.match;
          const sides = matchSides(i18n, board, m);
          const draw = board.draws.find((x) => x.id === m.drawId);
          const label = `${draw?.name ?? ''} · ${matchStage(i18n, board, m)} · ${sides.a.text} – ${sides.b.text}`;
          if (item.type === 'conflict')
            return (
              <WarningCard
                key={`c-${m.id}`}
                title={tr('conflictTitle', { number: m.number })}
                text={`${label} — ${item.conflicts.map((c) => conflictLabel(i18n, c, { other: otherTime, teamName: (tid) => boardTeamName(i18n, board, tid) })).join(' ')}`}
                action={canEdit ? { label: tr('conflictAction'), onPress: () => router.navigate({ pathname: '/tournoi/[id]/planning', params: { id, match: m.id } }) } : undefined}
              />
            );
          if (item.type === 'report')
            return (
              <WarningCard
                key={`r-${m.id}`}
                title={tr(item.report.status === 'disputed' ? 'reportDisputedTitle' : 'reportPendingTitle', { number: m.number })}
                text={label}
                action={{ label: tr('reportAction'), onPress: () => openMatch(m.id) }}
              />
            );
          return <WarningCard key={`s-${m.id}`} title={tr('missingScoreTitle', { number: m.number })} text={label} action={{ label: tr('missingScoreAction'), onPress: () => openMatch(m.id) }} />;
        })}
      {unscheduled > 0 && (
        <WarningCard
          title={tr('unscheduledTitle', { count: unscheduled })}
          text={tr('unscheduledText', {
            list: scheduledDraws.map((d) => tr('unscheduledItem', { draw: d.name, count: stats[d.id].unscheduled })).join(' · '),
          })}
          action={canEdit ? { label: tr('unscheduledAction'), onPress: () => router.navigate({ pathname: '/tournoi/[id]/planning', params: { id } }) } : undefined}
        />
      )}
      {emptyDraws.map((d) => (
        <WarningCard
          key={d.id}
          title={tr('emptyTitle', { draw: d.name })}
          text={tr('emptyText', { kind: d.kind, count: d.teamCount, pools: d.poolCount })}
          action={canEdit ? { label: tr('emptyAction'), onPress: () => go.teams(d.id) } : undefined}
        />
      ))}
      {todo === 0 && (
        <Card style={styles.pad}>
          <Muted>{tr('todoNone')}</Muted>
        </Card>
      )}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  date: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  hello: { fontFamily: fontFamily.display, fontSize: 30, lineHeight: 36, color: c.text },
  accent: { color: c.accent },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  publishCard: { padding: 16, gap: 10 },
  publishTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  court: { flexBasis: '47%', flexGrow: 1, padding: 12, borderRadius: 16, backgroundColor: c.card, gap: 4 },
  courtLive: { backgroundColor: c.accent },
  onAccent: { color: c.onAccent },
  courtHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 },
  courtName: { flexShrink: 1, fontFamily: fontFamily.display, fontSize: 15, color: c.text },
  free: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: c.textMuted },
  small: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  pad: { padding: 16 },
  drawRow: { gap: 6, paddingVertical: 14, paddingHorizontal: 16 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  drawName: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  pct: { fontFamily: fontFamily.display, fontSize: 15, color: c.accent },
  mutedText: { color: c.textMuted },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.accent },
  done: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text },
}));
