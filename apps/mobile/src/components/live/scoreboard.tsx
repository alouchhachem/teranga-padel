import { liveClock, livePointLabels, withAlpha, type LiveSetsState, type LiveState, type LiveTimedState, type Side } from '@tournois/core';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { ThemeOverride, createThemedStyles, fontFamily } from '@/theme';

/*
 * Tableaux des scores du LIVE (maquettes Live-Scoring, Live-Foot-Mobile, Live-Public) : bloc aux couleurs du
 * thème « Vert stade » (tableau vert foncé), point vert = service, points du jeu dans une pastille.
 */

export type Names = Record<Side, string>;
const SIDES = ['a', 'b'] as const;

function pill(state: LiveSetsState, side: Side, adv: string): string {
  if (state.finished) return state.winner === side ? '✓' : '';
  return livePointLabels(state, adv)[side === 'a' ? 0 : 1];
}

function leads(state: LiveSetsState, side: Side): boolean {
  if (state.finished) return state.winner === side;
  const [a, b] = state.points;
  return side === 'a' ? a > b : b > a;
}

/** Tableau de l'arbitre : équipe, sets terminés, jeux du set, points (pastille). */
export function RefereeBoard({ state, names, status }: { state: LiveSetsState; names: Names; status: string }) {
  return (
    <ThemeOverride themeId="stade">
      <RefereeBoardInner state={state} names={names} status={status} />
    </ThemeOverride>
  );
}

function RefereeBoardInner({ state, names, status }: { state: LiveSetsState; names: Names; status: string }) {
  const s = useStyles();
  const t = useTranslations('live');
  const adv = t('adv');
  return (
    <View style={s.board}>
      {SIDES.map((side) => {
        const i = side === 'a' ? 0 : 1;
        return (
          <View key={side} style={s.refRow}>
            <View style={[s.dot, !state.finished && state.server === side && s.dotOn]} accessibilityLabel={!state.finished && state.server === side ? t('servingDot') : undefined} />
            <Text style={s.refName} numberOfLines={2}>
              {names[side]}
            </Text>
            <Text style={s.refSets}>{state.sets.map((x) => x.games[i]).join(' ')}</Text>
            <Text style={s.refGames}>{state.finished || state.mode === 'points' ? '' : String(state.games[i])}</Text>
            <View style={[s.refPill, !state.finished || leads(state, side) ? s.pillOn : s.pillOff]}>
              <Text style={[s.refPillText, (!state.finished || leads(state, side)) && s.pillOnText]}>{pill(state, side, adv)}</Text>
            </View>
          </View>
        );
      })}
      <Text style={s.refStatus} accessibilityLiveRegion="polite">
        {status}
      </Text>
    </View>
  );
}

/** Tableau public à colonnes de sets (maquette Live-Public) : SET 1, SET 2… puis POINTS. */
export function SetsColumnsBoard({ state, names, kicker, footer }: { state: LiveSetsState; names: Names; kicker: string; footer?: string }) {
  return (
    <ThemeOverride themeId="stade">
      <SetsColumnsInner state={state} names={names} kicker={kicker} footer={footer} />
    </ThemeOverride>
  );
}

function SetsColumnsInner({ state, names, kicker, footer }: { state: LiveSetsState; names: Names; kicker: string; footer?: string }) {
  const s = useStyles();
  const t = useTranslations('live');
  const adv = t('adv');
  const count = Math.max(state.rows.length, state.sets.length + 1);
  const columns = Array.from({ length: count }, (_, k) => k);
  const current = state.finished ? -1 : state.sets.length;
  return (
    <View style={[s.board, s.pubBoard]}>
      <View style={s.pubHead}>
        <Text style={[s.headText, s.flex]} numberOfLines={1}>
          {kicker.toLocaleUpperCase()}
        </Text>
        {columns.map((k) => (
          <Text key={k} style={[s.headText, s.setCol]}>
            {t('colSet', { number: k + 1 })}
          </Text>
        ))}
        <Text style={[s.headText, s.ptCol]}>{t('colPoints')}</Text>
      </View>
      {SIDES.map((side) => {
        const i = side === 'a' ? 0 : 1;
        return (
          <View key={side} style={s.pubRow}>
            <View style={[s.flex, s.nameWrap]}>
              <View style={[s.dot, !state.finished && state.server === side && s.dotOn]} />
              <Text style={s.pubName}>{names[side]}</Text>
            </View>
            {columns.map((k) => {
              const done = state.sets[k];
              const value = done ? String(done.games[i]) : k === current && state.mode !== 'points' ? String(state.games[i]) : '–';
              return (
                <Text key={k} style={[s.setCol, s.setValue, k === current && s.setCurrent, !done && k !== current && s.setEmpty]}>
                  {value}
                  {done?.tiebreak && done.games[i] < done.games[1 - i] ? <Text style={s.sup}>{done.tiebreak[i]}</Text> : null}
                </Text>
              );
            })}
            <View style={[s.ptCol, s.pubPill, leads(state, side) ? s.pillOn : s.pillOff]}>
              <Text style={[s.pubPillText, leads(state, side) && s.pillOnText]}>{pill(state, side, adv)}</Text>
            </View>
          </View>
        );
      })}
      {footer ? <Text style={s.footer}>{footer}</Text> : null}
    </View>
  );
}

/** Tableau d'un sport chronométré : période, équipes et score, chrono, tirs au but. */
export function TimedBoard(props: { state: LiveTimedState; names: Names; period: string; now: number; controls?: ReactNode; footer?: string }) {
  return (
    <ThemeOverride themeId="stade">
      <TimedInner {...props} />
    </ThemeOverride>
  );
}

function TimedInner({ state, names, period, now, controls, footer }: { state: LiveTimedState; names: Names; period: string; now: number; controls?: ReactNode; footer?: string }) {
  const s = useStyles();
  const clock = liveClock(state, now);
  return (
    <View style={[s.board, s.timed]}>
      <Text style={s.period}>{period.toLocaleUpperCase()}</Text>
      <View style={s.timedRow}>
        <Text style={s.timedName}>{names.a}</Text>
        <Text style={s.goals}>
          {state.goals[0]} – {state.goals[1]}
        </Text>
        <Text style={s.timedName}>{names.b}</Text>
      </View>
      {state.shootout && (
        <Text style={s.shootout}>
          ({state.shootout[0]} – {state.shootout[1]})
        </Text>
      )}
      {state.phase !== 'shootout' && state.phase !== 'finished' && <Text style={[s.clock, !clock.running && s.clockOff]}>{clock.text}</Text>}
      {controls}
      {footer ? <Text style={s.footer}>{footer}</Text> : null}
    </View>
  );
}

/** Tableau selon le type de score (pages publiques). */
export function PublicBoard({ state, names, kicker, period, now, footer }: { state: LiveState; names: Names; kicker: string; period: string; now: number; footer?: string }) {
  if (state.kind === 'timed') return <TimedBoard state={state} names={names} period={period} now={now} footer={footer} />;
  return <SetsColumnsBoard state={state} names={names} kicker={kicker} footer={footer} />;
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  board: { backgroundColor: c.background, borderRadius: 20, overflow: 'hidden' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotOn: { backgroundColor: c.accent },
  refRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: withAlpha(c.text, 0.1) },
  refName: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  refSets: { fontFamily: fontFamily.display, fontSize: 16, color: withAlpha(c.text, 0.7), letterSpacing: 4 },
  refGames: { width: 28, textAlign: 'center', fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  refPill: { width: 52, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  refPillText: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  pillOn: { backgroundColor: c.accent },
  pillOff: { backgroundColor: withAlpha(c.text, 0.12) },
  pillOnText: { color: c.onAccent },
  refStatus: { paddingHorizontal: 14, paddingVertical: 8, fontFamily: fontFamily.body, fontSize: 12, color: withAlpha(c.text, 0.7) },
  pubBoard: { padding: 20, gap: 14, borderRadius: 24 },
  pubHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headText: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, color: withAlpha(c.text, 0.6), textAlign: 'center' },
  setCol: { width: 40, textAlign: 'center' },
  ptCol: { width: 56 },
  pubRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nameWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pubName: { flexShrink: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  setValue: { fontFamily: fontFamily.display, fontSize: 22, color: withAlpha(c.text, 0.7) },
  setCurrent: { fontSize: 26, color: c.text },
  setEmpty: { color: withAlpha(c.text, 0.2) },
  sup: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: withAlpha(c.text, 0.6) },
  pubPill: { height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pubPillText: { fontFamily: fontFamily.display, fontSize: 22, color: c.text },
  footer: { fontFamily: fontFamily.body, fontSize: 12, color: withAlpha(c.text, 0.6) },
  timed: { padding: 18, gap: 8, alignItems: 'center', borderRadius: 22 },
  period: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, letterSpacing: 1, color: c.accent },
  timedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  timedName: { flex: 1, textAlign: 'center', fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  goals: { fontFamily: fontFamily.display, fontSize: 56, lineHeight: 60, color: c.text },
  shootout: { fontFamily: fontFamily.display, fontSize: 24, color: c.accent },
  clock: { fontFamily: fontFamily.display, fontSize: 30, color: c.text, fontVariant: ['tabular-nums'] },
  clockOff: { color: withAlpha(c.text, 0.5) },
}));
