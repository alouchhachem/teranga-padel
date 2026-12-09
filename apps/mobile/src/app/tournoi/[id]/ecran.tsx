import {
  ANNOUNCEMENT_MAX,
  DEFAULT_SITE_URL,
  DISPLAY_SCREENS,
  SCREEN_SECONDS,
  SCROLL_SPEEDS,
  THEME_IDS,
  displayPath,
  displayableUrl,
  displaySettingsSchema,
  qrCode,
  rotationCycleSeconds,
  siteUrl,
  stepScreenSeconds,
  themes,
  type DisplaySettings,
} from '@tournois/core';
import { localizedPath, type Locale } from '@tournois/i18n';
import { getDataErrorMessage, saveDisplaySettings, type TournamentDetail } from '@tournois/supabase';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useLocale, useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Card, CheckRow, Chip, LoadState, Muted, Screen, ScreenHeader, Segmented, StepperRow, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Réglages « Affichage sur écrans » (lot 7, maquette Ecran-Parametres) : organisateur et co-organisateurs. */
export default function DisplaySettingsScreen() {
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const tr = useTranslations('displaySettings');
  if (!t) {
    return (
      <Screen>
        <ScreenHeader title={tr('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  return <DisplayForm key={t.id} tournament={t} onSaved={reload} />;
}

function DisplayForm({ tournament, onSaved }: { tournament: TournamentDetail; onSaved: () => void }) {
  const styles = useStyles();
  const t = useTranslations('displaySettings');
  const i18n = useCoreI18n();
  const locale = useLocale();
  const canEdit = canEditTournament(tournament.myRole);
  const [settings, setSettings] = useState<DisplaySettings>(tournament.displaySettings);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [saving, setSaving] = useState(false);

  const base = process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL;
  const path = displayPath(tournament.publicSlug);
  const url = siteUrl(base, path);
  const previewUrl = siteUrl(base, localizedPath(locale as Locale, path));
  const qr = useMemo(() => qrCode(url), [url]);

  const poolDraws = tournament.draws.filter((d) => d.poolCount > 0);
  const visible = poolDraws.filter((d) => d.teamsPublic);
  const chosen = settings.standingsDrawIds ?? visible.map((d) => d.id);
  const standingsCount = settings.screens.standings ? visible.filter((d) => chosen.includes(d.id)).length : 0;
  const count = Math.max(1, DISPLAY_SCREENS.filter((k) => k !== 'standings' && settings.screens[k]).length + standingsCount);

  const set = (patch: Partial<DisplaySettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };

  const copy = async () => {
    await Clipboard.setStringAsync(url);
    setCopied(true);
  };

  const save = async () => {
    const parsed = displaySettingsSchema.safeParse(settings);
    if (!parsed.success) {
      setMessage({ tone: 'error', text: parsed.error.issues[0]?.message ?? 'errors.data.invalid' });
      return;
    }
    setSaving(true);
    try {
      setSettings(await saveDisplaySettings(supabase, tournament.id, parsed.data as DisplaySettings));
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

      <View style={styles.linkCard}>
        <Text style={styles.linkTitle}>{t('link')}</Text>
        <Text selectable style={styles.url}>
          {displayableUrl(url)}
        </Text>
        <Text style={styles.linkHint}>{t('linkHint')}</Text>
        <View style={styles.row}>
          <LinkButton label={copied ? t('copied') : t('copyShort')} onPress={copy} />
          <LinkButton label={t('qr')} onPress={() => setShowQr((v) => !v)} selected={showQr} />
          <LinkButton label={t('preview')} onPress={() => WebBrowser.openBrowserAsync(previewUrl)} accent />
        </View>
        {showQr && (
          <View style={styles.qrBox}>
            <Svg width={132} height={132} viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} accessibilityLabel={t('qrTitle')}>
              <Rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill="#FFFFFF" />
              <Path d={qr.path} fill="#0B2423" />
            </Svg>
            <Text style={styles.qrHint}>{t('qrHint')}</Text>
          </View>
        )}
      </View>
      {tournament.status !== 'published' && <Muted small>{t('unpublished')}</Muted>}
      {!canEdit && <Muted>{t('readOnly')}</Muted>}

      <View style={[styles.stack, !canEdit && styles.faded, { pointerEvents: canEdit ? 'auto' : 'none' }]}>
        <Text style={styles.h2}>{t('screensTitle')}</Text>
        <Card>
          {DISPLAY_SCREENS.map((kind, i) => (
            <View key={kind} style={i > 0 && styles.divider}>
              <SwitchRow
                label={t(`screens.${kind}.name`)}
                hint={t(`screens.${kind}.hint`)}
                value={settings.screens[kind]}
                onChange={(v) => set({ screens: { ...settings.screens, [kind]: v } })}
              />
            </View>
          ))}
          {settings.screens.standings && (
            <View style={[styles.draws, styles.divider]}>
              <Text style={styles.label}>{t('standingsDraws')}</Text>
              {poolDraws.length ? (
                <View style={styles.wrap}>
                  {poolDraws.map((d) =>
                    d.teamsPublic ? (
                      <Chip
                        key={d.id}
                        label={chosen.includes(d.id) ? `${d.name} ✓` : d.name}
                        selected={chosen.includes(d.id)}
                        onPress={() => set({ standingsDrawIds: chosen.includes(d.id) ? chosen.filter((x) => x !== d.id) : [...chosen, d.id] })}
                      />
                    ) : (
                      <Text key={d.id} style={styles.hidden}>
                        {d.name} · {t('hiddenTeams')}
                      </Text>
                    ),
                  )}
                </View>
              ) : (
                <Muted small>{t('noPoolDraws')}</Muted>
              )}
            </View>
          )}
        </Card>

        <Card>
          <StepperRow
            label={t('duration')}
            hint={t('cycle', { count, seconds: rotationCycleSeconds(count, settings.screenSeconds) })}
            value={settings.screenSeconds}
            suffix="s"
            min={SCREEN_SECONDS.min}
            max={SCREEN_SECONDS.max}
            onStep={(d) => set({ screenSeconds: stepScreenSeconds(settings.screenSeconds, d) })}
            last
          />
        </Card>

        <Text style={styles.h2}>{t('speed')}</Text>
        <Segmented label={t('speed')} value={settings.scrollSpeed} options={SCROLL_SPEEDS.map((s) => ({ value: s, label: t(`speeds.${s}`) }))} onChange={(scrollSpeed) => set({ scrollSpeed })} />
        <Muted small>{t('speedHint')}</Muted>

        <Text style={styles.h2}>{t('ticker')}</Text>
        <Card style={styles.pad}>
          <Text style={styles.label}>{t('announcement')}</Text>
          <TextInput
            accessibilityLabel={t('announcement')}
            multiline
            maxLength={ANNOUNCEMENT_MAX}
            value={settings.announcement}
            placeholder={t('announcementPlaceholder')}
            placeholderTextColor={styles.placeholder.color}
            onChangeText={(announcement) => set({ announcement })}
            style={styles.input}
          />
          <Text style={styles.counter}>
            {settings.announcement.length}/{ANNOUNCEMENT_MAX}
          </Text>
          <CheckRow label={t('tickerResults')} checked={settings.tickerResults} onChange={(tickerResults) => set({ tickerResults })} last />
        </Card>

        <Text style={styles.h2}>{t('theme')}</Text>
        <View style={styles.wrap}>
          {THEME_IDS.filter((id) => themes[id].scheme === 'dark')
            .concat(THEME_IDS.filter((id) => themes[id].scheme !== 'dark'))
            .map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                aria-pressed={settings.theme === id}
                onPress={() => set({ theme: id })}
                style={[styles.theme, settings.theme === id && styles.themeOn]}>
                <View style={[styles.swatch, { backgroundColor: themes[id].colors.background }]}>
                  <View style={[styles.swatchDot, { backgroundColor: themes[id].colors.accent }]} />
                </View>
                <Text style={styles.themeText}>
                  {i18n.t(`core.themes.${id}.name`)}
                  {settings.theme === id ? ' ✓' : ''}
                </Text>
              </Pressable>
            ))}
        </View>
        <Muted small>{t('themeHint')}</Muted>
      </View>
    </Screen>
  );
}

function LinkButton({ label, onPress, accent, selected }: { label: string; onPress: () => void; accent?: boolean; selected?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.linkButton, accent && styles.linkButtonAccent, pressed && styles.pressed]}>
      <Text style={[styles.linkButtonText, accent && styles.linkButtonTextAccent]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((c) => ({
  stack: { gap: 14 },
  faded: { opacity: 0.6 },
  pad: { padding: 16, gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  divider: { borderTopWidth: 1, borderTopColor: c.borderSubtle },
  draws: { padding: 16, gap: 8 },
  h2: { fontFamily: fontFamily.display, fontSize: 18, color: c.text, marginTop: 4 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  hidden: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderStyle: 'dashed', borderColor: c.fieldBorder },
  linkCard: { backgroundColor: c.accent, borderRadius: 18, padding: 16, gap: 10 },
  linkTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.onAccent },
  url: { fontFamily: fontFamily.display, fontSize: 15, color: c.onAccent, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  linkHint: { fontFamily: fontFamily.body, fontSize: 13, color: c.onAccent, opacity: 0.85 },
  linkButton: { flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  linkButtonAccent: { backgroundColor: c.onAccent },
  linkButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  linkButtonTextAccent: { color: c.accent },
  pressed: { opacity: 0.8 },
  qrBox: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.background, borderRadius: 16, padding: 12 },
  qrHint: { flex: 1, fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  input: {
    minHeight: 64,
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
  theme: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder },
  themeOn: { borderWidth: 2, borderColor: c.accent },
  swatch: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  swatchDot: { width: 10, height: 10, borderRadius: 5 },
  themeText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
}));
