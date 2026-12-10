import {
  SPORT_IDS,
  addDays,
  createTournamentSchema,
  formatDateRange,
  isPlayersSport,
  sportHint,
  sportLabel,
  sportName,
  todayIso,
  tournamentInfoSchema,
  tournamentPlaceSchema,
  validateFields,
  type SportId,
  type Visibility,
} from '@tournois/core';
import { assignTournamentClub, createTournament, getDataErrorMessage } from '@tournois/supabase';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { TeamIcon } from '@/components/icons';
import { CourtsEditor } from '@/components/tournament/courts-editor';
import { DateField, TimeField } from '@/components/tournament/date-fields';
import { Card, Chip, ErrorText, InfoBox, Muted, Screen, ScreenHeader, Strong } from '@/components/tournament/ui';
import { useDisplayName } from '@/lib/auth';
import { useMyClubs } from '@/lib/club';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type Step = 1 | 2 | 3 | 4;

/** Assistant de création d'un tournoi (maquettes Creation-1, 2, 4 et 5). */
export default function NewTournamentScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('tournament.wizard');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const displayName = useDisplayName();
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState('');
  const [sport, setSport] = useState<SportId | null>(null);
  const [organizerName, setOrganizerName] = useState('');
  const [startsOn, setStartsOn] = useState(() => addDays(todayIso(), 7));
  const [endsOn, setEndsOn] = useState(() => addDays(todayIso(), 8));
  const [venue, setVenue] = useState('');
  const [city, setCity] = useState('');
  // Noms des terrains : des données saisies (enregistrées telles quelles), proposés dans la langue de l'organisateur.
  const [courts, setCourts] = useState(() => [t('courtDefault', { number: 1 }), t('courtDefault', { number: 2 })]);
  const [firstMatch, setFirstMatch] = useState('09:00');
  const [lastMatch, setLastMatch] = useState('20:00');
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Depuis l'espace club (bouton « + ») : le tournoi est rattaché au club, organisateur et lieu préremplis.
  const fromClub = useLocalSearchParams<{ espace?: string }>().espace === 'club';
  const { club } = useMyClubs();
  const prefilled = useRef(false);
  useEffect(() => {
    if (!fromClub || !club || prefilled.current) return;
    prefilled.current = true;
    setOrganizerName((v) => v || club.name);
    setVenue((v) => v || club.name);
    setCity((v) => v || (club.city ?? ''));
  }, [fromClub, club]);
  const home = fromClub ? '/club/tournois' : '/accueil';

  const values = { name, sport, organizerName, startsOn, endsOn, venue, city, courts, firstMatch, lastMatch, visibility };

  const next = () => {
    setServerError(null);
    const schema = step === 1 ? tournamentInfoSchema : step === 2 ? tournamentPlaceSchema : null;
    if (schema) {
      const r = validateFields(schema, values);
      setErrors(r.success ? {} : r.errors);
      if (!r.success) return;
    }
    setStep((s) => (s < 4 ? ((s + 1) as Step) : s));
  };
  const back = () => {
    setErrors({});
    if (step === 1) router.back();
    else setStep((s) => (s - 1) as Step);
  };

  const create = async () => {
    setServerError(null);
    const r = validateFields(createTournamentSchema, values);
    if (!r.success) {
      setErrors(r.errors);
      setServerError(t('checkInfo'));
      return;
    }
    setSaving(true);
    try {
      const id = await createTournament(supabase, r.data);
      // Rattachement au club : en cas d'échec, le tournoi reste créé (pas de doublon en réessayant).
      if (fromClub && club) await assignTournamentClub(supabase, id, club.id).catch(() => undefined);
      router.replace({ pathname: '/tournoi/[id]', params: { id } });
    } catch (error) {
      setServerError(getDataErrorMessage(error));
      setSaving(false);
    }
  };

  const title = step === 1 || !name.trim() ? t('newTitle') : name.trim();
  const visibilityLabel = visibility === 'public' ? t('public') : t('private');

  const footer =
    step === 1 ? (
      <Button label={t('next')} onPress={next} />
    ) : step < 4 ? (
      <View style={styles.footerRow}>
        <View style={styles.backButton}>
          <Button label={common('back')} variant="outline" onPress={back} />
        </View>
        <View style={styles.flex}>
          <Button label={step === 3 ? t('check') : t('next')} onPress={next} />
        </View>
      </View>
    ) : (
      <>
        <Button label={t('create')} onPress={create} loading={saving} />
        <Text style={styles.footerNote}>{t('draftHint')}</Text>
      </>
    );

  return (
    <Screen footer={footer}>
      {step < 4 ? (
        <>
          <ScreenHeader icon="close" fallback={home} kicker={t('step', { step, total: 3 })} plainKicker title={title} />
          <View style={styles.progress} aria-hidden>
            {[1, 2, 3].map((i) => (
              <View key={i} style={[styles.progressPart, i <= step && styles.progressDone]} />
            ))}
          </View>
        </>
      ) : (
        <ScreenHeader onBack={back} title={t('recap')} />
      )}

      {step === 1 && (
        <>
          <Text style={styles.h1}>{t('infoTitle')}</Text>
          <TextField label={t('name')} value={name} onChangeText={setName} error={errors.name} placeholder={t('namePlaceholder')} />
          <View style={styles.group}>
            <Text style={styles.label}>{t('sport')}</Text>
            <View style={styles.wrap}>
              {SPORT_IDS.map((id) => (
                <Chip key={id} label={sportLabel(i18n, id)} selected={sport === id} onPress={() => setSport(id)} />
              ))}
            </View>
            <ErrorText message={errors.sport} />
          </View>
          {sport && (
            <InfoBox icon={<TeamIcon color={colors.accent} />}>
              {t.rich('sportInfo', { sport: sportName(i18n, sport), strong: (chunks) => <Strong>{chunks}</Strong> })} {sportHint(i18n, sport)}
            </InfoBox>
          )}
          <TextField
            label={`${t('organizer')} ${t('organizerHint')}`}
            value={organizerName}
            onChangeText={setOrganizerName}
            error={errors.organizerName}
            placeholder={t('organizerPlaceholder')}
          />
        </>
      )}

      {step === 2 && (
        <>
          <Text style={styles.h1}>{t('placeTitle')}</Text>
          <View style={styles.group}>
            <View style={styles.row}>
              <DateField label={t('from')} value={startsOn} onChange={(v) => { setStartsOn(v); if (v > endsOn) setEndsOn(v); }} error={errors.startsOn} />
              <DateField label={t('to')} value={endsOn} min={startsOn} onChange={setEndsOn} error={errors.endsOn} />
            </View>
            <Muted small>{t('datesHint')}</Muted>
          </View>
          <View style={styles.row}>
            <View style={styles.flex}>
              <TextField label={t('venue')} value={venue} onChangeText={setVenue} error={errors.venue} placeholder={t('venuePlaceholder')} />
            </View>
            <View style={styles.flex}>
              <TextField label={t('city')} value={city} onChangeText={setCity} error={errors.city} placeholder={t('cityPlaceholder')} />
            </View>
          </View>
          <CourtsEditor courts={courts} onChange={setCourts} errors={errors} />
          <View style={styles.row}>
            <TimeField label={t('firstMatch')} value={firstMatch} onChange={setFirstMatch} error={errors.firstMatch} />
            <TimeField label={t('lastMatch')} value={lastMatch} onChange={setLastMatch} error={errors.lastMatch} />
          </View>
        </>
      )}

      {step === 3 && (
        <>
          <Text style={styles.h1}>{t('visibilityTitle')}</Text>
          <View role="radiogroup" aria-label={t('visibilityLabel')} style={styles.group}>
            {(
              [
                { value: 'public', title: t('public'), text: t('publicHint') },
                { value: 'private', title: t('private'), text: t('privateHint') },
              ] as const
            ).map((o) => {
              const selected = visibility === o.value;
              return (
                <Pressable
                  key={o.value}
                  role="radio"
                  aria-checked={selected}
                  accessibilityLabel={o.title}
                  onPress={() => setVisibility(o.value)}
                  style={[styles.radioCard, selected && styles.radioCardSelected]}>
                  <View style={[styles.radio, selected && styles.radioSelected]}>{selected && <View style={styles.radioDot} />}</View>
                  <View style={styles.flex}>
                    <Text style={styles.radioTitle}>{o.title}</Text>
                    <Text style={styles.radioText}>{o.text}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.h1}>{t('staffTitle')}</Text>
          <Card>
            <View style={[styles.member, styles.divider]}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.radioTitle}>{t('you', { name: displayName })}</Text>
                <Text style={styles.radioText}>{t('organizerRights')}</Text>
              </View>
            </View>
            <View style={[styles.member, styles.disabled]} aria-disabled>
              <Text style={[styles.inviteText, styles.flex]}>+ {t('invite')}</Text>
              <Text style={styles.soon}>{common('soon')}</Text>
            </View>
          </Card>
          <Muted small>{t('staffHint')}</Muted>
        </>
      )}

      {step === 4 && sport && (
        <>
          <View style={styles.hero}>
            <Text style={styles.heroKicker}>
              {`${sportLabel(i18n, sport)} · ${visibilityLabel}`.toLocaleUpperCase(i18n.locale)}
            </Text>
            <Text style={styles.heroTitle}>{name.trim()}</Text>
            <Text style={styles.heroDates}>{formatDateRange(i18n, startsOn, endsOn)}</Text>
          </View>
          <Card>
            {[
              { label: t('venue'), value: `${venue.trim()}, ${city.trim()}`, step: 2 as Step },
              { label: t('courts'), value: t('recapCourts', { count: courts.length, first: firstMatch, last: lastMatch }), step: 2 as Step },
              { label: t('recapVisibility'), value: t('recapVisibilityValue', { visibility: visibilityLabel }), step: 3 as Step },
            ].map((row, i) => (
              <Pressable
                key={row.label}
                accessibilityRole="button"
                accessibilityLabel={t('editRow', { row: row.label })}
                onPress={() => setStep(row.step)}
                style={[styles.recapRow, i < 2 && styles.divider]}>
                <View style={styles.flex}>
                  <Text style={styles.recapLabel}>{row.label}</Text>
                  <Text style={styles.recapValue}>{row.value}</Text>
                </View>
                <Text style={styles.recapAction}>{common('edit')}</Text>
              </Pressable>
            ))}
          </Card>
          <View style={styles.next}>
            <Text style={styles.nextArrow}>→</Text>
            <Text style={styles.nextText}>
              {t.rich('nextSteps', {
                examples: isPlayersSport(sport) ? t('examplesPlayers') : t('examplesTeams'),
                strong: (chunks) => <Strong>{chunks}</Strong>,
              })}
            </Text>
          </View>
        </>
      )}

      <FormMessage message={serverError} />
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  progress: { flexDirection: 'row', gap: 6 },
  progressPart: { flex: 1, height: 6, borderRadius: 3, backgroundColor: c.borderSubtle },
  progressDone: { backgroundColor: c.accent },
  h1: { fontFamily: fontFamily.display, fontSize: 26, lineHeight: 30, color: c.text, marginTop: 4 },
  group: { gap: 8 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', gap: 10 },
  footerRow: { flexDirection: 'row', gap: 10 },
  backButton: { minWidth: 115, maxWidth: '45%' },
  footerNote: { textAlign: 'center', fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  radioCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 18, borderWidth: 2, borderColor: 'transparent', backgroundColor: c.card },
  radioCardSelected: { borderColor: c.accent },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: c.accent },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent },
  radioTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  radioText: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  member: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  disabled: { opacity: 0.6 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fontFamily.display, fontSize: 15, color: c.onAccent },
  inviteText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  soon: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.textMuted },
  hero: { padding: 18, borderRadius: 20, backgroundColor: c.accent, gap: 4 },
  heroKicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.onAccent, opacity: 0.8 },
  heroTitle: { fontFamily: fontFamily.display, fontSize: 26, lineHeight: 29, color: c.onAccent },
  heroDates: { fontFamily: fontFamily.body, fontSize: 14, color: c.onAccent, opacity: 0.8 },
  recapRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  recapLabel: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  recapValue: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  recapAction: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  next: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: 18, backgroundColor: c.glow },
  nextArrow: { fontFamily: fontFamily.display, fontSize: 20, color: c.accent },
  nextText: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
}));
