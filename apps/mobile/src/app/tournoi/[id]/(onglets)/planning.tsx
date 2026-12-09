import {
  PLANNING_ROW_MINUTES,
  autoSchedule,
  boardPlanning,
  canScore as teamsKnown,
  conflictLabel,
  defaultPlanningDay,
  delayPlan,
  drawColor,
  formatDateLong,
  layoutLanes,
  matchDuration,
  matchSides,
  matchStage,
  minutesToTime,
  nowLocal,
  phaseLabel,
  placementConflicts,
  planningConflicts,
  planningRows,
  planningScale,
  roundUp,
  unscheduledMatches,
  withAlpha,
  type BoardMatch,
  type Conflict,
  type Placement,
} from '@tournois/core';
import { getDataErrorMessage, scheduleMatches, setDayHours, setDrawsMatchMinutes, type BoardContext, type ScheduleItem } from '@tournois/supabase';

import { useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { StartMatchButton } from '@/components/tournament/start-match-button';
import { CallTeamsButton } from '@/components/calls/call-teams-button';
import { LoadState, PillButton, Screen, ScreenHeader, Select } from '@/components/tournament/ui';
import { useScreenTopPadding } from '@/components/auth-screen';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useBoard, useRouteParam } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Couleur des matchs terminés sur la frise (lisible avec du texte blanc). */
const FINISHED_GRAY = '#6E7673';

const COL = 104;

type Sheet = { kind: 'place'; matchId: string; courtId: string; start: number; duration: number | null } | { kind: 'auto' } | { kind: 'delay' } | null;

/** Planning (maquette Planning-Mobile) : frise d'un jour, matchs à placer, placement, automatique, retard. */
export default function PlanningScreen() {
  const id = useRouteParam('id');
  const focus = useRouteParam('match');
  const t = useTranslations('planning');
  const { data: board, loading, error, reload } = useBoard(id);
  if (!board) {
    return (
      <Screen>
        <ScreenHeader icon={null} title={t('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  return <PlanningView key={focus} board={board} focus={focus || null} reload={reload} />;
}

function PlanningView({ board, focus, reload }: { board: BoardContext; focus: string | null; reload: () => void }) {
  const styles = useStyles();
  const t = useTranslations('planning');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const paddingTop = useScreenTopPadding();
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const conflicts = useMemo(() => planningConflicts(ctx), [ctx]);
  const canEdit = canEditTournament(board.myRole);
  /** Organisateur, co-organisateur ou arbitre : peut démarrer un match. */
  const canStart = !!board.myRole;
  const [startFor, setStartFor] = useState<string | null>(null);
  const days = board.days;
  // Ouverture directe d'un match (« Changer de terrain » depuis la liste des matchs).
  const focused = focus && canEdit ? board.matches.find((m) => m.id === focus) : undefined;
  const [day, setDay] = useState(() => focused?.day ?? defaultPlanningDay(days.map((d) => d.day), nowLocal().day));
  const [drawFilter, setDrawFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(() =>
    focused
      ? {
          kind: 'place',
          matchId: focused.id,
          courtId: focused.courtId ?? board.courts[0]?.id ?? '',
          start: focused.start ?? days.find((d) => d.day === focused.day)?.first ?? days[0]?.first ?? 540,
          duration: focused.customDuration,
        }
      : null,
  );
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map(board.matches.map((m) => [m.id, m])), [board.matches]);
  const info = days.find((d) => d.day === day) ?? null;
  const index = days.findIndex((d) => d.day === day);
  const courtName = (cid: string | null) => board.courts.find((c) => c.id === cid)?.name ?? '';
  const describe = {
    other: (oid: string) => {
      const m = byId.get(oid);
      if (!m || m.start === null) return null;
      return { court: courtName(m.courtId), start: minutesToTime(m.start), end: minutesToTime(m.start + matchDuration(ctx, m)), number: m.number };
    },
    teamName: (tid: string) => matchSides(i18n, board, { teamA: tid, teamB: null, sourceA: null, sourceB: null }).a.text,
    day: info ? { first: minutesToTime(info.first), last: minutesToTime(info.last) } : null,
  };
  const conflictText = (c: Conflict) => conflictLabel(i18n, c, describe);


  const dayMatches = board.matches.filter((m) => m.day === day && m.courtId && m.start !== null && m.status !== 'cancelled');
  const maxDuration = Math.max(60, ...board.draws.map((d) => d.matchMinutes));
  const rows = info ? planningRows(info, maxDuration) : [];
  const gridStart = Math.min(rows[0] ?? 0, ...dayMatches.map((m) => Math.floor(m.start! / 30) * 30));
  const gridEnd = Math.max((rows[rows.length - 1] ?? 0) + PLANNING_ROW_MINUTES, ...dayMatches.map((m) => m.start! + matchDuration(ctx, m)));
  const lines: number[] = [];
  for (let x = gridStart; x < gridEnd; x += PLANNING_ROW_MINUTES) lines.push(x);
  // Échelle : assez haute pour lire le match le plus court du jour ; matchs en conflit côte à côte.
  const PX = planningScale(Math.min(...board.draws.map((d) => d.matchMinutes), ...dayMatches.map((m) => matchDuration(ctx, m))), 34, 44);
  const ROW = PLANNING_ROW_MINUTES * PX;
  const lanes = new Map(
    board.courts.flatMap((c) => [
      ...layoutLanes(dayMatches.filter((m) => m.courtId === c.id).map((m) => ({ id: m.id, start: m.start!, end: m.start! + matchDuration(ctx, m) }))),
    ]),
  );
  const toPlace = unscheduledMatches(board).filter((m) => !drawFilter || m.drawId === drawFilter);
  const filteredDraws = drawFilter ? board.draws.filter((d) => d.id === drawFilter) : board.draws;
  const std = filteredDraws[0]?.matchMinutes ?? 60;

  const write = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      setMessage({ ok: true, text: success });
      setSheet(null);
      setSelected(null);
      reload();
    } catch (e) {
      setMessage({ ok: false, text: errorText(getDataErrorMessage(e)) });
    }
    setBusy(false);
  };
  const save = (items: ScheduleItem[], success: string) => write(() => scheduleMatches(supabase, board.tournament.id, items), success);

  function suggestion(m: BoardMatch) {
    if (m.courtId && m.start !== null && m.day === day) return { courtId: m.courtId, start: m.start };
    if (info) {
      const single = { ...ctx, days: [info], matches: ctx.matches.map((x) => (x.id === m.id ? { ...x, placement: null } : x)).filter((x) => x.placement || x.id === m.id) };
      const p = autoSchedule(single, { scope: { drawId: m.drawId, phase: m.phase } }).placements[0];
      if (p) return { courtId: p.placement.courtId, start: p.placement.start };
    }
    return { courtId: board.courts[0]?.id ?? '', start: info?.first ?? 540 };
  }
  function openPlace(m: BoardMatch, at?: { courtId: string; start: number }) {
    if (!canEdit) {
      if (canStart && m.courtId) setStartFor(m.id);
      return;
    }
    if (m.day && m.day !== day && !at) setDay(m.day);
    const s = at ?? suggestion(m);
    setSheet({ kind: 'place', matchId: m.id, courtId: s.courtId, start: s.start, duration: m.customDuration });
  }

  const msg = message ?? { ok: true, text: canEdit ? (selected ? t('pickLineMobile') : t('helpMobile')) : t('readOnly') };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop }]} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={styles.kicker}>{board.tournament.name.toLocaleUpperCase(i18n.locale)}</Text>
          <Text style={styles.title} accessibilityRole="header">
            {t('title')}
          </Text>
        </View>
        <View style={styles.dayRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('previousDay')} disabled={index <= 0} onPress={() => setDay(days[index - 1].day)} style={[styles.round, index <= 0 && styles.faded]}>
            <Text style={styles.roundText}>←</Text>
          </Pressable>
          <Text style={styles.dayLabel}>{day ? formatDateLong(i18n.locale, day) : '—'}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('nextDay')}
            disabled={index < 0 || index >= days.length - 1}
            onPress={() => setDay(days[index + 1].day)}
            style={[styles.round, (index < 0 || index >= days.length - 1) && styles.faded]}>
            <Text style={styles.roundText}>→</Text>
          </Pressable>
        </View>
        {canEdit && (
          <View style={styles.card}>
            <View style={styles.flex}>
              <Text style={styles.strong}>{drawFilter ? t('standardOne', { draw: filteredDraws[0]?.name ?? '' }) : t('standardAll')}</Text>
              <Text style={styles.small}>{t('standardHint')}</Text>
            </View>
            <Stepper
              label={t('standardAll')}
              value={t('minutes', { minutes: std })}
              onMinus={() => write(() => setDrawsMatchMinutes(supabase, filteredDraws.map((d) => d.id), Math.max(5, std - 5)), t('standardSaved'))}
              onPlus={() => write(() => setDrawsMatchMinutes(supabase, filteredDraws.map((d) => d.id), Math.min(240, std + 5)), t('standardSaved'))}
            />
          </View>
        )}
        {canEdit && info && (
          <View style={styles.card}>
            <Text style={[styles.strong, styles.flex]}>{t('hours.label')}</Text>
            <Stepper
              label={t('hours.first')}
              value={minutesToTime(info.first)}
              onMinus={() => write(() => setDayHours(supabase, board.tournament.id, info.day, minutesToTime(info.first - 30), minutesToTime(info.last)), t('hours.saved'))}
              onPlus={() => write(() => setDayHours(supabase, board.tournament.id, info.day, minutesToTime(info.first + 30), minutesToTime(info.last)), t('hours.saved'))}
            />
            <Stepper
              label={t('hours.last')}
              value={minutesToTime(info.last)}
              onMinus={() => write(() => setDayHours(supabase, board.tournament.id, info.day, minutesToTime(info.first), minutesToTime(info.last - 30)), t('hours.saved'))}
              onPlus={() => write(() => setDayHours(supabase, board.tournament.id, info.day, minutesToTime(info.first), minutesToTime(Math.min(23 * 60 + 55, info.last + 30))), t('hours.saved'))}
            />
          </View>
        )}
        {canEdit && (
          <View style={styles.actions}>
            <PillButton label={t('auto.open')} onPress={() => setSheet({ kind: 'auto' })} grow />
            <PillButton label={t('delay.open')} variant="outline" disabled={!dayMatches.length} onPress={() => setSheet({ kind: 'delay' })} grow />
          </View>
        )}
        <Text style={[styles.message, msg.ok ? styles.messageOk : styles.messageErr]} accessibilityLiveRegion="polite">
          {msg.text}
        </Text>

        <ScrollView horizontal style={styles.gridCard} contentContainerStyle={{ minWidth: 48 + board.courts.length * COL }}>
          <View>
            <View style={styles.gridHead}>
              <View style={styles.timeCol} />
              {board.courts.map((c) => (
                <Text key={c.id} style={styles.courtHead} numberOfLines={1}>
                  {c.name}
                </Text>
              ))}
            </View>
            <View style={styles.gridBody}>
              <View style={[styles.timeCol, { height: lines.length * ROW }]}>
                {lines.map((x, i) => (
                  <Text key={x} style={[styles.timeLabel, x % 60 === 0 && styles.timeHour, { top: i * ROW }]}>
                    {minutesToTime(x)}
                  </Text>
                ))}
              </View>
              {board.courts.map((c) => (
                <View key={c.id} style={[styles.courtCol, { height: lines.length * ROW }]}>
                  {lines.map((x, i) => (
                    <Pressable
                      key={x}
                      accessibilityRole="button"
                      accessibilityLabel={`${c.name}, ${minutesToTime(x)}`}
                      disabled={!selected}
                      onPress={() => selected && openPlace(byId.get(selected)!, { courtId: c.id, start: x < (info?.first ?? 0) ? (info?.first ?? x) : x })}
                      style={[styles.slot, { top: i * ROW, height: ROW }, x % 60 === 0 ? styles.slotHour : styles.slotHalf, selected && styles.slotOn]}
                    />
                  ))}
                  {dayMatches
                    .filter((m) => m.courtId === c.id)
                    .map((m) => {
                      const d = matchDuration(ctx, m);
                      const sides = matchSides(i18n, board, m);
                      const conflict = conflicts.has(m.id);
                      const live = m.status === 'in_progress';
                      return (
                        <Pressable
                          key={m.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${live ? `${t('live')} · ` : ''}${t('blockLabel', { a: sides.a.text, b: sides.b.text, start: minutesToTime(m.start!), end: minutesToTime(m.start! + d) })}`}
                          onPress={() => openPlace(m)}
                          style={[
                            styles.block,
                            {
                              top: (m.start! - gridStart) * PX + 1,
                              height: d * PX - 2,
                              left: 3 + ((lanes.get(m.id)?.lane ?? 0) * (COL - 6)) / (lanes.get(m.id)?.lanes ?? 1),
                              width: (COL - 6) / (lanes.get(m.id)?.lanes ?? 1) - 2,
                              backgroundColor: m.status === 'finished' ? FINISHED_GRAY : drawColor(board, m.drawId),
                            },
                            conflict ? styles.blockConflict : live ? styles.blockLive : m.customDuration ? styles.blockCustom : null,
                          ]}>
                          {live && (
                            <View style={styles.liveBadge}>
                              <View style={styles.liveDot} />
                              <Text style={styles.liveText} numberOfLines={1}>
                                {t('live')}
                              </Text>
                            </View>
                          )}
                          <Text style={styles.blockTime} numberOfLines={1}>
                            {conflict ? '⚠ ' : ''}
                            {minutesToTime(m.start!)}–{minutesToTime(m.start! + d)}
                          </Text>
                          <Text style={styles.blockText} numberOfLines={1}>
                            {sides.a.text}
                          </Text>
                          <Text style={styles.blockText} numberOfLines={1}>
                            {sides.b.text}
                          </Text>
                        </Pressable>
                      );
                    })}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>

        <View style={styles.h2Row}>
          <Text style={styles.h2}>
            {t('toPlace')} ({toPlace.length})
          </Text>
        </View>
        <Select
          label={t('filterDraw')}
          value={drawFilter}
          options={[{ value: '', label: t('allDraws') }, ...board.draws.map((d) => ({ value: d.id, label: d.name }))]}
          onChange={setDrawFilter}
        />
        {toPlace.length === 0 && <Text style={styles.small}>{t('allPlaced')}</Text>}
        {toPlace.map((m) => {
          const sides = matchSides(i18n, board, m);
          const draw = board.draws.find((d) => d.id === m.drawId);
          const on = selected === m.id;
          return (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              aria-pressed={on}
              disabled={!canEdit}
              onPress={() => {
                setMessage(null);
                setSelected(on ? null : m.id);
              }}
              onLongPress={() => openPlace(m)}
              style={[styles.toPlace, { borderLeftColor: drawColor(board, m.drawId) }, on && styles.toPlaceOn]}>
              <Text style={[styles.toPlaceTag, { color: drawColor(board, m.drawId) }]}>
                {draw?.name} · {matchStage(i18n, board, m)} · {t('minutes', { minutes: matchDuration(ctx, m) })}
              </Text>
              <Text style={styles.strong}>
                {sides.a.text} – {sides.b.text}
              </Text>
            </Pressable>
          );
        })}
        {selected && canEdit && <PillButton label={t('chooseTime')} variant="outline" onPress={() => openPlace(byId.get(selected)!)} />}
        {[...conflicts.entries()].filter(([mid]) => byId.get(mid)?.day === day && byId.get(mid)?.status !== 'finished').length > 0 && (
          <View style={styles.conflicts}>
            <Text style={styles.conflictTitle}>{t('conflictsTitle', { count: [...conflicts.keys()].filter((mid) => byId.get(mid)?.day === day && byId.get(mid)?.status !== 'finished').length })}</Text>
            {[...conflicts.entries()]
              .filter(([mid]) => byId.get(mid)?.day === day && byId.get(mid)?.status !== 'finished')
              .map(([mid, list]) => (
                <Pressable key={mid} onPress={() => openPlace(byId.get(mid)!)}>
                  <Text style={styles.strong}>
                    {t('matchNumber', { number: byId.get(mid)!.number })} · {courtName(byId.get(mid)!.courtId)} · {minutesToTime(byId.get(mid)!.start ?? 0)}
                  </Text>
                  {list.map((c, i) => (
                    <Text key={i} style={styles.small}>
                      {conflictText(c)}
                    </Text>
                  ))}
                </Pressable>
              ))}
          </View>
        )}
        <View style={{ height: 24 }} />
      </ScrollView>

      {startFor && byId.get(startFor) && (
        <StartSheet
          board={board}
          match={byId.get(startFor)!}
          onClose={() => setStartFor(null)}
          onChanged={() => {
            setStartFor(null);
            reload();
          }}
        />
      )}
      {sheet?.kind === 'place' && day && byId.get(sheet.matchId) && (
        <PlaceSheet
          canStart={canStart}
          onStarted={() => {
            setSheet(null);
            reload();
          }}
          board={board}
          match={byId.get(sheet.matchId)!}
          day={day}
          value={sheet}
          onChange={(patch) => setSheet({ ...sheet, ...patch })}
          conflictText={conflictText}
          busy={busy}
          onClose={() => setSheet(null)}
          onPlace={(placement, duration, conflicted) => save([{ matchId: sheet.matchId, placement, duration }], conflicted ? t('placedConflict') : t('placed'))}
          onUnplace={() => save([{ matchId: sheet.matchId, placement: null }], t('unplaced'))}
        />
      )}
      {sheet?.kind === 'auto' && <AutoSheet board={board} busy={busy} onClose={() => setSheet(null)} onApply={(items) => save(items, t('auto.done', { count: items.length }))} />}
      {sheet?.kind === 'delay' && day && (
        <DelaySheet
          board={board}
          day={day}
          conflictText={conflictText}
          busy={busy}
          onClose={() => setSheet(null)}
          onApply={(items, minutes) => save(items, t('delay.done', { count: items.length, minutes }))}
        />
      )}
    </View>
  );
}

function Stepper({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  const styles = useStyles();
  const common = useTranslations('common');
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel={common('decrease', { label })} onPress={onMinus} style={styles.stepButton}>
        <Text style={styles.stepSign}>−</Text>
      </Pressable>
      <Text style={styles.stepValue}>{value}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={common('increase', { label })} onPress={onPlus} style={styles.stepButton}>
        <Text style={styles.stepSign}>+</Text>
      </Pressable>
    </View>
  );
}

function SheetFrame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const styles = useStyles();
  const t = useTranslations('planning');
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('close')}>
        <Pressable style={styles.sheet} onPress={() => {}} role="dialog" aria-label={title}>
          <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            <View style={styles.grip} />
            {children}
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.cancel}>
              <Text style={styles.strong}>{t('cancel')}</Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Planning en lecture seule (arbitre) : toucher un match permet seulement de le démarrer. */
function StartSheet({ board, match, onClose, onChanged }: { board: BoardContext; match: BoardMatch; onClose: () => void; onChanged: () => void }) {
  const styles = useStyles();
  const t = useTranslations('scores');
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  return (
    <SheetFrame title={`${sides.a.text} – ${sides.b.text}`} onClose={onClose}>
      <Text style={[styles.kicker, { color: drawColor(board, match.drawId) }]}>
        {[court, draw?.name, matchStage(i18n, board, match)].filter(Boolean).join(' · ').toLocaleUpperCase(i18n.locale)}
      </Text>
      {match.status === 'finished' ? (
        <Text style={styles.strong}>{t('status.finished')}</Text>
      ) : teamsKnown(match) ? (
        <>
          <CallTeamsButton matchId={match.id} court={court ?? null} status={match.status} />
          <StartMatchButton matchId={match.id} status={match.status} onChanged={onChanged} />
        </>
      ) : (
        <Text style={styles.strong}>{t('choice.teamsUnknown')}</Text>
      )}
    </SheetFrame>
  );
}

function PlaceSheet({
  canStart,
  onStarted,
  board,
  match,
  day,
  value,
  onChange,
  conflictText,
  busy,
  onClose,
  onPlace,
  onUnplace,
}: {
  canStart: boolean;
  onStarted: () => void;
  board: BoardContext;
  match: BoardMatch;
  day: string;
  value: { courtId: string; start: number; duration: number | null };
  onChange: (patch: Partial<{ courtId: string; start: number; duration: number | null }>) => void;
  conflictText: (c: Conflict) => string;
  busy: boolean;
  onClose: () => void;
  onPlace: (placement: Placement, duration: number | null, conflicted: boolean) => void;
  onUnplace: () => void;
}) {
  const styles = useStyles();
  const t = useTranslations('planning');
  const i18n = useCoreI18n();
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const standard = draw?.matchMinutes ?? 60;
  const duration = value.duration ?? standard;
  const placement: Placement = { courtId: value.courtId, day, start: value.start };
  const conflicts = placementConflicts(ctx, match.id, placement, duration);
  const court = board.courts.find((c) => c.id === value.courtId)?.name ?? '';
  return (
    <SheetFrame title={t('dialog.title')} onClose={onClose}>
      <Text style={[styles.kicker, { color: drawColor(board, match.drawId) }]}>
        {`${draw?.name ?? ''} · ${matchStage(i18n, board, match)}`.toLocaleUpperCase(i18n.locale)}
      </Text>
      <Text style={styles.sheetTitle}>
        {sides.a.text} – {sides.b.text}
      </Text>
      {canStart && !!match.courtId && teamsKnown(match) && (
        <>
          <CallTeamsButton matchId={match.id} court={board.courts.find((c) => c.id === match.courtId)?.name ?? null} status={match.status} />
          <StartMatchButton matchId={match.id} status={match.status} compact onChanged={onStarted} />
        </>
      )}
      <Text style={styles.strong}>{t('dialog.court')}</Text>
      <View style={styles.chips}>
        {board.courts.map((c) => (
          <Pressable key={c.id} role="radio" aria-checked={c.id === value.courtId} onPress={() => onChange({ courtId: c.id })} style={[styles.chip, c.id === value.courtId && styles.chipOn]}>
            <Text style={[styles.chipText, c.id === value.courtId && styles.chipTextOn]}>{c.name}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.twoCols}>
        <View style={styles.flex}>
          <Text style={styles.strong}>{t('dialog.start')}</Text>
          <Stepper label={t('dialog.start')} value={minutesToTime(value.start)} onMinus={() => onChange({ start: Math.max(0, value.start - 5) })} onPlus={() => onChange({ start: Math.min(23 * 60 + 55, value.start + 5) })} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.strong}>
            {t('dialog.duration')} <Text style={styles.small}>{value.duration === null ? t('dialog.standardShort') : t('dialog.customShort')}</Text>
          </Text>
          <Stepper
            label={t('dialog.duration')}
            value={t('minutes', { minutes: duration })}
            onMinus={() => onChange({ duration: Math.max(5, duration - 5) === standard ? null : Math.max(5, duration - 5) })}
            onPlus={() => onChange({ duration: Math.min(600, duration + 5) === standard ? null : Math.min(600, duration + 5) })}
          />
        </View>
      </View>
      <View style={[styles.check, conflicts.length ? styles.checkErr : styles.checkOk]} accessibilityLiveRegion="polite">
        {conflicts.length ? (
          <>
            <Text style={styles.checkErrText}>{t('dialog.conflict')}</Text>
            {conflicts.map((c, i) => (
              <Text key={i} style={styles.checkErrText}>
                • {conflictText(c)}
              </Text>
            ))}
          </>
        ) : (
          <Text style={styles.strong}>{t('dialog.free', { court, start: minutesToTime(value.start), end: minutesToTime(value.start + duration) })}</Text>
        )}
      </View>
      <Button label={conflicts.length ? t('dialog.placeAnyway') : t('dialog.place')} loading={busy} onPress={() => onPlace(placement, value.duration, conflicts.length > 0)} />
      {match.courtId && match.status === 'scheduled' && <PillButton label={t('dialog.unplace')} variant="outline" onPress={onUnplace} />}
    </SheetFrame>
  );
}

function AutoSheet({ board, busy, onClose, onApply }: { board: BoardContext; busy: boolean; onClose: () => void; onApply: (items: { matchId: string; placement: Placement }[]) => void }) {
  const styles = useStyles();
  const t = useTranslations('planning.auto');
  const i18n = useCoreI18n();
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const now = useMemo(() => nowLocal(), []);
  const ongoing = now.day >= board.tournament.startsOn && now.day <= board.tournament.endsOn;
  const [drawId, setDrawId] = useState('');
  const [phase, setPhase] = useState('');
  const [fromNow, setFromNow] = useState(ongoing);
  const [replan, setReplan] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const phases = [...new Set(board.matches.filter((m) => !drawId || m.drawId === drawId).map((m) => m.phase))];
  const result = useMemo(
    () => autoSchedule(ctx, { scope: { drawId: drawId || null, phase: (phase || null) as never }, replanAll: replan, notBefore: fromNow ? now : null }),
    [ctx, drawId, phase, replan, fromNow, now],
  );
  return (
    <SheetFrame title={t('title')} onClose={onClose}>
      <Text style={styles.sheetTitle}>{t('title')}</Text>
      <Text style={styles.small}>{t('hint')}</Text>
      <Select
        label={t('scopeDraw')}
        value={drawId}
        options={[{ value: '', label: t('wholeTournament') }, ...board.draws.map((d) => ({ value: d.id, label: d.name }))]}
        onChange={(v) => {
          setDrawId(v);
          setPhase('');
        }}
      />
      <Select label={t('scopePhase')} value={phase} options={[{ value: '', label: t('allPhases') }, ...phases.map((p) => ({ value: p, label: phaseLabel(i18n, p) }))]} onChange={setPhase} />
      <Toggle label={t('fromNow')} value={fromNow} onChange={setFromNow} />
      <Toggle
        label={t('replan')}
        hint={t('replanHint')}
        value={replan}
        onChange={(v) => {
          setReplan(v);
          setConfirm(false);
        }}
      />
      <View style={[styles.check, styles.checkOk]}>
        <Text style={styles.strong}>{t('preview', { count: result.placements.length })}</Text>
        {result.unplaced.length > 0 && <Text style={styles.checkErrText}>{t('unplaced', { count: result.unplaced.length })}</Text>}
      </View>
      {replan && !confirm ? (
        <Button label={t('replanConfirm')} disabled={!result.placements.length} onPress={() => setConfirm(true)} />
      ) : (
        <Button label={t('apply', { count: result.placements.length })} loading={busy} disabled={!result.placements.length} onPress={() => onApply(result.placements)} />
      )}
    </SheetFrame>
  );
}

function DelaySheet({
  board,
  day,
  conflictText,
  busy,
  onClose,
  onApply,
}: {
  board: BoardContext;
  day: string;
  conflictText: (c: Conflict) => string;
  busy: boolean;
  onClose: () => void;
  onApply: (items: { matchId: string; placement: Placement }[], minutes: number) => void;
}) {
  const styles = useStyles();
  const t = useTranslations('planning.delay');
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const info = board.days.find((d) => d.day === day);
  const now = nowLocal();
  const [courtId, setCourtId] = useState('');
  const [from, setFrom] = useState(now.day === day ? roundUp(now.minutes) : (info?.first ?? 540));
  const [minutes, setMinutes] = useState(15);
  const plan = useMemo(() => delayPlan(ctx, { day, from, minutes, courtId: courtId || null }), [ctx, day, from, minutes, courtId]);
  const created = [...plan.created.entries()];
  const byId = new Map(board.matches.map((m) => [m.id, m]));
  return (
    <SheetFrame title={t('title')} onClose={onClose}>
      <Text style={styles.sheetTitle}>{t('title')}</Text>
      <Text style={styles.small}>{t('hint')}</Text>
      <Select label={t('court')} value={courtId} options={[{ value: '', label: t('allCourts') }, ...board.courts.map((c) => ({ value: c.id, label: c.name }))]} onChange={setCourtId} />
      <View style={styles.card}>
        <Text style={[styles.strong, styles.flex]}>{t('from')}</Text>
        <Stepper label={t('from')} value={minutesToTime(from)} onMinus={() => setFrom(Math.max(0, from - 5))} onPlus={() => setFrom(Math.min(23 * 60 + 55, from + 5))} />
      </View>
      <View style={styles.chips} role="radiogroup" aria-label={t('minutes')}>
        {[5, 10, 15, 30, 45, 60].map((n) => (
          <Pressable key={n} role="radio" aria-checked={minutes === n} onPress={() => setMinutes(n)} style={[styles.chip, minutes === n && styles.chipOn]}>
            <Text style={[styles.chipText, minutes === n && styles.chipTextOn]}>+{n}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[styles.check, created.length ? styles.checkErr : styles.checkOk]}>
        <Text style={created.length ? styles.checkErrText : styles.strong}>{t('preview', { count: plan.moved.length, minutes })}</Text>
        {created.length ? (
          <>
            <Text style={styles.checkErrText}>{t('newConflicts', { count: created.length })}</Text>
            {created.slice(0, 6).map(([mid, list]) => (
              <Text key={mid} style={styles.checkErrText}>
                • {t('matchNumber', { number: byId.get(mid)?.number ?? 0 })} : {list.map(conflictText).join(' ')}
              </Text>
            ))}
          </>
        ) : (
          <Text style={styles.small}>{t('noConflict')}</Text>
        )}
      </View>
      <Button label={t('apply', { minutes })} loading={busy} disabled={!plan.moved.length} onPress={() => onApply(plan.moved, minutes)} />
    </SheetFrame>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const styles = useStyles();
  return (
    <Pressable role="switch" aria-checked={value} accessibilityLabel={label} onPress={() => onChange(!value)} style={styles.toggle}>
      <View style={styles.flex}>
        <Text style={styles.strong}>{label}</Text>
        {!!hint && <Text style={styles.small}>{hint}</Text>}
      </View>
      <View style={[styles.track, value && styles.trackOn]}>
        <View style={styles.knob} />
      </View>
    </Pressable>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 16, gap: 12 },
  flex: { flex: 1 },
  faded: { opacity: 0.35 },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.textMuted },
  title: { fontFamily: fontFamily.display, fontSize: 28, color: c.text },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
  roundText: { fontSize: 18, color: c.text },
  dayLabel: { flex: 1, textAlign: 'center', fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingLeft: 14, paddingRight: 6, borderRadius: 16, backgroundColor: c.card, flexWrap: 'wrap' },
  strong: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  small: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  actions: { flexDirection: 'row', gap: 8 },
  message: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, fontFamily: fontFamily.bodySemiBold, fontSize: 13 },
  messageOk: { backgroundColor: c.glow, color: c.text },
  messageErr: { backgroundColor: withAlpha(c.danger, 0.12), color: c.danger },
  gridCard: { borderRadius: 16, backgroundColor: c.card },
  gridHead: { flexDirection: 'row', backgroundColor: c.text },
  timeCol: { width: 48 },
  courtHead: { width: COL, paddingVertical: 10, paddingHorizontal: 6, fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.background, borderLeftWidth: 1, borderLeftColor: withAlpha(c.background, 0.15) },
  gridBody: { flexDirection: 'row' },
  timeLabel: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 6, paddingTop: 2, fontFamily: fontFamily.body, fontSize: 11, color: c.textMuted },
  timeHour: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  courtCol: { width: COL, borderLeftWidth: 1, borderLeftColor: c.borderSubtle },
  slot: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1 },
  slotHour: { borderTopColor: c.borderSubtle },
  slotHalf: { borderTopColor: withAlpha(c.text, 0.05), borderStyle: 'dashed' },
  slotOn: { backgroundColor: withAlpha(c.glow, 0.35) },
  block: { position: 'absolute', paddingVertical: 3, paddingHorizontal: 5, borderRadius: 8, overflow: 'hidden' },
  blockConflict: { borderWidth: 3, borderColor: c.danger },
  blockCustom: { borderWidth: 2, borderColor: '#AEF006' },
  blockLive: { borderWidth: 3, borderColor: '#D92D20' },
  liveBadge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 3, marginBottom: 1, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 8, backgroundColor: '#FFFFFF' },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#D92D20' },
  liveText: { fontFamily: fontFamily.bodySemiBold, fontSize: 9, color: '#B42318', textTransform: 'uppercase' },
  blockTime: { fontFamily: fontFamily.bodySemiBold, fontSize: 10, color: '#FFFFFF' },
  blockText: { fontFamily: fontFamily.body, fontSize: 10, color: '#FFFFFF' },
  h2Row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  h2: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  toPlace: { gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, borderLeftWidth: 4, backgroundColor: c.card, borderWidth: 2, borderColor: 'transparent' },
  toPlaceOn: { borderColor: c.accent },
  toPlaceTag: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  conflicts: { gap: 8, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: withAlpha(c.danger, 0.4), backgroundColor: withAlpha(c.danger, 0.06) },
  conflictTitle: { fontFamily: fontFamily.display, fontSize: 17, color: c.danger },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, backgroundColor: c.background },
  stepButton: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepSign: { fontFamily: fontFamily.bodySemiBold, fontSize: 20, color: c.accent },
  stepValue: { minWidth: 56, textAlign: 'center', fontFamily: fontFamily.display, fontSize: 16, color: c.text },
  backdrop: { flex: 1, backgroundColor: withAlpha(c.backgroundDeep, 0.8), justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '92%', alignSelf: 'center', borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: c.background },
  sheetContent: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 12 },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: withAlpha(c.text, 0.2) },
  sheetTitle: { fontFamily: fontFamily.display, fontSize: 20, lineHeight: 24, color: c.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  chipOn: { backgroundColor: c.accent, borderColor: c.accent },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  chipTextOn: { color: c.onAccent },
  twoCols: { flexDirection: 'row', gap: 10 },
  check: { padding: 12, borderRadius: 14, gap: 2 },
  checkOk: { backgroundColor: c.glow },
  checkErr: { backgroundColor: withAlpha(c.danger, 0.12) },
  checkErrText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.danger },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: c.card },
  track: { width: 52, height: 30, borderRadius: 15, padding: 3, backgroundColor: c.border, alignItems: 'flex-start' },
  trackOn: { backgroundColor: c.accent, alignItems: 'flex-end' },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.card },
}));
