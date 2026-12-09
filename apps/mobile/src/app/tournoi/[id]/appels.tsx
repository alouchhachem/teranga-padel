import { ANNOUNCEMENT_MAX, CALL_REMINDER_OPTIONS, announcementSummary, callTime, roleAccess, type CallOverview, type CallReminderMinutes } from '@tournois/core';
import { getCallOverview, getDataErrorMessage, hideAnnouncement, saveCallSettings, sendAnnouncement, type TournamentDetail } from '@tournois/supabase';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { DeliveryRow } from '@/components/calls/call-teams-button';
import { webNoOutline } from '@/components/form';
import { Card, Chip, ErrorText, LoadState, Muted, Screen, ScreenHeader, Select, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/**
 * Réglages « Appels et annonces » (maquette Appel-Reglages) : équipes joignables, rappel automatique
 * 5 / 10 / 15 / 30 min (désactivé par défaut), e-mail de secours, annonce à tous ou à un tableau, annonces envoyées.
 */
export default function CallsSettingsScreen() {
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const tr = useTranslations('calls.settings');
  if (!t) {
    return (
      <Screen>
        <ScreenHeader title={tr('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  return <CallsForm key={t.id} tournament={t} />;
}

function CallsForm({ tournament }: { tournament: TournamentDetail }) {
  const styles = useStyles();
  const t = useTranslations('calls.settings');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<CallOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [message, setMessage] = useState('');
  const [drawId, setDrawId] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const canManage = roleAccess(tournament.myRole).manage;

  const load = useCallback(async () => {
    try {
      setData(await getCallOverview(supabase, tournament.id));
      setLoadError(null);
    } catch (e) {
      setLoadError(getDataErrorMessage(e));
    }
  }, [tournament.id]);

  useEffect(() => {
    // Chargement à l'ouverture (l'état change après la réponse).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const latest = data?.announcements[0];
  useEffect(() => {
    if (!latest || !latest.deliveries.some((d) => d.status === 'pending' || d.status === 'sending')) return;
    if (Date.now() - new Date(latest.createdAt).getTime() > 5 * 60_000) return;
    const timer = setTimeout(() => void load(), 3000);
    return () => clearTimeout(timer);
  }, [latest, load]);

  if (!data) {
    return (
      <Screen>
        <ScreenHeader kicker={tournament.name} title={t('title')} />
        <LoadState loading={!loadError} error={canManage ? loadError : 'errors.sql.announcementForbidden'} onRetry={load} />
      </Screen>
    );
  }

  const save = async (patch: Partial<{ reminderMinutes: CallReminderMinutes | null; emailFallback: boolean }>) => {
    const next = { reminderMinutes: (data.reminderMinutes ?? null) as CallReminderMinutes | null, emailFallback: data.emailFallback, ...patch };
    setData({ ...data, ...next });
    try {
      await saveCallSettings(supabase, tournament.id, next);
      setStatus({ ok: true, text: t('saved') });
    } catch (e) {
      setStatus({ ok: false, text: errorText(getDataErrorMessage(e)) });
    }
    await load();
  };

  const send = async () => {
    setSending(true);
    setSent(null);
    try {
      const result = await sendAnnouncement(supabase, tournament.id, { message, drawId: drawId || null });
      if (result.status === 'too_soon') setSent({ ok: false, text: t('tooSoon', { seconds: result.retryIn }) });
      else if (result.status === 'limit') setSent({ ok: false, text: t('limit') });
      else {
        setMessage('');
        setSent({ ok: true, text: `✓ ${t('sent')} · ${announcementSummary(i18n, result.announcement.deliveries)}` });
        setOpen(result.announcement.id);
      }
      await load();
    } catch (e) {
      setSent({ ok: false, text: errorText(getDataErrorMessage(e)) });
    }
    setSending(false);
  };

  const reach = data.reach;
  const reminderOn = data.reminderMinutes !== null;
  const drawName = (did: string | null) => tournament.draws.find((d) => d.id === did)?.name ?? '';

  return (
    <Screen>
      <ScreenHeader kicker={tournament.name} title={t('title')} />
      <View style={styles.reach}>
        <Text style={styles.reachLabel}>{t('reachTitle')}</Text>
        <Text style={styles.reachValue}>
          {reach.push + reach.email} / {reach.teams}
        </Text>
        <Text style={styles.reachLabel}>
          {reach.teams ? t('reachDetail', { push: reach.push, email: reach.email, none: reach.noAccount + reach.unreachable }) : t('reachEmpty')}
        </Text>
      </View>

      <Card style={styles.reminderCard}>
        <SwitchRow
          label={t('reminderTitle')}
          hint={reminderOn ? t('reminderOn', { minutes: data.reminderMinutes! }) : t('reminderOff')}
          value={reminderOn}
          onChange={(on) => void save({ reminderMinutes: on ? 10 : null })}
        />
        <View style={styles.reminderBody}>
          {reminderOn && (
            <View style={styles.chips} role="radiogroup" aria-label={t('reminderChoice')}>
              {CALL_REMINDER_OPTIONS.map((m) => (
                <Chip key={m} label={t('minutes', { minutes: m })} selected={data.reminderMinutes === m} onPress={() => void save({ reminderMinutes: m })} />
              ))}
            </View>
          )}
          <Muted small>{t('manualHint')}</Muted>
        </View>
      </Card>
      <SwitchRow label={t('emailTitle')} hint={t('emailHint')} value={data.emailFallback} onChange={(on) => void save({ emailFallback: on })} />
      {status?.ok ? <SuccessText message={status.text} /> : <ErrorText message={status?.text} />}

      <Card style={styles.pad}>
        <Text style={styles.label}>{t('announceTitle')}</Text>
        <TextInput
          accessibilityLabel={t('message')}
          multiline
          maxLength={ANNOUNCEMENT_MAX}
          value={message}
          placeholder={t('placeholder')}
          placeholderTextColor={styles.placeholder.color}
          onChangeText={setMessage}
          style={[styles.input, webNoOutline]}
        />
        <Text style={styles.counter}>
          {message.length}/{ANNOUNCEMENT_MAX}
        </Text>
        <Text style={styles.label}>{t('recipients')}</Text>
        <Select
          label={t('recipients')}
          value={drawId}
          options={[{ value: '', label: t('allDraws') }, ...tournament.draws.map((d) => ({ value: d.id, label: d.name }))]}
          onChange={setDrawId}
        />
        <Muted small>{t('announceHint')}</Muted>
        <Button label={t('send')} onPress={send} loading={sending} disabled={!message.trim()} />
        {!!sent && <Text style={sent.ok ? styles.ok : styles.err}>{sent.text}</Text>}
      </Card>

      <Text style={styles.h2}>{t('historyTitle')}</Text>
      {data.announcements.length === 0 && <Muted>{t('historyEmpty')}</Muted>}
      {data.announcements.map((a) => (
        <Card key={a.id} style={[styles.pad, a.hidden && styles.faded]}>
          <Text style={styles.kicker}>
            {[callTime(a.createdAt), a.drawId ? t('toDraw', { draw: drawName(a.drawId) }) : t('toAll'), a.createdByName].filter(Boolean).join(' · ').toLocaleUpperCase(i18n.locale)}
          </Text>
          <Text style={styles.message}>{a.message}</Text>
          <Muted small>{announcementSummary(i18n, a.deliveries)}</Muted>
          {open === a.id && a.deliveries.map((d, i) => <DeliveryRow key={`${d.label}-${i}`} delivery={d} />)}
          <View style={styles.links}>
            <Pressable accessibilityRole="button" onPress={() => setOpen(open === a.id ? null : a.id)}>
              <Text style={styles.link}>{open === a.id ? t('hideDetails') : t('details')}</Text>
            </Pressable>
            {a.hidden ? (
              <Muted small>{t('hidden')}</Muted>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={async () => {
                  try {
                    await hideAnnouncement(supabase, a.id);
                    await load();
                  } catch (e) {
                    setStatus({ ok: false, text: errorText(getDataErrorMessage(e)) });
                  }
                }}>
                <Text style={[styles.link, styles.danger]}>{t('hide')}</Text>
              </Pressable>
            )}
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  pad: { padding: 16, gap: 10 },
  reminderCard: { paddingBottom: 16 },
  reminderBody: { paddingHorizontal: 16, gap: 10 },
  faded: { opacity: 0.7 },
  reach: { padding: 16, borderRadius: 18, backgroundColor: c.text, gap: 4 },
  reachLabel: { fontFamily: fontFamily.body, fontSize: 13, color: c.background, opacity: 0.8 },
  reachValue: { fontFamily: fontFamily.display, fontSize: 26, color: c.background },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  h2: { fontFamily: fontFamily.display, fontSize: 20, color: c.text, marginTop: 4 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, color: c.textMuted },
  message: { fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  links: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent, textDecorationLine: 'underline' },
  danger: { color: c.danger },
  ok: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent },
  err: { fontFamily: fontFamily.body, fontSize: 13, color: c.danger },
  input: {
    minHeight: 84,
    borderWidth: 1,
    borderColor: c.fieldBorder,
    borderRadius: 12,
    backgroundColor: c.background,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fontFamily.body,
    fontSize: 15,
    color: c.text,
    textAlignVertical: 'top',
  },
  placeholder: { color: c.placeholder },
  counter: { alignSelf: 'flex-end', fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
}));
