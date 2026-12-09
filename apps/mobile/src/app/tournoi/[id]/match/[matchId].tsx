import { SPORTS, boardTeamName, canScore, formatDateLong, formatScore, liveConfig, liveCurrentScore, liveState, matchFormat, matchStage, matchTimeRange, type MatchScore } from '@tournois/core';
import { clearMatchResult, getDataErrorMessage, getLiveScores, saveMatchResult, type MatchResultInput } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { ScoreForm } from '@/components/scores/score-form';
import { StartMatchButton } from '@/components/tournament/start-match-button';
import { ErrorText, LoadState, PillButton, Screen, ScreenHeader, SuccessText } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useBoard, useRouteParam } from '@/lib/tournament-data';
import { ShareButton } from '@/components/share/share-button';
import { createThemedStyles, fontFamily } from '@/theme';

/** Score final d'un match (maquette Score-Final) : saisie, correction, forfait / abandon, LIVE. */
export default function MatchScoreScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('scores.page');
  const tShare = useTranslations('share');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const matchId = useRouteParam('matchId');
  const fin = useRouteParam('fin');
  const { data: board, loading, error, reload } = useBoard(id);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const match = board?.matches.find((m) => m.id === matchId);
  // Depuis le LIVE (« Terminer le match ») : score en cours pré-rempli (abandon, match arrêté…).
  const depuis = useRouteParam('depuis');
  const [fromLive, setFromLive] = useState<{ ready: boolean; score: MatchScore | null }>({ ready: depuis !== 'live', score: null });
  const config = board && match ? liveConfig(board, match) : null;
  useEffect(() => {
    if (depuis !== 'live' || !config || fromLive.ready) return;
    let alive = true;
    getLiveScores(supabase, id, matchId)
      .then((scores) => {
        const snap = scores?.live[matchId];
        if (alive) setFromLive({ ready: true, score: snap ? liveCurrentScore(liveState(config, snap.events)) : null });
      })
      .catch(() => alive && setFromLive({ ready: true, score: null }));
    return () => {
      alive = false;
    };
  }, [depuis, config, fromLive.ready, id, matchId]);
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/tournoi/[id]/matchs', params: { id } }));

  if (!board || !match || !fromLive.ready) {
    return (
      <Screen>
        <ScreenHeader fallback={{ pathname: '/tournoi/[id]/matchs', params: { id } }} title={t('title')} />
        <LoadState loading={loading} error={error ?? (board ? 'errors.sql.matchNotFound' : null)} onRetry={reload} />
      </Screen>
    );
  }
  const draw = board.draws.find((d) => d.id === match.drawId);
  const format = matchFormat(board, match);
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  const time = matchTimeRange(board, match);
  const kicker = [court, draw?.name, matchStage(i18n, board, match)].filter(Boolean).join(' · ');
  const teamA = { id: match.teamA ?? '', name: boardTeamName(i18n, board, match.teamA) };
  const teamB = { id: match.teamB ?? '', name: boardTeamName(i18n, board, match.teamB) };
  const run = async (fn: () => Promise<void>, after?: () => void) => {
    try {
      await fn();
      after?.();
      return { ok: true };
    } catch (e) {
      const text = getDataErrorMessage(e);
      setMessage({ ok: false, text });
      return { ok: false, error: text };
    }
  };
  const save = (input: MatchResultInput) => run(() => saveMatchResult(supabase, match.id, input), back);

  return (
    <Screen>
      <ScreenHeader fallback={{ pathname: '/tournoi/[id]/matchs', params: { id } }} kicker={kicker} title={t('title')} />
      <Text style={styles.muted}>
        {match.day && time ? t('when', { date: formatDateLong(i18n.locale, match.day), start: time.start }) : t('unscheduled')} · {t('number', { number: match.number })}
      </Text>
      {match.status === 'finished' && canScore(match) && <ShareButton tournamentId={id} matchId={match.id} label={tShare('openResult')} />}
      {!canScore(match) || !format ? (
        <Text style={styles.muted}>{t('teamsUnknown')}</Text>
      ) : (
        <>
          {match.report && (
            <View style={styles.report}>
              <Text style={styles.reportTitle}>
                {t(match.report.status === 'disputed' ? 'reportDisputed' : 'reportPending', { team: match.report.teamId === teamA.id ? teamA.name : teamB.name })}
              </Text>
              <Text style={styles.reportScore}>
                {match.report.finish === 'walkover'
                  ? t('reportWalkover', { team: match.report.winner === teamA.id ? teamB.name : teamA.name })
                  : formatScore(i18n, match.report.score, board.tournament.sport)}
              </Text>
              <PillButton
                label={t('acceptReport')}
                variant="outline"
                onPress={() => save({ score: match.report!.score, finish: match.report!.finish, winner: match.report!.winner })}
              />
            </View>
          )}
          <ScoreForm
            format={format}
            sport={board.tournament.sport}
            knockout={match.phase !== 'poules'}
            allowsDraw={SPORTS[board.tournament.sport].allowsDraw}
            teamA={teamA}
            teamB={teamB}
            initial={
              match.status === 'finished'
                ? { score: match.score, finish: match.finish, winner: match.winner }
                : fin === 'walkover'
                  ? { score: null, finish: 'walkover', winner: null }
                  : fromLive.score
                    ? { score: fromLive.score, finish: 'played', winner: null }
                    : null
            }
            submitLabel={match.status === 'finished' ? t('correct') : t('submit')}
            note={t('note')}
            onSubmit={async (input) => {
              try {
                await saveMatchResult(supabase, match.id, input);
                back();
                return { ok: true };
              } catch (e) {
                return { ok: false, error: getDataErrorMessage(e) };
              }
            }}
          />
          <View style={styles.row}>
            <StartMatchButton matchId={match.id} status={match.status} compact onChanged={reload} />
            {match.status === 'finished' &&
              (confirmClear ? (
                <>
                  <Text style={styles.muted}>{t('clearConfirm')}</Text>
                  <PillButton variant="outline" label={t('clear')} onPress={() => run(() => clearMatchResult(supabase, match.id), back)} />
                  <PillButton variant="outline" label={t('keep')} onPress={() => setConfirmClear(false)} />
                </>
              ) : (
                <PillButton variant="outline" label={t('clear')} onPress={() => setConfirmClear(true)} />
              ))}
          </View>
          {message && (message.ok ? <SuccessText message={message.text} /> : <ErrorText message={message.text} />)}
        </>
      )}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  muted: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.textMuted },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  report: { gap: 8, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface },
  reportTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  reportScore: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
}));
