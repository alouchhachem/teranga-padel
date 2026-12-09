import {
  boardLiveState,
  liveHistoryLines,
  liveMatches,
  livePeriodLabel,
  liveScoreText,
  liveStatusText,
  matchFormat,
  matchSides,
  matchStage,
  withAlpha,
  withLiveStatuses,
  type BoardMatch,
  type TournamentBoard,
} from '@tournois/core';
import type { PublicTournamentData } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { ChevronLeftIcon, ShareIcon } from '@/components/icons';
import { Reactions } from '@/components/live/reactions';
import { PublicBoard, type Names } from '@/components/live/scoreboard';
import { LoadState } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { useLiveScores, useNow } from '@/lib/live';
import { publicTournamentUrl, usePublicTournament } from '@/lib/public';
import { useRouteParam } from '@/lib/tournament-data';
import { ThemeOverride, createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Page publique du match en direct dans l'app (maquette Live-Public) : carte du score, réactions, historique des
 * points sous la carte et « Aussi en direct » pour changer de match. Mise à jour en temps réel.
 */
export default function LiveMatchScreen() {
  const slug = useRouteParam('slug');
  const { data, loading, error, reload } = usePublicTournament(slug);
  const theme = data?.status === 'ok' && data.data.page.theme !== 'visitor' ? data.data.page.theme : null;
  return (
    <ThemeOverride themeId={theme}>
      {data?.status === 'ok' ? <Page data={data.data} slug={slug} /> : <Missing loading={loading} error={error ?? (data ? 'errors.data.tournamentNotFound' : null)} onRetry={reload} />}
    </ThemeOverride>
  );
}

function Missing({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry: () => void }) {
  const s = useStyles();
  const paddingTop = useScreenTopPadding();
  return (
    <View style={[s.root, { paddingTop, paddingHorizontal: 20 }]}>
      <LoadState loading={loading} error={error} onRetry={onRetry} />
    </View>
  );
}

function courtOf(board: TournamentBoard, match: BoardMatch) {
  return board.courts.find((c) => c.id === match.courtId)?.name ?? '';
}

function Page({ data, slug }: { data: PublicTournamentData; slug: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const t = useTranslations('live');
  const i18n = useCoreI18n();
  const paddingTop = useScreenTopPadding();
  const asked = useRouteParam('match');
  const [selected, setSelected] = useState<string | null>(asked || null);
  const [all, setAll] = useState(false);
  const { scores, ok, receivedAt } = useLiveScores(data.board.tournament.id, { matchId: selected, pollAlways: data.visibility !== 'public' });
  const now = useNow(1000);
  const board = useMemo(() => withLiveStatuses(data.board, scores?.live), [data.board, scores]);
  const live = liveMatches(board);
  const match = board.matches.find((m) => m.id === selected) ?? live[0] ?? null;
  const others = live.filter((m) => m.id !== match?.id);

  const sides = match ? matchSides(i18n, board, match) : null;
  const names: Names | null = sides ? { a: sides.a.text, b: sides.b.text } : null;
  const format = match ? matchFormat(board, match) : null;
  const state = match ? boardLiveState(board, match, scores?.live, scores?.goldenPoint[match.drawId]) : null;
  const draw = match ? board.draws.find((d) => d.id === match.drawId) : null;
  const status = state && names && format ? liveStatusText(i18n, state, names, format, board.tournament.sport) : '';
  const period =
    state?.kind === 'timed' && format
      ? state.finished
        ? t('finished')
        : state.phase === 'before'
          ? t('beforeStart')
          : livePeriodLabel(i18n, state.segments[state.segments.length - 1], format, board.tournament.sport)
      : '';
  const seconds = receivedAt ? Math.max(0, Math.round((now - receivedAt) / 1000)) : 0;
  const footer = [t('updated', { seconds }), state?.kind === 'sets' ? t('serveLegend') : null].filter(Boolean).join(' · ');
  const history = state && names && format ? liveHistoryLines(i18n, state, names, format, board.tournament.sport, all ? Infinity : 5) : [];
  const share = () => {
    const url = `${publicTournamentUrl(slug).replace(/\/$/, '')}/direct${match ? `?match=${match.id}` : ''}`;
    Share.share({ message: url, url }).catch(() => {});
  };

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={[s.content, { paddingTop }]}>
        <View style={s.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('backToTournament')} onPress={() => (router.canGoBack() ? router.back() : router.replace({ pathname: '/t/[slug]', params: { slug } }))} style={s.round}>
            <ChevronLeftIcon color={colors.text} />
          </Pressable>
          <View style={s.flex}>
            <Text style={s.kicker} numberOfLines={1}>
              {board.tournament.name.toLocaleUpperCase(i18n.locale)}
            </Text>
            <Text style={s.title} numberOfLines={2}>
              {match ? [draw?.name, matchStage(i18n, board, match)].filter(Boolean).join(' · ') : t('title')}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('share')} onPress={share} style={[s.round, s.roundCard]}>
            <ShareIcon color={colors.text} />
          </Pressable>
        </View>
        {!ok && <Text style={s.warn}>{t('offlineViewer')}</Text>}
        {!match || !names || !format ? (
          <Text style={s.empty}>{t('noneLive')}</Text>
        ) : (
          <>
            <View style={s.chips}>
              {match.status === 'in_progress' ? (
                <View style={[s.chip, s.chipLive]}>
                  <View style={s.redDot} />
                  <Text style={[s.chipText, s.chipLiveText]}>{t('onAir')}</Text>
                </View>
              ) : (
                <View style={s.chip}>
                  <Text style={s.chipText}>{match.status === 'finished' ? t('matchFinished') : t('matchUpcoming')}</Text>
                </View>
              )}
              {!!courtOf(board, match) && (
                <View style={s.chip}>
                  <Text style={s.chipText}>{courtOf(board, match)}</Text>
                </View>
              )}
            </View>
            {state ? <PublicBoard state={state} names={names} kicker={status} period={period} now={now + (scores?.clockOffset ?? 0)} footer={footer} /> : null}
            <Reactions key={match.id} matchId={match.id} counts={scores?.reactions[match.id]} />
            {state && (
              <View style={s.card}>
                <View style={s.cardHead}>
                  <Text style={s.cardTitle}>{state.kind === 'timed' ? t('historyTimed') : t('history')}</Text>
                  <Text style={s.muted}>{t('historyHint')}</Text>
                </View>
                {history.length === 0 ? (
                  <Text style={s.muted}>{t('historyEmpty')}</Text>
                ) : (
                  history.map((h, i) => (
                    <View key={h.id} style={s.hRow}>
                      <View style={[s.hDot, { backgroundColor: i === 0 ? colors.accent : withAlpha(colors.text, 0.25) }]} />
                      {!!h.minute && <Text style={s.hMin}>{h.minute}</Text>}
                      <Text style={[s.hText, h.strong && s.strong]}>{h.text}</Text>
                      <Text style={[s.hScore, i === 0 && { color: colors.accent }]}>{h.score}</Text>
                    </View>
                  ))
                )}
                {state.history.length > 5 && (
                  <Pressable accessibilityRole="button" onPress={() => setAll((v) => !v)}>
                    <Text style={s.link}>{all ? t('historyLess') : `${t('historyAll')} ›`}</Text>
                  </Pressable>
                )}
              </View>
            )}
          </>
        )}
        {others.length > 0 && (
          <View style={s.also}>
            <Text style={s.h2}>{t('alsoLive')}</Text>
            {others.map((m) => {
              const sd = matchSides(i18n, board, m);
              const st = boardLiveState(board, m, scores?.live, scores?.goldenPoint[m.drawId]);
              const d = board.draws.find((x) => x.id === m.drawId);
              return (
                <Pressable key={m.id} accessibilityRole="button" onPress={() => { setSelected(m.id); setAll(false); }} style={({ pressed }) => [s.alsoRow, pressed && { opacity: 0.85 }]}>
                  <View style={s.flex}>
                    <Text style={s.strongText} numberOfLines={1}>
                      {sd.a.text} – {sd.b.text}
                    </Text>
                    <Text style={s.muted} numberOfLines={1}>
                      {[courtOf(board, m), d?.name, matchStage(i18n, board, m)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text style={s.alsoScore}>{st?.started ? liveScoreText(i18n, st, board.tournament.sport) : ''}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  content: { paddingHorizontal: 20, paddingBottom: 40, gap: 16, width: '100%', maxWidth: 640, alignSelf: 'center' },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  roundCard: { backgroundColor: c.card },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.textMuted },
  title: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  warn: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.warning },
  empty: { fontFamily: fontFamily.display, fontSize: 20, color: c.text, textAlign: 'center', paddingVertical: 40 },
  chips: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: c.card },
  chipLive: { backgroundColor: withAlpha(c.danger, 0.12) },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  chipLiveText: { color: c.danger },
  redDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#D92D20' },
  card: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 18, backgroundColor: c.card },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 4, gap: 8 },
  cardTitle: { fontFamily: fontFamily.display, fontSize: 16, color: c.text },
  muted: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  hRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  hDot: { width: 6, height: 6, borderRadius: 3 },
  hMin: { width: 36, fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.textMuted },
  hText: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, color: c.text },
  hScore: { fontFamily: fontFamily.display, fontSize: 14, color: c.textMuted },
  strong: { fontFamily: fontFamily.bodySemiBold },
  link: { paddingTop: 8, fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent },
  also: { gap: 8 },
  h2: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  alsoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, backgroundColor: c.card },
  strongText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  alsoScore: { fontFamily: fontFamily.display, fontSize: 14, color: c.accent },
}));
