import {
  boardTeamName,
  canScore,
  liveConfig,
  liveFinalScore,
  liveGoalWord,
  liveScoreButtons,
  liveHistoryLines,
  livePeriodLabel,
  liveState,
  liveStatusText,
  matchStage,
  matchTimeRange,
  scoreFormatLabel,
  withAlpha,
  type LiveConfig,
  type LiveEventInput,
  type LiveSetsState,
  type LiveTimedState,
  type Side,
  type SportId,
} from '@tournois/core';
import { getDataErrorMessage, saveMatchResult } from '@tournois/supabase';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { RefereeBoard, TimedBoard, type Names } from '@/components/live/scoreboard';
import { LoadState, Screen, ScreenHeader } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { useLiveScorer, useNow } from '@/lib/live';
import { supabase } from '@/lib/supabase';
import { useBoard, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/**
 * LIVE scoring de l'arbitre dans l'app (maquettes Live-Scoring et Live-Foot-Mobile) : gros boutons « +1 »,
 * annuler, service, chrono et périodes, tirs au but, file hors connexion (AsyncStorage), écran gardé
 * allumé, léger retour haptique, puis « Valider le résultat ».
 */
export default function LiveScoringScreen() {
  const t = useTranslations('live');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const matchId = useRouteParam('matchId');
  const { data: board, loading, error, reload } = useBoard(id);
  const { data: tournament } = useTournament(id);
  const match = board?.matches.find((m) => m.id === matchId);
  const config = board && match ? liveConfig(board, match) : null;

  // Écran allumé pendant le LIVE (appareil réel ; sans effet dans un navigateur).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    activateKeepAwakeAsync('live').catch(() => {});
    return () => {
      deactivateKeepAwake('live').catch(() => {});
    };
  }, []);

  if (!board || !match || !config || !canScore(match)) {
    return (
      <Screen>
        <ScreenHeader icon="close" fallback={{ pathname: '/tournoi/[id]/matchs', params: { id } }} title={t('title')} />
        <LoadState loading={loading} error={error ?? (board && match ? 'live.notReady' : board ? 'errors.sql.matchNotFound' : null)} onRetry={reload} />
      </Screen>
    );
  }
  const draw = board.draws.find((d) => d.id === match.drawId);
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  const time = matchTimeRange(board, match);
  const kicker = [court, draw?.name, matchStage(i18n, board, match), time ? t('startsAt', { time: time.start }) : null].filter(Boolean).join(' · ');
  const published = tournament?.status === 'published' && !!tournament.draws.find((d) => d.id === match.drawId)?.teamsPublic;
  return (
    <LiveScoring
      tournamentId={id}
      matchId={matchId}
      sport={board.tournament.sport}
      config={config}
      names={{ a: boardTeamName(i18n, board, match.teamA), b: boardTeamName(i18n, board, match.teamB) }}
      kicker={kicker}
      publicSlug={published ? (tournament?.publicSlug ?? null) : null}
    />
  );
}

const SIDES = ['a', 'b'] as const;

function LiveScoring({ tournamentId, matchId, sport, config, names, kicker, publicSlug }: { tournamentId: string; matchId: string; sport: SportId; config: LiveConfig; names: Names; kicker: string; publicSlug: string | null }) {
  const s = useStyles();
  const t = useTranslations('live');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const paddingTop = useScreenTopPadding();
  const { state: sync, scorer } = useLiveScorer(tournamentId, matchId);
  const now = useNow(500);
  const live = useMemo(() => liveState(config, sync.events), [config, sync.events]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const format = config.format;
  const status = liveStatusText(i18n, live, names, format, sport);
  const formatText = scoreFormatLabel(i18n, format, sport, config.knockout);
  const finished = live.finished || sync.status === 'finished';
  const blocked = !!sync.error || sync.status === 'finished' || saving;
  const needsServe = live.kind === 'sets' && !live.started && !live.server;
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/tournoi/[id]/matchs', params: { id: tournamentId } }));
  const finalScreen = () => router.replace({ pathname: '/tournoi/[id]/match/[matchId]', params: { id: tournamentId, matchId, depuis: 'live' } });

  const add = (input: LiveEventInput) => {
    if (blocked) return;
    scorer.add(input);
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };
  const score = (side: Side) => {
    if (live.finished || blocked) return;
    if (live.kind === 'sets') {
      if (!needsServe) add({ type: 'point', side });
    } else if (live.phase !== 'shootout') {
      // Valeur du premier bouton (1 point ; essai au rugby).
      const first = liveScoreButtons(sport, config.format)[0];
      add(first.points === 1 && !first.try ? { type: 'goal', side } : { type: 'goal', side, points: first.points, try: first.try });
    }
  };
  const undo = () => !blocked && scorer.undo();

  const validate = async () => {
    const final = liveFinalScore(live);
    if (!final || (live.kind === 'timed' && live.needsChoice)) return finalScreen();
    setSaving(true);
    setMessage(null);
    try {
      await saveMatchResult(supabase, matchId, { score: final, finish: 'played', winner: null });
      await scorer.clear();
      setMessage({ ok: true, text: t('saved') });
      back();
    } catch (e) {
      setSaving(false);
      setMessage({ ok: false, text: getDataErrorMessage(e) });
    }
  };

  const info =
    live.kind === 'sets' && format.type === 'sets_games' ? (
      <View style={s.info}>
        <Text style={s.infoText}>{t('golden', { value: config.goldenPoint ? 'yes' : 'no' })}</Text>
        <Text style={s.infoHint}>{t('goldenHint')}</Text>
      </View>
    ) : (
      <View style={s.info}>
        <Text style={s.infoText}>{formatText}</Text>
      </View>
    );

  const end = (
    <Pressable
      accessibilityRole="button"
      disabled={finished ? saving || sync.pending > 0 || !!sync.error || sync.status === 'finished' : blocked}
      onPress={finished ? validate : () => setConfirmEnd(true)}
      style={({ pressed }) => [s.end, finished && s.endDone, pressed && s.pressed, (finished ? sync.pending > 0 || saving : blocked) && s.disabled]}>
      <Text style={[s.endText, finished && s.endDoneText]}>{finished ? (saving ? t('validating') : t('validate')) : t('end')}</Text>
    </Pressable>
  );

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={[s.content, { paddingTop }]}>
        <View style={s.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('quit')} onPress={back} style={s.round}>
            <Text style={s.roundText}>✕</Text>
          </Pressable>
          <View style={s.flex}>
            <Text style={s.kicker} numberOfLines={1}>
              {kicker.toLocaleUpperCase(i18n.locale)}
            </Text>
            <View style={s.liveRow}>
              <View style={s.redDot} />
              <Text style={s.liveTitle}>{t('title')}</Text>
            </View>
          </View>
          {publicSlug && (
            <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/t/[slug]/direct', params: { slug: publicSlug, match: matchId } })} style={s.pubLink}>
              <Text style={s.pubLinkText}>{t('publicPage')}</Text>
            </Pressable>
          )}
        </View>
        {!sync.online && (
          <View style={s.offline} accessibilityLiveRegion="polite">
            <View style={s.offlineDot} />
            <Text style={s.offlineText}>{t('offline', { count: sync.pending })}</Text>
          </View>
        )}
        {sync.conflict && (
          <View style={s.warn}>
            <Text style={s.warnText}>{t('conflict')}</Text>
            <Pressable accessibilityRole="button" onPress={() => scorer.dismissConflict()} style={s.warnButton}>
              <Text style={s.warnText}>{t('conflictOk')}</Text>
            </Pressable>
          </View>
        )}
        {sync.error && (
          <View style={s.warn}>
            <Text style={s.warnText}>{errorText(sync.error)}</Text>
          </View>
        )}
        {message && <Text style={message.ok ? s.ok : s.err}>{message.text}</Text>}
        {!sync.loaded ? (
          <Text style={s.muted}>{t('loading')}</Text>
        ) : live.kind === 'sets' ? (
          <SetsPart live={live} names={names} status={status} needsServe={needsServe} disabled={blocked} onServe={(side) => add({ type: 'serve', side })} onPoint={score} onUndo={undo} canUndo={sync.events.length > 0 && !blocked} info={info} />
        ) : (
          <TimedPart live={live} names={names} sport={sport} config={config} now={now + sync.clockOffset} disabled={blocked} onEvent={add} onGoal={score} onUndo={undo} canUndo={sync.events.some((e) => e.type !== 'clock') && !blocked} info={info} />
        )}
      </ScrollView>
      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}>{end}</View>
      <Modal visible={confirmEnd} transparent animationType="slide" onRequestClose={() => setConfirmEnd(false)}>
        <Pressable style={s.backdrop} onPress={() => setConfirmEnd(false)} accessibilityLabel={t('keepPlaying')}>
          <Pressable style={s.sheet} onPress={() => {}} role="dialog" aria-label={t('end')}>
            <Text style={s.sheetText}>{t('endConfirm')}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setConfirmEnd(false); finalScreen(); }} style={[s.end, s.endDone]}>
              <Text style={[s.endText, s.endDoneText]}>{t('endConfirmYes')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setConfirmEnd(false)} style={s.outline}>
              <Text style={s.outlineText}>{t('keepPlaying')}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function BigButton({ label, sub, name, disabled, onPress, height, accessibilityLabel }: { label: string; sub?: string; name: string; disabled: boolean; onPress: () => void; height: number; accessibilityLabel: string }) {
  const s = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.big, { height }, pressed && s.bigPressed, disabled && s.disabled]}>
      <Text style={s.bigLabel}>{label}</Text>
      {sub ? <Text style={s.bigSub}>{sub}</Text> : null}
      <Text style={s.bigName} numberOfLines={2}>
        {name}
      </Text>
    </Pressable>
  );
}

function SetsPart({ live, names, status, needsServe, disabled, onServe, onPoint, onUndo, canUndo, info }: { live: LiveSetsState; names: Names; status: string; needsServe: boolean; disabled: boolean; onServe: (side: Side) => void; onPoint: (side: Side) => void; onUndo: () => void; canUndo: boolean; info: ReactNode }) {
  const s = useStyles();
  const t = useTranslations('live');
  const volley = live.rows[0]?.kind === 'points';
  return (
    <>
      <RefereeBoard state={live} names={names} status={status} />
      {needsServe ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>{t('serveTitle')}</Text>
          <Text style={s.muted}>
            {t('serveHint')} {volley ? t('serveHintVolley') : ''}
          </Text>
          <View style={s.grid}>
            {SIDES.map((side) => (
              <BigButton key={side} label="●" name={t('serveChoose', { team: names[side] })} accessibilityLabel={t('serveChoose', { team: names[side] })} disabled={disabled} onPress={() => onServe(side)} height={120} />
            ))}
          </View>
        </View>
      ) : (
        <View style={s.grid}>
          {SIDES.map((side) => (
            <BigButton key={side} label={t('plusOne')} sub={t('pointButton')} name={names[side]} accessibilityLabel={t('pointFor', { team: names[side] })} disabled={disabled || live.finished} onPress={() => onPoint(side)} height={200} />
          ))}
        </View>
      )}
      <View style={s.row}>
        <Pressable accessibilityRole="button" disabled={!canUndo} onPress={onUndo} style={[s.outline, s.flex, !canUndo && s.disabled]}>
          <Text style={s.outlineText}>↶ {t('undoPoint')}</Text>
        </Pressable>
        <View style={s.flex}>{info}</View>
      </View>
    </>
  );
}

function TimedPart({ live, names, sport, config, now, disabled, onEvent, onGoal, onUndo, canUndo, info }: { live: LiveTimedState; names: Names; sport: SportId; config: LiveConfig; now: number; disabled: boolean; onEvent: (e: LiveEventInput) => void; onGoal: (side: Side) => void; onUndo: () => void; canUndo: boolean; info: ReactNode }) {
  const s = useStyles();
  const t = useTranslations('live');
  const i18n = useCoreI18n();
  const word = liveGoalWord(sport);
  // Valeurs des points : +1 / +2 / +3 au basket, essai / transformation / pénalité au rugby.
  const [main, ...extra] = liveScoreButtons(sport, config.format);
  const target = config.format.type === 'timed' ? config.format.targetPoints : undefined;
  const segIndex = live.segments.length - 1;
  const segment = live.segments[segIndex];
  const periodName = livePeriodLabel(i18n, segment, config.format, sport);
  const period = live.finished ? t('finished') : live.phase === 'before' ? t('beforeStart') : live.phase === 'break' ? `${t('halfTime')} · ${periodName}` : periodName;
  const isLastRegular = segment.kind === 'regular' && config.format.type === 'timed' && segment.number === config.format.periods;
  const feed = liveHistoryLines(i18n, live, names, config.format, sport, 8);
  const dim = live.finished || disabled;
  const ctl = (label: string, onPress: () => void, primary: boolean) => (
    <Pressable accessibilityRole="button" disabled={dim} onPress={onPress} style={[primary ? s.ctlPrimary : s.ctlOutline, dim && s.disabled]}>
      <Text style={primary ? s.ctlPrimaryText : s.ctlOutlineText}>{label}</Text>
    </Pressable>
  );
  const controls =
    live.finished || live.phase === 'shootout' ? null : (
      <View style={s.ctlRow}>
        {live.phase === 'break' || live.phase === 'before' ? (
          ctl(live.phase === 'before' ? t('clockStart') : t('startPeriod', { period: periodName }), () => onEvent({ type: 'clock', run: true }), true)
        ) : (
          <>
            {ctl(live.phase === 'running' ? t('clockPause') : t('clockResume'), () => onEvent({ type: 'clock', run: live.phase !== 'running' }), true)}
            {ctl(isLastRegular ? t('endMatch') : t('endPeriod', { period: periodName }), () => onEvent({ type: 'period', end: segIndex }), false)}
          </>
        )}
      </View>
    );
  return (
    <>
      <TimedBoard state={live} names={names} period={period} now={now} controls={controls} />
      {live.phase === 'shootout' ? (
        <View style={s.grid}>
          {SIDES.map((side) => (
            <View key={side} style={[s.card, s.flex]}>
              <Text style={s.kickTitle}>{t('kickFor', { team: names[side] })}</Text>
              <BigButton label={t('kickScored')} name="" accessibilityLabel={`${t('kickFor', { team: names[side] })} ${t('kickScored')}`} disabled={dim} onPress={() => onEvent({ type: 'kick', side, scored: true })} height={80} />
              <Pressable accessibilityRole="button" accessibilityLabel={`${t('kickFor', { team: names[side] })} ${t('kickMissed')}`} disabled={dim} onPress={() => onEvent({ type: 'kick', side, scored: false })} style={[s.outline, dim && s.disabled]}>
                <Text style={s.outlineText}>{t('kickMissed')}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <View style={s.grid}>
          {SIDES.map((side) =>
            extra.length ? (
              <View key={side} style={[s.flex, s.valueColumn]}>
                <BigButton
                  label={t('valueButton', { kind: main.kind, points: main.points })}
                  name={names[side]}
                  accessibilityLabel={t('valueFor', { kind: main.kind, points: main.points, team: names[side] })}
                  disabled={dim}
                  onPress={() => onEvent({ type: 'goal', side, points: main.points, try: main.try })}
                  height={130}
                />
                {extra.map((b) => (
                  <Pressable
                    key={b.points}
                    accessibilityRole="button"
                    accessibilityLabel={t('valueFor', { kind: b.kind, points: b.points, team: names[side] })}
                    disabled={dim}
                    onPress={() => onEvent({ type: 'goal', side, points: b.points, try: b.try })}
                    style={[s.outline, dim && s.disabled]}>
                    <Text style={s.outlineText}>{t('valueButton', { kind: b.kind, points: b.points })}</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <BigButton key={side} label={`${t('plusOne')} ${t('goalButton', { word })}`} name={names[side]} accessibilityLabel={t('goalFor', { word, team: names[side] })} disabled={dim} onPress={() => onGoal(side)} height={150} />
            ),
          )}
        </View>
      )}
      {!!target && !live.finished && <Text style={[s.muted, s.center]}>{t('targetInfo', { points: target })}</Text>}
      <View style={s.row}>
        <Pressable accessibilityRole="button" disabled={!canUndo} onPress={onUndo} style={[s.outline, s.flex, !canUndo && s.disabled]}>
          <Text style={s.outlineText}>↶ {t('undo')}</Text>
        </Pressable>
        <View style={s.flex}>{info}</View>
      </View>
      <View style={s.card}>
        <Text style={s.cardTitle}>{t('feed')}</Text>
        {feed.length === 0 ? (
          <Text style={s.muted}>{t('feedEmpty')}</Text>
        ) : (
          feed.map((l) => (
            <View key={l.id} style={s.feedRow}>
              <Text style={s.feedMin}>{l.minute}</Text>
              <Text style={[s.feedText, l.strong && s.strong]}>{l.text}</Text>
              <Text style={s.muted}>{l.score}</Text>
            </View>
          ))
        )}
      </View>
    </>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  content: { paddingHorizontal: 20, paddingBottom: 24, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  roundText: { fontSize: 18, color: c.text },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.textMuted },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  redDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#D92D20' },
  liveTitle: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  pubLink: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card },
  pubLinkText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, backgroundColor: c.warningSurface },
  offlineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.warning },
  offlineText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.warning },
  warn: { gap: 8, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface },
  warnText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.warning },
  warnButton: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: c.warningBorder },
  ok: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  err: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
  muted: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  grid: { flexDirection: 'row', gap: 10 },
  valueColumn: { gap: 8 },
  center: { textAlign: 'center' },
  big: { flex: 1, borderRadius: 24, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  bigPressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  bigLabel: { fontFamily: fontFamily.display, fontSize: 30, color: c.onAccent, textAlign: 'center' },
  bigSub: { fontFamily: fontFamily.display, fontSize: 14, letterSpacing: 1, color: c.onAccent },
  bigName: { fontFamily: fontFamily.body, fontSize: 14, color: c.onAccent, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  outline: { minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  outlineText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text, textAlign: 'center' },
  info: { minHeight: 48, flex: 1, borderRadius: 24, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  infoText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text, textAlign: 'center' },
  infoHint: { fontFamily: fontFamily.body, fontSize: 11, color: c.textMuted },
  card: { gap: 8, padding: 14, borderRadius: 20, backgroundColor: c.card },
  cardTitle: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  kickTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text, textAlign: 'center' },
  ctlRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  ctlPrimary: { height: 40, paddingHorizontal: 18, borderRadius: 20, backgroundColor: c.accent, justifyContent: 'center' },
  ctlPrimaryText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.onAccent },
  ctlOutline: { height: 40, paddingHorizontal: 18, borderRadius: 20, borderWidth: 1, borderColor: withAlpha(c.text, 0.4), justifyContent: 'center' },
  ctlOutlineText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  feedRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  feedMin: { width: 44, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.textMuted },
  feedText: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.borderSubtle, backgroundColor: c.background },
  end: { height: 56, borderRadius: 28, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', width: '100%', maxWidth: 560, alignSelf: 'center' },
  endDone: { backgroundColor: c.accent, borderColor: c.accent },
  endText: { fontFamily: fontFamily.display, fontSize: 15, letterSpacing: 1, color: c.text },
  endDoneText: { color: c.onAccent },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.4 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: withAlpha(c.backgroundDeep, 0.8) },
  sheet: { gap: 12, padding: 20, paddingBottom: 36, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: c.background },
  sheetText: { fontFamily: fontFamily.body, fontSize: 15, color: c.text },
}));
