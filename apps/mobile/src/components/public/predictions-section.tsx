import {
  boardTeamName,
  cleanPicks,
  isPredictionComplete,
  leaderboardPreview,
  minutesToTime,
  pickCount,
  pickOutcome,
  predictedChampion,
  predictionBracket,
  predictionClosesAt,
  predictionOptions,
  predictionPoints,
  predictionRounds,
  scorePrediction,
  setPick,
  type PickStatus,
  type Picks,
  type PredictionMatch,
} from '@tournois/core';
import { getPredictions, savePrediction, type DrawPredictions, type PredictionsData, type PublicTournamentData } from '@tournois/supabase';
import { useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { shortDay } from '@/components/public/public-sections';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { setPendingPath } from '@/lib/public';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/*
 * Onglet « Pronostics » de la page publique dans l'app (maquettes Prono-Choix et Prono-Classement) :
 * état et barème, choix tour par tour (compte requis), « Ma place », « Mes choix », classement public.
 * La base vérifie l'ouverture, la clôture et la cohérence à l'enregistrement.
 */

type Props = { data: PublicTournamentData; slug: string; today: string; signedIn: boolean; onUpdate: (p: PredictionsData) => void };

export function PredictionsSection(props: Props) {
  const styles = useStyles();
  const t = useTranslations('predictions');
  const pred = props.data.predictions;
  const [drawId, setDrawId] = useState<string | null>(null);
  const draw = pred.draws.find((d) => d.drawId === drawId) ?? pred.draws[0];
  if (!draw) return <Text style={styles.muted}>{t('noDraws')}</Text>;
  return (
    <View style={styles.gap}>
      {pred.draws.length > 1 && (
        <View style={styles.chips} role="tablist" aria-label={t('drawsLabel')}>
          {pred.draws.map((d) => (
            <Pressable key={d.drawId} role="tab" aria-selected={d.drawId === draw.drawId} onPress={() => setDrawId(d.drawId)} style={[styles.chip, d.drawId === draw.drawId && styles.chipOn]}>
              <Text style={[styles.chipText, d.drawId === draw.drawId && styles.chipTextOn]}>{d.name}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <DrawPanel key={draw.drawId} {...props} draw={draw} prize={pred.prize} />
    </View>
  );
}

function DrawPanel({ data, slug, today, signedIn, onUpdate, draw, prize }: Props & { draw: DrawPredictions; prize: string }) {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations('predictions');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const { board } = data;
  const bracket = useMemo(() => predictionBracket(board.matches, draw.drawId), [board.matches, draw.drawId]);
  const rounds = useMemo(() => predictionRounds(bracket), [bracket]);
  const saved = draw.mine?.picks ?? null;
  const savedValid = !!saved && isPredictionComplete(bracket, saved);
  const open = draw.state === 'open';
  const [editing, setEditing] = useState(open && !savedValid);
  const [picks, setPicks] = useState<Picks>(() => (saved ? cleanPicks(bracket, saved) : {}));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const closesAt = predictionClosesAt(bracket);
  const closesText = closesAt
    ? closesAt.day === today
      ? t('today', { time: minutesToTime(closesAt.start) })
      : t('onDay', { day: shortDay(i18n.locale, closesAt.day), time: minutesToTime(closesAt.start) })
    : null;
  const total = bracket.length;
  const count = pickCount(bracket, picks);
  const complete = isPredictionComplete(bracket, picks);
  const champion = predictedChampion(bracket, picks);
  const name = (id: string | null) => (id ? boardTeamName(i18n, board, id) : '…');

  const goSignIn = (path: Href) => {
    setPendingPath(`/t/${slug}?onglet=pronostics`);
    router.push(path);
  };

  const save = async () => {
    if (!complete || pending) return;
    setPending(true);
    setMessage(null);
    try {
      await savePrediction(supabase, draw.drawId, picks);
      onUpdate(await getPredictions(supabase, slug));
      setEditing(false);
      setMessage({ tone: 'ok', text: closesText ? t('savedUntil', { time: closesText }) : t('saved') });
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error instanceof Error ? error.message : 'predictions.saveFailed') });
      getPredictions(supabase, slug).then(onUpdate, () => {});
    } finally {
      setPending(false);
    }
  };

  return (
    <View style={styles.gap}>
      <View style={styles.dark}>
        {open ? (
          <>
            <Text style={styles.darkSmall}>{closesAt ? t('closesFirst', { phase: closesAt.phase }) : t('closesUnplanned')}</Text>
            <Text style={styles.darkBig}>{closesText ?? t('notPlanned')}</Text>
          </>
        ) : (
          <>
            <Text style={styles.darkTitle}>{draw.state === 'closed' ? t('closedTitle') : t('waitingTitle')}</Text>
            <Text style={styles.darkSmall}>{draw.state === 'closed' ? t('closedText') : t('waitingText')}</Text>
          </>
        )}
        <Text style={styles.darkSmall}>
          {draw.name} · {t('participants', { count: draw.participants })}
        </Text>
        <Text style={styles.darkScale}>{rounds.map((r) => t('phasePoints', { phase: r.phase, points: predictionPoints(r.phase) })).join(' · ')}</Text>
      </View>
      {!!prize && <Text style={styles.prize}>🎁 {t('prize', { prize })}</Text>}

      {open && !signedIn && (
        <View style={styles.signIn}>
          <Text style={styles.strong}>{t('signInTitle')}</Text>
          <Text style={styles.muted}>{t('signInText')}</Text>
          <Pressable accessibilityRole="button" onPress={() => goSignIn('/connexion')} style={[styles.button, styles.buttonPrimary]}>
            <Text style={styles.buttonPrimaryText}>{i18n.t('common.signIn')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => goSignIn('/inscription')} style={styles.button}>
            <Text style={styles.buttonText}>{i18n.t('common.signUp')}</Text>
          </Pressable>
        </View>
      )}

      {open && signedIn && editing ? (
        <View style={styles.gap}>
          {saved && !savedValid && <Text style={styles.warning}>{t('changed')}</Text>}
          <Text style={styles.muted}>{t('completeHint')}</Text>
          {rounds.map((round) => (
            <View key={round.phase} style={styles.round}>
              <Text style={styles.roundTitle} accessibilityRole="header">
                {i18n.t(`core.phases.${round.phase}`)}
              </Text>
              {round.matches.map((p) => (
                <PickCard key={p.match.id} bracket={bracket} p={p} picks={picks} name={name} onPick={(team) => setPicks((x) => setPick(bracket, x, p.match.id, team))} />
              ))}
            </View>
          ))}
          <View style={styles.champion}>
            <Text style={styles.trophy}>🏆</Text>
            <View>
              <Text style={styles.small}>{t('myChampion')}</Text>
              <Text style={styles.championName}>{champion ? name(champion) : '—'}</Text>
            </View>
          </View>
          {message && <Text style={message.tone === 'error' ? styles.error : styles.ok}>{message.text}</Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !complete || pending }}
            disabled={!complete || pending}
            onPress={save}
            style={[styles.validate, (!complete || pending) && styles.validateOff]}>
            {pending ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.validateText}>{t('validate', { count, total }).toLocaleUpperCase(i18n.locale)}</Text>}
          </Pressable>
          {savedValid && (
            <Text
              accessibilityRole="button"
              onPress={() => {
                setPicks(cleanPicks(bracket, saved));
                setEditing(false);
                setMessage(null);
              }}
              style={styles.cancel}>
              {t('cancelEdit')}
            </Text>
          )}
        </View>
      ) : (
        <>
          {savedValid && saved && <MyPrediction bracket={bracket} picks={saved} draw={draw} name={name} />}
          {message?.tone === 'ok' && <Text style={styles.ok}>✓ {message.text}</Text>}
          {open && signedIn && savedValid && (
            <Pressable accessibilityRole="button" onPress={() => setEditing(true)} style={styles.button}>
              <Text style={styles.buttonText}>{t('edit')}</Text>
            </Pressable>
          )}
          {draw.state === 'closed' && signedIn && !saved && <Text style={styles.muted}>{t('notPlayed')}</Text>}
        </>
      )}
      <Leaderboard draw={draw} />
    </View>
  );
}

function PickCard({ bracket, p, picks, name, onPick }: { bracket: PredictionMatch[]; p: PredictionMatch; picks: Picks; name: (id: string | null) => string; onPick: (team: string) => void }) {
  const styles = useStyles();
  const t = useTranslations('predictions');
  const options = predictionOptions(bracket, picks, p.match.id);
  const label = t('pickLabel', { phase: p.match.phase, slot: p.match.slot });
  return (
    <View style={styles.pickCard} role="group" aria-label={label}>
      <Text style={styles.pickLabel}>{label}</Text>
      {options.map((team, i) => {
        const on = !!team && picks[p.match.id] === team;
        return (
          <Pressable
            key={i}
            role="button"
            aria-pressed={on}
            aria-label={team ? t('choose', { team: name(team), match: label }) : t('unknownTeam')}
            disabled={!team}
            onPress={() => team && onPick(team)}
            style={[styles.option, on && styles.optionOn, !team && styles.optionEmpty]}>
            <Text style={[styles.optionText, on && styles.optionTextOn, !team && styles.mutedText]} numberOfLines={1}>
              {team ? name(team) : '…'}
            </Text>
            {on && <Text style={styles.optionTextOn}>✓</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}

function MyPrediction({ bracket, picks, draw, name }: { bracket: PredictionMatch[]; picks: Picks; draw: DrawPredictions; name: (id: string | null) => string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('predictions');
  const score = scorePrediction(bracket, picks);
  const me = draw.leaderboard.find((r) => r.me);
  const champion =
    score.championAlive === true ? t('championAlive') : score.championAlive === false ? t('championOut') : score.championOk ? t('championOk') : t('championMissed');
  const color: Record<PickStatus, string> = { won: colors.accent, lost: colors.danger, live: colors.warning, upcoming: colors.textMuted };
  return (
    <>
      <View style={[styles.dark, styles.place]}>
        {me && <Text style={styles.rank}>{t('rank', { rank: me.rank })}</Text>}
        <View style={styles.flex}>
          {me && <Text style={styles.darkStrong}>{t('placeOf', { count: draw.participants })}</Text>}
          <Text style={styles.darkSmall}>
            {score.decided > 0 ? t('summary', { points: score.points, won: score.won, decided: score.decided }) : t('points', { points: score.points })} · {champion}
          </Text>
        </View>
      </View>
      <View style={styles.card}>
        <Text style={styles.roundTitle} accessibilityRole="header">
          {t('myPicks')}
        </Text>
        {bracket.map((p) => {
          const outcome = pickOutcome(bracket, picks, p.match.id);
          return (
            <View key={p.match.id} style={styles.pickRow}>
              <Text style={styles.pickRowText} numberOfLines={1}>
                <Text style={styles.mutedText}>{t('pickLabel', { phase: p.match.phase, slot: p.match.slot })} · </Text>
                <Text style={styles.strong}>{name(picks[p.match.id] ?? null)}</Text>
              </Text>
              <Text style={[styles.status, { color: color[outcome.status] }]} accessibilityLabel={t('statusLabel', { status: outcome.status })}>
                {outcome.status === 'won' ? '✓ ' : outcome.status === 'lost' ? '✗ ' : ''}
                {t('status', { status: outcome.status, points: outcome.points })}
              </Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

function Leaderboard({ draw }: { draw: DrawPredictions }) {
  const styles = useStyles();
  const t = useTranslations('predictions');
  const [all, setAll] = useState(false);
  const rows = all ? draw.leaderboard : leaderboardPreview(draw.leaderboard);
  const toggle = all || draw.leaderboard.length !== rows.length;
  return (
    <View style={[styles.card, styles.board]}>
      <Text style={[styles.roundTitle, styles.boardTitle]} accessibilityRole="header">
        {t('leaderboard')}
      </Text>
      {rows.length === 0 ? (
        <Text style={[styles.muted, styles.boardPad]}>{t('emptyLeaderboard')}</Text>
      ) : (
        rows.map((r) => (
          <View key={r.rank} style={[styles.boardRow, r.me && styles.boardMe]}>
            <Text style={[styles.boardRank, r.rank <= 3 && styles.accent]}>{r.rank}</Text>
            <Text style={styles.boardName} numberOfLines={1}>
              {r.me ? t('you', { name: r.name }) : r.name}
            </Text>
            <Text style={styles.boardPoints}>{t('points', { points: r.points })}</Text>
          </View>
        ))
      )}
      {toggle && (
        <Text accessibilityRole="button" onPress={() => setAll((v) => !v)} style={[styles.link, styles.boardPad]}>
          {all ? t('seeLess') : t('seeAll', { count: draw.participants })}
        </Text>
      )}
      <Text style={[styles.small, styles.boardPad]}>{t('tieRule')}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  gap: { gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  chipOn: { backgroundColor: c.accent, borderColor: c.accent },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  chipTextOn: { color: c.onAccent },
  dark: { padding: 14, borderRadius: 16, backgroundColor: c.text, gap: 2 },
  darkSmall: { fontFamily: fontFamily.body, fontSize: 12, color: c.background, opacity: 0.75 },
  darkBig: { fontFamily: fontFamily.display, fontSize: 20, color: c.glow },
  darkTitle: { fontFamily: fontFamily.display, fontSize: 20, color: c.background },
  darkStrong: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.background },
  darkScale: { marginTop: 6, fontFamily: fontFamily.body, fontSize: 13, color: c.background },
  place: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16 },
  rank: { fontFamily: fontFamily.display, fontSize: 40, lineHeight: 44, color: c.glow },
  prize: { padding: 12, borderRadius: 14, backgroundColor: c.glow, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text, overflow: 'hidden' },
  signIn: { padding: 14, borderRadius: 18, borderWidth: 2, borderColor: c.accent, backgroundColor: c.card, gap: 8 },
  strong: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  muted: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  mutedText: { color: c.textMuted, fontFamily: fontFamily.body },
  small: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  warning: { padding: 10, borderRadius: 12, backgroundColor: c.warningSurface, borderWidth: 1, borderColor: c.warningBorder, color: c.warning, fontFamily: fontFamily.body, fontSize: 13 },
  button: { minHeight: 46, borderRadius: 23, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  buttonPrimary: { backgroundColor: c.accent, borderColor: c.accent },
  buttonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  buttonPrimaryText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.onAccent },
  round: { gap: 6 },
  roundTitle: { fontFamily: fontFamily.display, fontSize: 15, color: c.text, paddingTop: 4 },
  pickCard: { padding: 8, borderRadius: 14, backgroundColor: c.card, gap: 4 },
  pickLabel: { paddingLeft: 4, fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: c.textMuted },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: c.borderSubtle, backgroundColor: c.card },
  optionOn: { backgroundColor: c.accent, borderColor: c.accent },
  optionEmpty: { borderStyle: 'dashed' },
  optionText: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  optionTextOn: { color: c.onAccent, fontFamily: fontFamily.bodySemiBold, fontSize: 14 },
  champion: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: c.glow },
  trophy: { fontSize: 24 },
  championName: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  validate: { minHeight: 54, borderRadius: 27, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  validateOff: { backgroundColor: c.fieldBorder },
  validateText: { fontFamily: fontFamily.display, fontSize: 14, letterSpacing: 1, color: c.onAccent, textAlign: 'center' },
  cancel: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.textMuted, textAlign: 'center' },
  ok: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent, textAlign: 'center' },
  error: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.danger, textAlign: 'center' },
  card: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: c.card },
  pickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  pickRowText: { flex: 1, fontSize: 14, color: c.text },
  status: { fontFamily: fontFamily.bodySemiBold, fontSize: 14 },
  board: { paddingHorizontal: 0, overflow: 'hidden' },
  boardTitle: { paddingHorizontal: 14 },
  boardPad: { paddingHorizontal: 14, paddingTop: 6 },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  boardMe: { backgroundColor: c.glow },
  boardRank: { width: 24, fontFamily: fontFamily.display, fontSize: 16, color: c.text },
  accent: { color: c.accent },
  boardName: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  boardPoints: { fontFamily: fontFamily.display, fontSize: 16, color: c.text },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
}));
