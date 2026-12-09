import {
  eachDay,
  formatDateShort,
  isIsoDate,
  sportLabel,
  tournamentSettingsSchema,
  validateFields,
  type Visibility,
} from '@tournois/core';
import { getDataErrorMessage, setPlayerScoreEntry, updateTournamentSettings, type TournamentDetail } from '@tournois/supabase';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { CourtsEditor } from '@/components/tournament/courts-editor';
import { DateField, TimeField } from '@/components/tournament/date-fields';
import { DuplicateTournament } from '@/components/tournament/duplicate-tournament';
import { Card, Chip, ErrorText, LoadState, Muted, Screen, ScreenHeader, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Paramètres du tournoi : infos, dates, terrains et plage horaire jour par jour. */
export default function SettingsScreen() {
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const tr = useTranslations('tournament.settings');
  if (!t) {
    return (
      <Screen>
        <ScreenHeader title={tr('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  return <SettingsForm key={t.id} tournament={t} onSaved={reload} />;
}

type Day = { day: string; firstMatch: string; lastMatch: string };

function SettingsForm({ tournament, onSaved }: { tournament: TournamentDetail; onSaved: () => void }) {
  const styles = useStyles();
  const tr = useTranslations('tournament.settings');
  const f = useTranslations('tournament.settingsForm');
  const wizard = useTranslations('tournament.wizard');
  const i18n = useCoreI18n();
  const [name, setName] = useState(tournament.name);
  const [organizerName, setOrganizerName] = useState(tournament.organizerName ?? '');
  const [startsOn, setStartsOn] = useState(tournament.startsOn);
  const [endsOn, setEndsOn] = useState(tournament.endsOn);
  const [venue, setVenue] = useState(tournament.venue);
  const [city, setCity] = useState(tournament.city);
  const [visibility, setVisibility] = useState<Visibility>(tournament.visibility);
  const [courts, setCourts] = useState<{ id?: string; name: string }[]>(tournament.courts.map((c) => ({ id: c.id, name: c.name })));
  const [hours, setHours] = useState<Record<string, Day>>(() =>
    Object.fromEntries(tournament.days.map((d) => [d.day, { day: d.day, firstMatch: d.firstMatchAt, lastMatch: d.lastMatchAt }])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const days = useMemo<Day[]>(() => {
    if (!isIsoDate(startsOn) || !isIsoDate(endsOn)) return [];
    const first = tournament.days[0];
    return eachDay(startsOn, endsOn)
      .slice(0, 366)
      .map((day) => hours[day] ?? { day, firstMatch: first?.firstMatchAt ?? '09:00', lastMatch: first?.lastMatchAt ?? '21:00' });
  }, [startsOn, endsOn, hours, tournament.days]);

  const save = async () => {
    setMessage(null);
    const check = validateFields(tournamentSettingsSchema, { name, organizerName, startsOn, endsOn, venue, city, visibility, courts, days });
    if (!check.success) {
      setErrors(check.errors);
      setMessage({ tone: 'error', text: f('checkFields') });
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await updateTournamentSettings(supabase, tournament.id, check.data);
      setMessage({ tone: 'success', text: f('saved') });
      onSaved();
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          {message?.tone === 'error' ? <FormMessage message={message.text} /> : <SuccessText message={message?.text} />}
          <Button label={f('save')} onPress={save} loading={saving} />
        </>
      }>
      <ScreenHeader kicker={tournament.name} title={tr('title')} />
      <PlayerScoring tournament={tournament} />
      <Text style={styles.h2}>{f('info')}</Text>
      <TextField label={wizard('name')} value={name} onChangeText={setName} error={errors.name} />
      <View style={styles.group}>
        <Text style={styles.label}>{wizard('sport')}</Text>
        <Text style={styles.value}>
          {sportLabel(i18n, tournament.sport)} <Text style={styles.muted}>· {f('sportFixed')}</Text>
        </Text>
      </View>
      <TextField
        label={`${wizard('organizer')} ${f('optional')}`}
        value={organizerName}
        onChangeText={setOrganizerName}
        error={errors.organizerName}
      />
      <View style={styles.group}>
        <Text style={styles.label}>{wizard('visibilityTitle')}</Text>
        <View style={styles.row}>
          <Chip label={wizard('public')} selected={visibility === 'public'} onPress={() => setVisibility('public')} />
          <Chip label={wizard('private')} selected={visibility === 'private'} onPress={() => setVisibility('private')} />
        </View>
      </View>

      <Text style={styles.h2}>{f('datesPlace')}</Text>
      <View style={styles.row}>
        <DateField label={wizard('from')} value={startsOn} onChange={(v) => { setStartsOn(v); if (v > endsOn) setEndsOn(v); }} error={errors.startsOn} />
        <DateField label={wizard('to')} value={endsOn} min={startsOn} onChange={setEndsOn} error={errors.endsOn} />
      </View>
      <View style={styles.row}>
        <View style={styles.flex}>
          <TextField label={wizard('venue')} value={venue} onChangeText={setVenue} error={errors.venue} />
        </View>
        <View style={styles.flex}>
          <TextField label={wizard('city')} value={city} onChangeText={setCity} error={errors.city} />
        </View>
      </View>

      <CourtsEditor courts={courts} onChange={setCourts} errors={errors} errorKey={(i) => `courts.${i}.name`} />

      <Text style={styles.h2}>{f('hours')}</Text>
      <Muted small>{f('hoursHint')}</Muted>
      <Card>
        {days.map((d, i) => (
          <View key={d.day} style={[styles.day, i < days.length - 1 && styles.divider]}>
            <View style={styles.dayRow}>
              <Text style={[styles.dayLabel, styles.flex]}>{formatDateShort(i18n.locale, d.day, false)}</Text>
              <TimeField compact label={f('firstMatchOn', { date: formatDateShort(i18n.locale, d.day) })} value={d.firstMatch} onChange={(v) => setHours((h) => ({ ...h, [d.day]: { ...d, firstMatch: v } }))} error={errors[`days.${i}.firstMatch`]} />
              <TimeField compact label={f('lastMatchOn', { date: formatDateShort(i18n.locale, d.day) })} value={d.lastMatch} onChange={(v) => setHours((h) => ({ ...h, [d.day]: { ...d, lastMatch: v } }))} error={errors[`days.${i}.lastMatch`]} />
            </View>
            <ErrorText message={errors[`days.${i}.lastMatch`] ?? errors[`days.${i}.firstMatch`]} />
          </View>
        ))}
      </Card>

      {canEditTournament(tournament.myRole) && (
        <DuplicateTournament tournament={{ id: tournament.id, name: tournament.name, startsOn: tournament.startsOn, endsOn: tournament.endsOn }} />
      )}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  h2: { fontFamily: fontFamily.display, fontSize: 20, color: c.text, marginTop: 4 },
  group: { gap: 8 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  value: { fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  muted: { fontSize: 13, color: c.textMuted },
  row: { flexDirection: 'row', gap: 10 },
  day: { paddingVertical: 8, paddingHorizontal: 16, gap: 4 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dayLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
}));

/** Option « Score saisi par les joueurs » (désactivée par défaut), enregistrée immédiatement. */
function PlayerScoring({ tournament }: { tournament: TournamentDetail }) {
  const styles = useStyles();
  const t = useTranslations('scores.option');
  const [value, setValue] = useState(tournament.playerScoreEntry);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Text style={styles.h2}>{t('title')}</Text>
      <SwitchRow
        label={t('label')}
        hint={t('hint')}
        value={value}
        onChange={async (next) => {
          setValue(next);
          try {
            await setPlayerScoreEntry(supabase, tournament.id, next);
            setError(null);
          } catch (e) {
            setValue(!next);
            setError(getDataErrorMessage(e));
          }
        }}
      />
      <ErrorText message={error} />
    </>
  );
}
