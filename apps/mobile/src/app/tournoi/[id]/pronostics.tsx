import { PREDICTION_PRIZE_MAX, predictionSettingsSchema, type PredictionSettings } from '@tournois/core';
import { NO_PREDICTIONS, getDataErrorMessage, getPredictions, savePredictionSettings, type TournamentDetail } from '@tournois/supabase';
import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { FormMessage, webNoOutline } from '@/components/form';
import { Card, Chip, LoadState, Muted, Screen, ScreenHeader, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** Réglages « Pronostics » (maquette Prono-Reglages) : organisateur et co-organisateurs. */
export default function PredictionSettingsScreen() {
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const tr = useTranslations('predictionSettings');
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

function SettingsForm({ tournament, onSaved }: { tournament: TournamentDetail; onSaved: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('predictionSettings');
  const canEdit = canEditTournament(tournament.myRole);
  const [settings, setSettings] = useState<PredictionSettings>(tournament.predictions);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(NO_PREDICTIONS);
  useEffect(() => {
    getPredictions(supabase, tournament.publicSlug).then(setStatus, () => {});
  }, [tournament.publicSlug]);

  const set = (patch: Partial<PredictionSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };
  const save = async () => {
    const eligible = new Set(tournament.draws.filter((d) => d.teamsPublic).map((d) => d.id));
    const values = { ...settings, drawIds: settings.drawIds.filter((x) => eligible.has(x)) };
    if (values.enabled && !values.drawIds.length) return setMessage({ tone: 'error', text: t('chooseDraw') });
    const parsed = predictionSettingsSchema.safeParse(values);
    if (!parsed.success) return setMessage({ tone: 'error', text: parsed.error.issues[0]?.message ?? 'errors.data.invalid' });
    setSaving(true);
    try {
      setSettings(await savePredictionSettings(supabase, tournament.id, parsed.data));
      setMessage({ tone: 'success', text: t('saved') });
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
        canEdit ? (
          <>
            {message?.tone === 'error' ? <FormMessage message={message.text} /> : <SuccessText message={message?.text} />}
            <Button label={t('save')} onPress={save} loading={saving} />
          </>
        ) : undefined
      }>
      <ScreenHeader kicker={tournament.name} title={t('title')} />
      {!canEdit && <Muted>{t('readOnly')}</Muted>}
      <View style={[styles.stack, !canEdit && styles.faded, { pointerEvents: canEdit ? 'auto' : 'none' }]}>
        <Card>
          <SwitchRow label={t('enable')} hint={t('enableHint')} value={settings.enabled} onChange={(enabled) => set({ enabled })} />
        </Card>
        {settings.enabled && (
          <>
            <Card style={styles.pad}>
              <Text style={styles.label}>{t('draws')}</Text>
              {tournament.draws.length === 0 ? (
                <Muted small>{t('noDraws')}</Muted>
              ) : (
                <View style={styles.wrap}>
                  {tournament.draws.map((d) =>
                    d.teamsPublic ? (
                      <Chip
                        key={d.id}
                        label={settings.drawIds.includes(d.id) ? `✓ ${d.name}` : d.name}
                        selected={settings.drawIds.includes(d.id)}
                        onPress={() => set({ drawIds: settings.drawIds.includes(d.id) ? settings.drawIds.filter((x) => x !== d.id) : [...settings.drawIds, d.id] })}
                      />
                    ) : (
                      <Text key={d.id} style={styles.hidden}>
                        {t('hiddenTeams', { name: d.name })}
                      </Text>
                    ),
                  )}
                </View>
              )}
              {status.draws
                .filter((d) => settings.drawIds.includes(d.drawId))
                .map((d) => (
                  <Text key={d.drawId} style={styles.state}>
                    {d.name} · {t('drawState', { state: d.state, count: d.participants })}
                  </Text>
                ))}
              <Muted small>{t('drawsHint')}</Muted>
              {tournament.draws.some((d) => !d.teamsPublic) && <Muted small>{t('hiddenTeamsHint')}</Muted>}
            </Card>
            <Card style={styles.pad}>
              <Text style={styles.label}>{t('scale')}</Text>
              <Text style={styles.text}>{t('scaleText')}</Text>
            </Card>
            <Card style={styles.pad}>
              <Text style={styles.label}>{t('prize')}</Text>
              <TextInput
                accessibilityLabel={t('prize')}
                value={settings.prize}
                maxLength={PREDICTION_PRIZE_MAX}
                placeholder={t('prizePlaceholder')}
                placeholderTextColor={colors.placeholder}
                onChangeText={(prize) => set({ prize })}
                style={[styles.input, webNoOutline]}
              />
            </Card>
            <Text style={styles.note}>
              {t.rich('publicNote', { strong: (chunks) => <Text style={styles.bold}>{chunks}</Text> })}
            </Text>
          </>
        )}
      </View>
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  stack: { gap: 12 },
  faded: { opacity: 0.6 },
  pad: { padding: 14, gap: 8 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  text: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hidden: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted, paddingVertical: 8 },
  state: { fontFamily: fontFamily.body, fontSize: 13, color: c.text },
  input: { minHeight: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.background, fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  note: { padding: 12, borderRadius: 16, backgroundColor: c.glow, fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.text, overflow: 'hidden' },
  bold: { fontFamily: fontFamily.bodySemiBold },
}));
