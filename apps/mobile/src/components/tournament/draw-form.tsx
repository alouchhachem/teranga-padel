import {
  CONSOLATION_MODES,
  SPORTS,
  consolationModeLabel,
  scoreFormatLabel,
  applyPreset,
  applyRulesPreset,
  criteriaRows,
  customFormatFields,
  customFormatStart,
  drawInputFrom,
  drawKindLabel,
  drawKindsFor,
  drawPeriodOptions,
  drawPreview,
  drawSchema,
  drawStepperRows,
  formatDateRange,
  formatOptions,
  isKnockoutPhase,
  matchingPreset,
  matchingRulesPreset,
  moveCriterion,
  needsDrawGoldenPoint,
  normalizeDrawValues,
  officialRulesReminder,
  rulesFields,
  rulesPresetOptions,
  setPhaseFormat,
  stepDrawValue,
  tiebreakField,
  toggleCriterion,
  updateCustomFormat,
  updateRules,
  validateFields,
  withAlpha,
  type CriterionRow,
  type CustomFormatField,
  type DrawFormValues,
  type DrawKind,
  type DrawPhase,
  type ScoreFormat,
  type SportId,
  type StandingCriterion,
} from '@tournois/core';
import { deleteDraw, getDataErrorMessage, saveDraw } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { notifyWaitlist } from '@/lib/waitlist';
import { createThemedStyles, fontFamily } from '@/theme';

import { DateField } from './date-fields';
import { Card, CheckRow, Chip, ErrorText, Muted, PillButton, Screen, ScreenHeader, Segmented, Select, StepperRow } from './ui';

export type DrawFormTournament = { id: string; name: string; sport: SportId; startsOn: string; endsOn: string; courtCount: number };

/** Nouveau tableau / Modifier (maquette Creation-3-Format), adapté au sport du tournoi. */
export function DrawForm({
  tournament,
  drawId,
  initial,
  registeredTeams = 0,
}: {
  tournament: DrawFormTournament;
  drawId: string | null;
  initial: DrawFormValues;
  registeredTeams?: number;
}) {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('draws.form');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const sport = tournament.sport;
  const sheet = SPORTS[sport];
  const context = { sport, startsOn: tournament.startsOn, endsOn: tournament.endsOn };
  const [values, setValues] = useState(initial);
  const [customPhases, setCustomPhases] = useState<DrawPhase[]>(() =>
    (Object.keys(initial.formats) as DrawPhase[]).filter((p) => matchingPreset(sport, p, initial.formats[p]) < 0),
  );
  const periods = drawPeriodOptions(i18n, context);
  const [customDates, setCustomDates] = useState(() => !periods.some((p) => p.start === initial.startsOn && p.end === initial.endsOn));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const update = (patch: Partial<DrawFormValues>) => setValues((v) => normalizeDrawValues({ ...v, ...patch }, sport));
  const setFormat = (phase: DrawPhase, format: ScoreFormat, presetIndex?: number) => setValues((v) => setPhaseFormat(v, sport, phase, format, presetIndex));
  const [customRules, setCustomRules] = useState(() => matchingRulesPreset(initial, sport) < 0);
  const rulesIndex = customRules ? -1 : matchingRulesPreset(values, sport);
  const rows = drawStepperRows(i18n, values, sport);
  const preview = drawPreview(i18n, values, sport, tournament.courtCount);
  const kinds = drawKindsFor(sport);

  const submit = async () => {
    setServerError(null);
    const input = drawInputFrom(values);
    const check = validateFields(drawSchema(context), input);
    if (!check.success) {
      setErrors(check.errors);
      setServerError(t('checkFields'));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const id = await saveDraw(supabase, tournament.id, drawId, check.data);
      // Effectif augmenté : des équipes ont pu sortir de la liste d'attente (e-mail).
      if (drawId) notifyWaitlist(drawId);
      if (drawId) router.back();
      else router.replace({ pathname: '/tournoi/[id]/tableau/[drawId]/equipes', params: { id: tournament.id, drawId: id } });
    } catch (error) {
      setServerError(getDataErrorMessage(error));
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await deleteDraw(supabase, drawId!);
      router.back();
    } catch (error) {
      setServerError(getDataErrorMessage(error));
      setSaving(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          <FormMessage message={serverError} />
          <Button label={drawId ? t('save') : t('create')} onPress={submit} loading={saving} />
        </>
      }>
      <ScreenHeader icon="close" fallback={{ pathname: '/tournoi/[id]/tableaux', params: { id: tournament.id } }} kicker={tournament.name} title={drawId ? t('editTitle') : t('newTitle')} />

      <TextField
        label={t('name')}
        value={values.name}
        onChangeText={(name) => update({ name })}
        error={errors.name}
        placeholder={sheet.participants === 'players' ? t('namePlaceholderPlayers') : t('namePlaceholderTeams')}
      />

      {kinds.length > 1 && (
        <View style={styles.group}>
          <Text style={styles.label}>{t('kind')}</Text>
          <Segmented<DrawKind>
            label={t('kindLabel')}
            value={values.kind}
            options={kinds.map((k) => ({ value: k, label: drawKindLabel(i18n, k) }))}
            onChange={(kind) => update({ kind })}
          />
          {!!drawId && registeredTeams > 0 && <Muted small>{t('singleHint')}</Muted>}
          <ErrorText message={errors.kind} />
        </View>
      )}

      <View style={styles.group}>
        <Text style={styles.label}>{t('period')}</Text>
        <View style={styles.wrap}>
          {periods.map((p) => (
            <Chip
              key={p.label}
              label={p.label}
              selected={!customDates && values.startsOn === p.start && values.endsOn === p.end}
              onPress={() => {
                setCustomDates(false);
                update({ startsOn: p.start, endsOn: p.end });
              }}
            />
          ))}
          <Chip label={t('customDates')} selected={customDates} onPress={() => setCustomDates(true)} />
        </View>
        {customDates && (
          <View style={styles.row}>
            <DateField label={t('from')} value={values.startsOn} min={tournament.startsOn} max={tournament.endsOn} onChange={(startsOn) => update({ startsOn })} />
            <DateField label={t('to')} value={values.endsOn} min={values.startsOn} max={tournament.endsOn} onChange={(endsOn) => update({ endsOn })} />
          </View>
        )}
        <Muted small>{formatDateRange(i18n, values.startsOn, values.endsOn, false)}</Muted>
        <ErrorText message={errors.startsOn ?? errors.endsOn} />
      </View>

      <Text style={styles.h2}>{t('formatTitle')}</Text>
      <Card>
        {[...rows.format, ...rows.timing].map((row, i, all) => (
          <StepperRow
            key={row.key}
            label={row.label}
            hint={row.hint}
            value={row.value}
            min={row.min}
            max={row.max}
            last={i === all.length - 1}
            onStep={(dir) => setValues((v) => stepDrawValue(v, sport, row.key, dir))}
          />
        ))}
      </Card>
      <ErrorText message={errors.poolCount ?? errors.qualifiedCount ?? errors.matchMinutes} />

      <View style={styles.summary} accessibilityLiveRegion="polite">
        <Text style={styles.summaryKicker}>{t('thisDraw').toLocaleUpperCase(i18n.locale)}</Text>
        <Text style={styles.summaryTitle}>{preview.summary}</Text>
        <Text style={styles.summaryText}>{preview.knockout}</Text>
        <Text style={styles.summarySmall}>{preview.estimate}</Text>
      </View>

      <Text style={styles.h2}>{t('phaseFormatsTitle')}</Text>
      <Muted small>{t('phaseFormatsHint')}</Muted>
      <Card>
        {preview.phases.map((p) => {
          const format = values.formats[p.phase];
          const custom = customPhases.includes(p.phase);
          const presetIndex = custom ? -1 : matchingPreset(sport, p.phase, format);
          const knockout = isKnockoutPhase(p.phase);
          const tiebreak = tiebreakField(i18n, format, sport, knockout);
          return (
            <View key={p.phase} style={styles.phase}>
              <View style={styles.between}>
                <Text style={styles.phaseName}>{p.label}</Text>
                <Text style={styles.small}>{p.matches}</Text>
              </View>
              <Select
                label={t('phaseFormatLabel', { phase: p.label })}
                value={presetIndex < 0 ? 'custom' : String(presetIndex)}
                options={[...formatOptions(i18n, sport, p.phase).map((o) => ({ value: String(o.index), label: o.label })), { value: 'custom', label: t('custom') }]}
                onChange={(value) => {
                  if (value === 'custom') {
                    setCustomPhases((list) => [...list.filter((x) => x !== p.phase), p.phase]);
                    setFormat(p.phase, customFormatStart(sport, format));
                  } else {
                    setCustomPhases((list) => list.filter((x) => x !== p.phase));
                    setFormat(p.phase, applyPreset(sport, p.phase, Number(value), format), Number(value));
                  }
                }}
              />
              {presetIndex < 0 && format && (
                <View style={styles.custom}>
                  {customFormatFields(i18n, format, sport, knockout).map((field) => (
                    <FieldControl key={field.key} field={field} inset onChange={(key, value) => setFormat(p.phase, updateCustomFormat(format, key, value))} />
                  ))}
                </View>
              )}
              {tiebreak && format && <FieldControl field={tiebreak} label={t('ifTiedPhase', { phase: p.label })} onChange={(key, value) => setFormat(p.phase, updateCustomFormat(format, key, value))} />}
              <ErrorText message={errors[`formats.${p.phase}`]} />
            </View>
          );
        })}
        {sheet.participants === 'players' ? (
          needsDrawGoldenPoint(values, sport) && (
            <CheckRow
              label={t('goldenPointLegacy')}
              hint={t('goldenPointHint')}
              checked={values.goldenPoint}
              onChange={(goldenPoint) => update({ goldenPoint })}
              last
            />
          )
        ) : sheet.scoring === 'sets_points' ? null : (
          <View style={styles.note}>
            <Muted small>
              {sheet.allowsDraw ? t('drawAllowed') : t('drawNotAllowed')}
            </Muted>
          </View>
        )}
      </Card>

      <Text style={styles.h2}>{t('rankingTitle')}</Text>
      <Muted small>{t('rankingHint')}</Muted>
      <Card>
        <View style={styles.phase}>
          <Text style={styles.phaseName}>{t('rulesLabel')}</Text>
          <Select
            label={t('rulesLabel')}
            value={rulesIndex < 0 ? 'custom' : String(rulesIndex)}
            options={[...rulesPresetOptions(i18n, sport).map((o) => ({ value: String(o.index), label: o.label })), { value: 'custom', label: t('rulesCustom') }]}
            onChange={(value) => {
              if (value === 'custom') {
                setCustomRules(true);
                // Tableau d'origine : ses règles deviennent explicites pour être modifiées.
                setValues((v) => updateRules(v, sport, 'win', v.pointsWin));
              } else {
                setCustomRules(false);
                setValues((v) => applyRulesPreset(v, sport, Number(value)));
              }
            }}
          />
          <Muted small>{officialRulesReminder(i18n, sport)}</Muted>
          {rulesIndex < 0 && (
            <View style={styles.custom}>
              {rulesFields(i18n, values, sport).map((field) => (
                <FieldControl key={field.key} field={field} inset onChange={(key, value) => setValues((v) => updateRules(v, sport, key, value))} />
              ))}
            </View>
          )}
          <ErrorText message={errors.pointsWin ?? errors.pointsDraw ?? errors.standing} />
        </View>
        <View style={[styles.phase, styles.last]}>
          <Text style={styles.phaseName}>{t('criteriaTitle')}</Text>
          <Muted small>{t('criteriaHint')}</Muted>
          <CriteriaEditor
            rows={criteriaRows(i18n, values, sport)}
            onMove={(criterion, dir) => setValues((v) => moveCriterion(v, sport, criterion, dir))}
            onToggle={(criterion) => setValues((v) => toggleCriterion(v, sport, criterion))}
          />
        </View>
      </Card>

      <Text style={styles.h2}>{i18n.t('core.consolation.title')}</Text>
      <Muted small>{t('consolationHint')}</Muted>
      <Card>
        <View style={styles.phase}>
          <Text style={styles.phaseName}>{t('consolationLabel')}</Text>
          <Select
            label={t('consolationLabel')}
            value={values.consolation ?? 'none'}
            options={CONSOLATION_MODES.map((mode) => ({ value: mode, label: consolationModeLabel(i18n, mode) }))}
            onChange={(consolation) => update({ consolation })}
          />
          {values.consolation !== 'none' && !preview.consolationPhases.length && <Muted small>{t('consolationEmpty')}</Muted>}
        </View>
        {preview.consolationPhases.map((p) => {
          const format = values.consolationFormats?.[p.phase];
          const presetIndex = matchingPreset(sport, p.phase, format);
          const label = i18n.t('core.consolation.match', { match: p.label });
          return (
            <View key={p.phase} style={styles.phase}>
              <Text style={styles.phaseName}>{label}</Text>
              <Select
                label={label}
                value={presetIndex < 0 ? 'current' : String(presetIndex)}
                options={[
                  ...(presetIndex < 0 && format ? [{ value: 'current', label: scoreFormatLabel(i18n, format, sport) }] : []),
                  ...formatOptions(i18n, sport, p.phase).map((o) => ({ value: String(o.index), label: o.label })),
                ]}
                onChange={(value) =>
                  value !== 'current' &&
                  setValues((v) => normalizeDrawValues({ ...v, consolationFormats: { ...v.consolationFormats, [p.phase]: applyPreset(sport, p.phase, Number(value), format) } }, sport))
                }
              />
              <ErrorText message={errors[`consolationFormats.${p.phase}`]} />
            </View>
          );
        })}
      </Card>

      <Text style={styles.h2}>{t('registrationsTitle')}</Text>
      <Card>
        <CheckRow label={t('manualEntry')} hint={t('manualEntryHint')} checked disabled />
        <CheckRow
          label={t('registrationLink')}
          hint={t('registrationLinkHint')}
          checked={values.registrationLink}
          onChange={(registrationLink) => update({ registrationLink })}
          last
        />
      </Card>

      {!!drawId &&
        (confirmDelete ? (
          <Card style={styles.deleteCard}>
            <Text style={styles.body}>{t('deleteConfirm', { teams: registeredTeams })}</Text>
            <View style={styles.row}>
              <PillButton label={common('delete')} onPress={remove} disabled={saving} />
              <PillButton label={common('cancel')} variant="outline" onPress={() => setConfirmDelete(false)} />
            </View>
          </Card>
        ) : (
          <Text accessibilityRole="button" onPress={() => setConfirmDelete(true)} style={styles.delete}>
            {t('delete')}
          </Text>
        ))}
    </Screen>
  );
}

/** Ordre de départage : critères retenus (monter, descendre, retirer), puis ceux à ajouter. */
function CriteriaEditor({
  rows,
  onMove,
  onToggle,
}: {
  rows: CriterionRow[];
  onMove: (criterion: StandingCriterion, direction: -1 | 1) => void;
  onToggle: (criterion: StandingCriterion) => void;
}) {
  const styles = useStyles();
  const t = useTranslations('draws.form');
  const active = rows.filter((r) => r.active);
  const unused = rows.filter((r) => !r.active);
  const small = (label: string, text: string, disabled: boolean, onPress: () => void) => (
    <Text
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[styles.small32, disabled && styles.disabled]}>
      {text}
    </Text>
  );
  return (
    <View style={styles.group}>
      {active.map((r, i) => (
        <View key={r.criterion} style={styles.criterion}>
          <Text style={styles.criterionNumber}>{r.position}</Text>
          <Text style={styles.criterionLabel}>{r.label}</Text>
          {small(t('moveUp', { criterion: r.label }), '↑', i === 0, () => onMove(r.criterion, -1))}
          {small(t('moveDown', { criterion: r.label }), '↓', i === active.length - 1, () => onMove(r.criterion, 1))}
          {small(t('criterionRemoveLabel', { criterion: r.label }), '✕', active.length === 1, () => onToggle(r.criterion))}
        </View>
      ))}
      {unused.length > 0 && (
        <>
          <Text style={styles.small}>{t('criteriaUnused').toLocaleUpperCase()}</Text>
          <View style={styles.wrap}>
            {unused.map((r) => (
              <Chip key={r.criterion} label={`+ ${r.label}`} selected={false} onPress={() => onToggle(r.criterion)} />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

function FieldControl({ field, label, inset, onChange }: { field: CustomFormatField; label?: string; inset?: boolean; onChange: (key: string, value: number | string | boolean) => void }) {
  const styles = useStyles();
  if (field.kind === 'stepper') {
    return (
      <StepperRow
        label={field.label}
        value={field.value}
        suffix={field.suffix}
        min={field.min}
        max={field.max}
        last
        onStep={(dir) => onChange(field.key, Math.min(field.max, Math.max(field.min, field.value + dir * field.step)))}
      />
    );
  }
  if (field.kind === 'toggle') return <CheckRow label={field.label} checked={field.value} onChange={(v) => onChange(field.key, v)} last />;
  return (
    <View style={[styles.selectRow, inset && styles.inset]}>
      <Text style={styles.selectLabel}>{field.label}</Text>
      <View style={styles.flex}>
        <Select label={label ?? field.label} value={field.value} options={field.options} onChange={(v) => onChange(field.key, v)} />
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  group: { gap: 8 },
  row: { flexDirection: 'row', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  h2: { fontFamily: fontFamily.display, fontSize: 22, lineHeight: 27, color: c.text, marginTop: 6 },
  summary: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 18, backgroundColor: c.accent, gap: 6 },
  summaryKicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: withAlpha(c.onAccent, 0.8) },
  summaryTitle: { fontFamily: fontFamily.display, fontSize: 18, lineHeight: 22, color: c.onAccent },
  summaryText: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.onAccent },
  summarySmall: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: withAlpha(c.onAccent, 0.8) },
  phase: { gap: 6, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  phaseName: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  small: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  custom: { borderRadius: 12, backgroundColor: c.background, paddingVertical: 2 },
  selectRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  inset: { paddingLeft: 16, paddingRight: 8 },
  selectLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  note: { paddingVertical: 12, paddingHorizontal: 16 },
  last: { borderBottomWidth: 0 },
  criterion: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, backgroundColor: c.background, paddingVertical: 6, paddingLeft: 12, paddingRight: 6 },
  criterionNumber: { width: 18, fontFamily: fontFamily.display, fontSize: 15, color: c.accent },
  criterionLabel: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  small32: {
    width: 36,
    height: 36,
    lineHeight: 34,
    textAlign: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
    overflow: 'hidden',
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 15,
    color: c.text,
  },
  disabled: { opacity: 0.3 },
  body: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  deleteCard: { padding: 14, gap: 10, borderWidth: 1, borderColor: c.danger },
  delete: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
}));
