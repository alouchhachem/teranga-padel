import {
  capitalize,
  checkScore,
  normalizeScore,
  rowMax,
  scoreRows,
  scoreToInput,
  tiebreakInputs,
  tiebreakLabel,
  type MatchFinish,
  type MatchScore,
  type ScoreFormat,
  type Side,
  type SportId,
} from '@tournois/core';
import type { MatchResultInput } from '@tournois/supabase';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { webNoOutline } from '@/components/form';
import { CheckIcon } from '@/components/icons';
import { ErrorText, Segmented } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type Team = { id: string; name: string };

/**
 * Saisie du score final selon le format de la phase (maquette Score-Final) : sets en jeux ou en points,
 * super tie-break, buts / points avec prolongation et tirs au but ; forfait et abandon.
 */
export function ScoreForm({
  format,
  sport,
  knockout,
  allowsDraw,
  teamA,
  teamB,
  initial,
  submitLabel,
  note,
  onSubmit,
}: {
  format: ScoreFormat;
  sport: SportId;
  knockout: boolean;
  allowsDraw: boolean;
  teamA: Team;
  teamB: Team;
  initial?: { score: MatchScore | null; finish: MatchFinish | null; winner: string | null } | null;
  submitLabel: string;
  note?: string;
  onSubmit: (input: MatchResultInput) => Promise<{ ok: boolean; error?: string }>;
}) {
  const t = useTranslations('scores.form');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const styles = useStyles();
  const { colors } = useTheme();
  const [score, setScore] = useState<MatchScore>(() => scoreToInput(format, initial?.score ?? null));
  const [finish, setFinish] = useState<MatchFinish>(initial?.finish ?? 'played');
  const [loser, setLoser] = useState<Side | null>(
    initial?.finish && initial.finish !== 'played' && initial.winner ? (initial.winner === teamA.id ? 'b' : 'a') : null,
  );
  const [chosen, setChosen] = useState<Side | null>(initial?.finish === 'played' && initial.winner ? (initial.winner === teamA.id ? 'a' : 'b') : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const opts = { knockout, allowsDraw, sport };
  const normalized = normalizeScore(format, score);
  const tb = tiebreakInputs(format, score, opts);
  const check =
    finish === 'played'
      ? checkScore(format, normalized, { ...opts, chosen: tb.chooseQualified ? chosen : null })
      : checkScore(format, normalized, { ...opts, finish, chosen: loser ? (loser === 'a' ? 'b' : 'a') : null });
  const name = (side: Side) => (side === 'a' ? teamA.name : teamB.name);
  const rows = scoreRows(format);

  const setCell = (row: number, side: 0 | 1, value: number, max: number) => {
    if (score.kind !== 'sets') return;
    const sets = score.sets.map((p) => [...p] as [number, number]);
    sets[row][side] = Math.max(0, Math.min(max, Math.round(value) || 0));
    setScore({ kind: 'sets', sets });
  };
  const setGoals = (patch: Partial<Extract<MatchScore, { kind: 'goals' }>>) => {
    if (score.kind === 'goals') setScore({ ...score, ...patch });
  };

  const submit = async () => {
    if (!check.ok) return setError(check.error);
    setError(null);
    setBusy(true);
    const winner = check.winner ? (check.winner === 'a' ? teamA.id : teamB.id) : null;
    const result = await onSubmit({ score: finish === 'walkover' ? null : normalized, finish, winner });
    setBusy(false);
    if (!result.ok) setError(result.error ?? 'errors.data.unknown');
  };

  const banner = (() => {
    if (finish !== 'played') {
      if (!loser) return { ok: false, title: t('incompleteTitle'), text: t(finish === 'walkover' ? 'chooseWalkover' : 'chooseRetired') };
      return { ok: true, title: t('winnerTitle'), text: t(finish === 'walkover' ? 'walkoverWinner' : 'retiredWinner', { team: name(loser === 'a' ? 'b' : 'a') }) };
    }
    if (!check.ok) return { ok: false, title: t('incompleteTitle'), text: errorText(check.error) };
    if (!check.winner) return { ok: true, title: t('drawTitle'), text: t('drawText') };
    const sets = 'sets' in check && check.sets ? check.sets : null;
    return {
      ok: true,
      title: t('winnerTitle'),
      text: sets ? t('winnerSets', { team: name(check.winner), won: Math.max(...sets), lost: Math.min(...sets) }) : t('winnerText', { team: name(check.winner) }),
    };
  })();

  const stepper = (label: string, value: number, max: number, onChange: (v: number) => void, highlight = false) => (
    <View style={[styles.stepper, highlight && styles.stepperOn]}>
      <Pressable accessibilityRole="button" accessibilityLabel={common('decrease', { label })} onPress={() => onChange(value - 1)} style={styles.stepButton}>
        <Text style={styles.stepSign}>−</Text>
      </Pressable>
      <TextInput
        accessibilityLabel={label}
        keyboardType="number-pad"
        value={String(value)}
        onChangeText={(text) => onChange(Number(text.replace(/\D/g, '')) || 0)}
        style={[styles.stepValue, webNoOutline]}
        selectTextOnFocus
      />
      <Pressable accessibilityRole="button" accessibilityLabel={common('increase', { label })} onPress={() => onChange(Math.min(max, value + 1))} style={styles.stepButton}>
        <Text style={styles.stepSign}>+</Text>
      </Pressable>
    </View>
  );

  const chooser = (value: Side | null, onChange: (s: Side) => void, label: string) => (
    <View style={styles.block}>
      <Text style={styles.label}>{label}</Text>
      <View role="radiogroup" aria-label={label} style={styles.row}>
        {(['a', 'b'] as const).map((side) => (
          <Pressable key={side} role="radio" aria-checked={value === side} onPress={() => onChange(side)} style={[styles.choice, value === side && styles.choiceOn]}>
            <Text style={[styles.choiceText, value === side && styles.choiceTextOn]} numberOfLines={2}>
              {name(side)}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <Segmented
        label={t('finishLabel')}
        value={finish}
        options={(['played', 'walkover', 'retired'] as const).map((f) => ({ value: f, label: t(`finish.${f}`) }))}
        onChange={(f) => {
          setFinish(f);
          setError(null);
        }}
      />
      {finish !== 'played' && chooser(loser, setLoser, t(finish === 'walkover' ? 'whoWalkover' : 'whoRetired'))}
      {finish !== 'walkover' && (
        <View style={styles.block}>
          <View style={styles.grid}>
            <View style={styles.rowLabel} />
            <Text style={styles.teamHead} numberOfLines={2}>
              {teamA.name}
            </Text>
            <Text style={styles.teamHead} numberOfLines={2}>
              {teamB.name}
            </Text>
          </View>
          {score.kind === 'sets' ? (
            rows.map((row, i) => {
              const pair = score.sets[i] ?? [0, 0];
              const max = rowMax(row);
              const label = t('set', { n: i + 1 });
              return (
                <View key={i} style={styles.grid}>
                  <View style={styles.rowLabel}>
                    <Text style={styles.label}>{format.type === 'super_tiebreak' ? t('hint.superTiebreak') : label}</Text>
                    <Text style={styles.hint}>{t(`hint.${row.kind}`)}</Text>
                  </View>
                  {stepper(`${label}, ${teamA.name}`, pair[0], max, (v) => setCell(i, 0, v, max), pair[0] > pair[1])}
                  {stepper(`${label}, ${teamB.name}`, pair[1], max, (v) => setCell(i, 1, v, max), pair[1] > pair[0])}
                </View>
              );
            })
          ) : (
            <>
              <View style={styles.grid}>
                <View style={styles.rowLabel}>
                  <Text style={styles.label}>{t('timedLabel', { sport })}</Text>
                </View>
                {stepper(teamA.name, score.a, 999, (v) => setGoals({ a: Math.max(0, v) }), score.a > score.b)}
                {stepper(teamB.name, score.b, 999, (v) => setGoals({ b: Math.max(0, v) }), score.b > score.a)}
              </View>
              {sport === 'rugby' && (
                <View style={styles.grid}>
                  <View style={styles.rowLabel}>
                    <Text style={styles.label}>{t('tries')}</Text>
                  </View>
                  {stepper(t('triesOf', { team: teamA.name }), score.tries?.[0] ?? 0, 99, (v) => setGoals({ tries: [Math.max(0, v), score.tries?.[1] ?? 0] }))}
                  {stepper(t('triesOf', { team: teamB.name }), score.tries?.[1] ?? 0, 99, (v) => setGoals({ tries: [score.tries?.[0] ?? 0, Math.max(0, v)] }))}
                </View>
              )}
              {tb.extraTime && (
                <Pressable role="checkbox" aria-checked={!!score.extraTime} onPress={() => setGoals({ extraTime: !score.extraTime })} style={styles.check}>
                  <View style={[styles.box, score.extraTime && styles.boxOn]}>{score.extraTime && <CheckIcon size={14} color={colors.onAccent} />}</View>
                  <Text style={styles.label}>{t('extraTime')}</Text>
                </Pressable>
              )}
              {(tb.shootout || (!!score.shootout && score.a === score.b)) && (
                <View style={styles.grid}>
                  <View style={styles.rowLabel}>
                    <Text style={styles.label}>{capitalize(tiebreakLabel(i18n, 'penalties', sport), i18n.locale)}</Text>
                  </View>
                  {stepper(`${teamA.name} (${tiebreakLabel(i18n, 'penalties', sport)})`, score.shootout?.[0] ?? 0, 99, (v) =>
                    setGoals({ shootout: [Math.max(0, v), score.shootout?.[1] ?? 0] }),
                  )}
                  {stepper(`${teamB.name} (${tiebreakLabel(i18n, 'penalties', sport)})`, score.shootout?.[1] ?? 0, 99, (v) =>
                    setGoals({ shootout: [score.shootout?.[0] ?? 0, Math.max(0, v)] }),
                  )}
                </View>
              )}
              {tb.chooseQualified && chooser(chosen, setChosen, t('qualified'))}
            </>
          )}
        </View>
      )}
      <View style={[styles.banner, banner.ok ? styles.bannerOk : styles.bannerWarn]} accessibilityLiveRegion="polite">
        <Text style={[styles.bannerTitle, banner.ok ? styles.onAccent : styles.warn]}>{banner.title.toLocaleUpperCase(i18n.locale)}</Text>
        <Text style={[styles.bannerText, banner.ok ? styles.onAccent : styles.warn]}>{banner.text}</Text>
      </View>
      {!!note && <Text style={styles.hint}>{note}</Text>}
      <ErrorText message={error} />
      <Button label={submitLabel} onPress={submit} loading={busy} />
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { gap: 14 },
  block: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  grid: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { width: 68 },
  teamHead: { flex: 1, textAlign: 'center', fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  hint: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: 14, backgroundColor: c.card, borderWidth: 2, borderColor: 'transparent' },
  stepperOn: { borderColor: c.accent },
  stepButton: { width: 36, height: 48, alignItems: 'center', justifyContent: 'center' },
  stepSign: { fontFamily: fontFamily.bodySemiBold, fontSize: 20, color: c.accent },
  stepValue: { flex: 1, minWidth: 0, textAlign: 'center', fontFamily: fontFamily.display, fontSize: 22, color: c.text, paddingVertical: 4 },
  choice: { flex: 1, minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  choiceOn: { backgroundColor: c.accent, borderColor: c.accent },
  choiceText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text, textAlign: 'center' },
  choiceTextOn: { color: c.onAccent },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: c.card },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: c.accent, borderColor: c.accent },
  banner: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, gap: 2 },
  bannerOk: { backgroundColor: c.accent },
  bannerWarn: { backgroundColor: c.warningSurface, borderWidth: 1, borderColor: c.warningBorder },
  bannerTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1 },
  bannerText: { fontFamily: fontFamily.display, fontSize: 18, lineHeight: 22 },
  onAccent: { color: c.onAccent },
  warn: { color: c.warning },
}));
