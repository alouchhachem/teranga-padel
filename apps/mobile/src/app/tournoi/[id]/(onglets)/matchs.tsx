import {
  boardLiveState,
  liveScoreText,
  withLiveStatuses,
  canScore,
  dayMatches,
  dayProgress,
  defaultPlanningDay,
  drawColor,
  formatDateLong,
  formatScore,
  matchFilterOf,
  matchMatchesQuery,
  matchSides,
  matchStage,
  minutesToTime,
  nowLocal,
  unscheduledMatches,
  withAlpha,
  type BoardMatch,
  type LiveEntry,
  type MatchFilter,
  type TournamentBoard,
} from '@tournois/core';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { webNoOutline } from '@/components/form';
import { SearchIcon } from '@/components/icons';
import { StartMatchButton } from '@/components/tournament/start-match-button';
import { CallTeamsButton } from '@/components/calls/call-teams-button';
import { LoadState, Screen, ScreenHeader } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { useLiveScores } from '@/lib/live';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useBoard, useRouteParam } from '@/lib/tournament-data';
import { ShareButton } from '@/components/share/share-button';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** Abréviation d'un terrain (« Court 4 » → « C4 »). */
function courtShort(name: string): string {
  const digits = name.match(/\d+/)?.[0];
  if (digits) return `${name.trim().charAt(0).toUpperCase()}${digits}`;
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? words.map((w) => w.charAt(0).toUpperCase()).join('').slice(0, 3) : name.trim().slice(0, 3);
}

/** Matchs & scores (maquette Matchs-Liste) : matchs du jour, filtres, recherche, choix Score final / LIVE. */
export default function MatchesScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const tr = useTranslations('scores.list');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const { data: loaded, loading, error, reload } = useBoard(id);
  // Direct (lot 5) : statut et score en direct des matchs, en temps réel.
  const { scores } = useLiveScores(loaded ? id : null);
  const board = useMemo(() => (loaded ? withLiveStatuses(loaded, scores?.live) : null), [loaded, scores]);
  const [day, setDay] = useState<string | null>(null);
  const [filter, setFilter] = useState<MatchFilter>('all');
  const [query, setQuery] = useState('');
  const [openId, setOpen] = useState<string | null>(null);

  if (!board) {
    return (
      <Screen>
        <ScreenHeader onBack={() => router.navigate({ pathname: '/tournoi/[id]', params: { id } })} title={tr('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  const open = openId ? (board.matches.find((m) => m.id === openId) ?? null) : null;
  const days = board.days.map((d) => d.day);
  const current = day ?? defaultPlanningDay(days, nowLocal().day);
  const { matches, counts } = current ? dayMatches(board, current) : { matches: [], counts: { all: 0, live: 0, upcoming: 0, finished: 0 } };
  const visible = matches.filter((m) => (filter === 'all' || matchFilterOf(m) === filter) && matchMatchesQuery(board, m, query));
  const unscheduled = unscheduledMatches(board).filter((m) => matchMatchesQuery(board, m, query));
  const index = current ? days.indexOf(current) : -1;
  const courtName = (cid: string | null) => board.courts.find((c) => c.id === cid)?.name ?? '';
  const headers = visible.map((m, i) => {
    const prev = visible[i - 1];
    const key = (x: BoardMatch) => (x.status === 'in_progress' ? 'live' : String(x.start));
    return m.status !== 'in_progress' && m.start !== null && (!prev || key(prev) !== key(m)) ? minutesToTime(m.start) : null;
  });

  return (
    <Screen>
      <ScreenHeader onBack={() => router.navigate({ pathname: '/tournoi/[id]', params: { id } })} kicker={board.tournament.name} title={tr('title')} />
      <Text style={styles.muted}>{tr('subtitle')}</Text>
      <View style={styles.dayRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('previousDay')} disabled={index <= 0} onPress={() => setDay(days[index - 1])} style={[styles.round, index <= 0 && styles.faded]}>
          <Text style={styles.roundText}>←</Text>
        </Pressable>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          style={styles.flex}>
          {days.slice(Math.max(0, Math.min(index - 2, days.length - 5)), Math.max(0, Math.min(index - 2, days.length - 5)) + 5).map((d) => {
            const p = dayProgress(board, d);
            const selected = d === current;
            const label = formatDateLong(i18n.locale, d);
            return (
              <Pressable
                key={d}
                role="tab"
                aria-selected={selected}
                accessibilityLabel={`${label} · ${tr('progress', { done: p.done, total: p.total })}`}
                onPress={() => setDay(d)}
                style={[styles.dayChip, selected && styles.dayChipOn]}>
                <Text style={[styles.dayChipTop, selected && styles.onAccent]}>{dayShort(i18n.locale, d)}</Text>
                <Text style={[styles.dayChipBottom, selected && styles.onAccent]}>
                  {p.done}/{p.total}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr('nextDay')}
          disabled={index < 0 || index >= days.length - 1}
          onPress={() => setDay(days[index + 1])}
          style={[styles.round, (index < 0 || index >= days.length - 1) && styles.faded]}>
          <Text style={styles.roundText}>→</Text>
        </Pressable>
      </View>
      {!!current && <Text style={styles.h2}>{formatDateLong(i18n.locale, current)}</Text>}
      <View style={styles.search}>
        <SearchIcon size={20} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          accessibilityLabel={tr('search')}
          placeholder={tr('searchPlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[styles.searchInput, webNoOutline]}
        />
      </View>
      <View style={styles.filters} role="radiogroup" aria-label={tr('filter')}>
        {(['all', 'live', 'upcoming', 'finished'] as const).map((f) => (
          <Pressable key={f} role="radio" aria-checked={filter === f} onPress={() => setFilter(f)} style={[styles.filter, filter === f && styles.filterOn]}>
            <Text style={[styles.filterText, filter === f && styles.onAccent]}>{tr(`filters.${f}`, { count: counts[f] })}</Text>
          </Pressable>
        ))}
      </View>
      {visible.length === 0 && (
        <View style={styles.card}>
          <Text style={styles.muted}>{matches.length ? tr('noneFiltered') : tr('noneToday')}</Text>
        </View>
      )}
      {visible.map((m, i) => {
        const header = headers[i];
        return (
          <View key={m.id} style={styles.group}>
            {!!header && <Text style={styles.time}>{header}</Text>}
            <MatchRow board={board} match={m} court={courtName(m.courtId)} liveScores={scores?.live} onPress={() => setOpen(m.id)} />
          </View>
        );
      })}
      {unscheduled.length > 0 && (
        <>
          <View style={styles.h2Row}>
            <Text style={styles.h2}>{tr('unscheduled')}</Text>
            <Text style={styles.muted}>{tr('unscheduledCount', { count: unscheduled.length })}</Text>
          </View>
          {unscheduled.map((m) => (
            <MatchRow key={m.id} board={board} match={m} court="" liveScores={scores?.live} onPress={() => setOpen(m.id)} />
          ))}
        </>
      )}
      {open && loaded && (
        <MatchChoice
          board={board}
          match={open}
          canPlan={canEditTournament(loaded.myRole)}
          canEnterScores={!!loaded.myRole}
          onClose={() => setOpen(null)}
          onChanged={reload}
        />
      )}
    </Screen>
  );
}

function dayShort(locale: string, iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(d).replace('.', '').slice(0, 2);
  return `${weekday.toLocaleUpperCase(locale)} ${d.getUTCDate()}`;
}

function MatchRow({ board, match, court, liveScores, onPress }: { board: TournamentBoard; match: BoardMatch; court: string; liveScores?: Record<string, LiveEntry>; onPress: () => void }) {
  const styles = useStyles();
  const tr = useTranslations('scores.list');
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const live = match.status === 'in_progress';
  const done = match.status === 'finished';
  const liveState = live ? boardLiveState(board, match, liveScores) : null;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.match, live && styles.matchLive, pressed && styles.pressed]}>
      <View style={[styles.court, court ? { backgroundColor: drawColor(board, match.drawId) } : styles.courtNone]}>
        <Text style={[styles.courtText, !court && styles.courtTextNone]}>{court ? courtShort(court) : '—'}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={[styles.team, sides.a.place && styles.place, done && match.winner === match.teamA && styles.winner]} numberOfLines={1}>
          {sides.a.text}
        </Text>
        <Text style={[styles.team, sides.b.place && styles.place, done && match.winner === match.teamB && styles.winner]} numberOfLines={1}>
          {sides.b.text}
        </Text>
        <Text style={styles.meta} numberOfLines={2}>
          {/* Nom complet du terrain (la pastille n'en montre que l'abréviation ; « Court Teranga Sport ») */}
          {[court || null, draw?.name, matchStage(i18n, board, match)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={styles.right}>
        <StatusBadge match={match} />
        {done ? (
          <Text style={styles.score}>{match.finish === 'walkover' ? tr('walkover') : formatScore(i18n, match.score, board.tournament.sport)}</Text>
        ) : live ? (
          liveState?.started ? (
            <Text style={styles.score}>{liveScoreText(i18n, liveState, board.tournament.sport)}</Text>
          ) : (
            <Text style={styles.meta}>{tr('noScoreYet')}</Text>
          )
        ) : match.report ? (
          <Text style={styles.report}>{tr(match.report.status === 'disputed' ? 'reportDisputed' : 'reportPending')}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function StatusBadge({ match }: { match: Pick<BoardMatch, 'status' | 'finish'> }) {
  const styles = useStyles();
  const t = useTranslations('scores.status');
  const key = match.status === 'in_progress' ? 'live' : match.status === 'finished' ? (match.finish === 'walkover' ? 'walkover' : match.finish === 'retired' ? 'retired' : 'finished') : 'upcoming';
  return (
    <View style={[styles.badge, key === 'live' && styles.badgeLive]}>
      <Text style={[styles.badgeText, key === 'live' && styles.badgeLiveText]}>{t(key).toLocaleUpperCase()}</Text>
    </View>
  );
}

/** Feuille « Score final » / « LIVE scoring » (maquette Match-Choix). */
function MatchChoice({
  board,
  match,
  canPlan,
  canEnterScores,
  onClose,
  onChanged,
}: {
  board: TournamentBoard;
  match: BoardMatch;
  canPlan: boolean;
  canEnterScores: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations('scores.choice');
  const status = useTranslations('scores.status');
  const tShare = useTranslations('share');
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  const ready = canScore(match);
  const ta = useTranslations('staff.author');
  // Visuels à partager : réservés aux comptes (écran /partager).
  const { anonymous } = useAuth();
  // « Score saisi par Marc » / « Dernier point saisi par Marc » (équipe d'organisation, relu à l'ouverture).
  const [author, setAuthor] = useState<{ scoreBy: string | null; liveBy: string | null } | null>(null);
  useEffect(() => {
    if (!canEnterScores) return;
    let cancelled = false;
    supabase
      .from('match_authors')
      .select('score_by, live_by')
      .eq('match_id', match.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data) setAuthor({ scoreBy: data.score_by, liveBy: data.live_by });
      });
    return () => {
      cancelled = true;
    };
  }, [match.id, match.status, canEnterScores]);
  const authorText =
    match.status === 'finished' && author?.scoreBy
      ? ta('score', { name: author.scoreBy })
      : match.status === 'in_progress' && author?.liveBy
        ? ta('live', { name: author.liveBy })
        : null;
  const kicker = [court, draw?.name, matchStage(i18n, board, match), status(match.status === 'in_progress' ? 'live' : match.status === 'finished' ? 'finished' : 'upcoming')]
    .filter(Boolean)
    .join(' · ')
    .toLocaleUpperCase(i18n.locale);
  const go = (pathname: '/tournoi/[id]/match/[matchId]' | '/tournoi/[id]/live/[matchId]' | '/tournoi/[id]/planning', params: Record<string, string>) => {
    onClose();
    router.push({ pathname, params: { id: board.tournament.id, ...params } } as never);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('close')}>
        <Pressable style={styles.sheet} onPress={() => {}} role="dialog" aria-label={t('title')}>
          <ScrollView contentContainerStyle={styles.sheetContent}>
          <View style={styles.grip} />
          <Text style={styles.kicker}>{kicker}</Text>
          <Text style={[styles.sheetTeam, sides.a.place && styles.place]}>{sides.a.text}</Text>
          <Text style={styles.meta}>{t('versus')}</Text>
          <Text style={[styles.sheetTeam, sides.b.place && styles.place]}>{sides.b.text}</Text>
          {match.status === 'finished' && (
            <Text style={styles.done}>{match.finish === 'walkover' ? t('walkoverDone') : formatScore(i18n, match.score, board.tournament.sport)}</Text>
          )}
          {authorText && <Text style={styles.meta}>✍️ {authorText}</Text>}
          {match.status === 'finished' && ready && !anonymous && <ShareButton tournamentId={board.tournament.id} matchId={match.id} label={tShare('openResult')} onBeforeOpen={onClose} />}
          {!ready && <Text style={styles.warnBox}>{t('teamsUnknown')}</Text>}
          {canEnterScores && ready && (
            <>
              <CallTeamsButton matchId={match.id} court={court ?? null} status={match.status} />
              <StartMatchButton
                matchId={match.id}
                status={match.status}
                onChanged={() => {
                  onChanged();
                  onClose();
                }}
              />
              <Pressable accessibilityRole="button" onPress={() => go('/tournoi/[id]/match/[matchId]', { matchId: match.id })} style={styles.option}>
                <View style={styles.optionIcon}>
                  <Text style={styles.optionIconText}>✓</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.optionTitle}>{match.status === 'finished' ? t('correct') : t('final')}</Text>
                  <Text style={styles.meta}>{t('finalHint')}</Text>
                </View>
                <Text style={styles.meta}>›</Text>
              </Pressable>
              {match.status !== 'finished' && (
                <Pressable accessibilityRole="button" onPress={() => go('/tournoi/[id]/live/[matchId]', { matchId: match.id })} style={[styles.option, styles.optionLive]}>
                  <View style={[styles.optionIcon, styles.optionIconLive]}>
                    <Text style={[styles.optionIconText, styles.optionLiveText]}>((•))</Text>
                  </View>
                  <View style={styles.flex}>
                    <Text style={[styles.optionTitle, styles.optionLiveText]}>{(match.status === 'in_progress' ? t('liveResume') : t('live')).toLocaleUpperCase(i18n.locale)}</Text>
                    <Text style={[styles.meta, styles.optionLiveText]}>{t('liveHint')}</Text>
                  </View>
                  <Text style={[styles.meta, styles.optionLiveText]}>›</Text>
                </Pressable>
              )}
              <View style={styles.row2}>
                {match.status !== 'finished' && (
                  <Pressable accessibilityRole="button" onPress={() => go('/tournoi/[id]/match/[matchId]', { matchId: match.id, fin: 'walkover' })} style={styles.small}>
                    <Text style={styles.smallText}>{t('walkover')}</Text>
                  </Pressable>
                )}
                {canPlan && (
                  <Pressable accessibilityRole="button" onPress={() => go('/tournoi/[id]/planning', { match: match.id })} style={styles.small}>
                    <Text style={styles.smallText}>{match.courtId ? t('changeCourt') : t('schedule')}</Text>
                  </Pressable>
                )}
              </View>
            </>
          )}
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.cancel}>
            <Text style={styles.smallText}>{t('cancel')}</Text>
          </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  muted: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  faded: { opacity: 0.35 },
  pressed: { opacity: 0.8 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
  roundText: { fontSize: 18, color: c.text },
  chips: { gap: 8, paddingVertical: 2 },
  dayChip: { minWidth: 56, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 14, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center' },
  dayChipOn: { backgroundColor: c.accent, borderColor: c.accent },
  dayChipTop: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text },
  dayChipBottom: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  onAccent: { color: c.onAccent },
  h2: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  h2Row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 16, borderRadius: 24, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card },
  searchInput: { flex: 1, fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filter: { minHeight: 40, paddingHorizontal: 13, borderRadius: 20, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  filterOn: { backgroundColor: c.accent, borderColor: c.accent },
  filterText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  card: { padding: 16, borderRadius: 18, backgroundColor: c.card },
  group: { gap: 8 },
  time: { fontFamily: fontFamily.display, fontSize: 17, color: c.accent },
  match: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: c.card, borderWidth: 2, borderColor: 'transparent' },
  matchLive: { borderColor: c.accent },
  court: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  courtNone: { borderWidth: 1, borderStyle: 'dashed', borderColor: c.border },
  courtText: { fontFamily: fontFamily.display, fontSize: 14, color: '#FFFFFF' },
  courtTextNone: { color: c.textMuted },
  team: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  place: { fontFamily: fontFamily.body, color: c.textMuted },
  winner: { color: c.accent },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  right: { alignItems: 'flex-end', gap: 4, maxWidth: 110 },
  score: { fontFamily: fontFamily.display, fontSize: 14, color: c.accent, textAlign: 'right' },
  report: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: c.warning, textAlign: 'right' },
  badge: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10, backgroundColor: withAlpha(c.text, 0.07) },
  badgeLive: { backgroundColor: withAlpha(c.danger, 0.12) },
  badgeText: { fontFamily: fontFamily.bodySemiBold, fontSize: 10, color: c.textMuted },
  badgeLiveText: { color: c.danger },
  backdrop: { flex: 1, backgroundColor: withAlpha(c.backgroundDeep, 0.8), justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '92%', alignSelf: 'center', borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: c.background },
  sheetContent: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36, gap: 10 },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: withAlpha(c.text, 0.2) },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.textMuted },
  sheetTeam: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  done: { padding: 12, borderRadius: 14, backgroundColor: c.glow, fontFamily: fontFamily.display, fontSize: 17, color: c.text },
  warnBox: { padding: 12, borderRadius: 14, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface, fontFamily: fontFamily.body, fontSize: 13, color: c.warning },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card },
  optionLive: { backgroundColor: c.text, borderColor: c.text },
  optionIconLive: { backgroundColor: withAlpha(c.background, 0.15) },
  optionLiveText: { color: c.background },
  optionIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' },
  optionIconText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  optionTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  row2: { flexDirection: 'row', gap: 8 },
  small: { flex: 1, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  smallText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text, textAlign: 'center' },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  ok: { fontFamily: fontFamily.body, fontSize: 13, color: c.accent },
  err: { fontFamily: fontFamily.body, fontSize: 13, color: c.danger },
}));
