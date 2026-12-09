import {
  DESCRIPTION_MAX,
  PUBLIC_SECTIONS,
  PUBLIC_TEXT_MAX,
  TOURNAMENT_THEMES,
  displayableUrl,
  publicPageSchema,
  publicSlugSchema,
  qrCode,
  slugFromText,
  themePreferenceText,
  themes,
  type PublicPageSettings,
  type TournamentTheme,
} from '@tournois/core';
import { getDataErrorMessage, savePublicPage, setTournamentPublished, type TournamentDetail } from '@tournois/supabase';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, Text, TextInput, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { MediaSettings } from '@/components/public/media-settings';
import { FormMessage, TextField, webNoOutline } from '@/components/form';
import { Card, LoadState, Muted, Screen, ScreenHeader, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { publicTournamentUrl } from '@/lib/public';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** Réglages « Page publique » (lot 6, maquette Public-Parametres) : organisateur et co-organisateurs. */
export default function PublicPageSettingsScreen() {
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const tr = useTranslations('publicSettings');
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
  const router = useRouter();
  const t = useTranslations('publicSettings');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const canEdit = canEditTournament(tournament.myRole);
  const [settings, setSettings] = useState<PublicPageSettings>(tournament.publicPage);
  const [slug, setSlug] = useState(tournament.publicSlug);
  const [slugError, setSlugError] = useState<string | undefined>();
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [saving, setSaving] = useState(false);
  const published = tournament.status === 'published';
  const url = publicTournamentUrl(tournament.publicSlug);
  const qr = useMemo(() => qrCode(url), [url]);
  const visible = tournament.draws.filter((d) => d.teamsPublic).length;

  const set = (patch: Partial<PublicPageSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };

  const save = async () => {
    setSlugError(undefined);
    const parsed = publicPageSchema.safeParse(settings);
    const parsedSlug = publicSlugSchema.safeParse(slug);
    if (!parsedSlug.success) {
      setSlugError(parsedSlug.error.issues[0]?.message);
      return;
    }
    if (!parsed.success) {
      setMessage({ tone: 'error', text: parsed.error.issues[0]?.message ?? 'errors.data.invalid' });
      return;
    }
    setSaving(true);
    try {
      const saved = await savePublicPage(supabase, tournament.id, parsed.data as PublicPageSettings, parsedSlug.data);
      setSettings(saved.page);
      setSlug(saved.publicSlug);
      setMessage({ tone: 'success', text: t('saved') });
      onSaved();
    } catch (e) {
      const text = getDataErrorMessage(e);
      if (text.includes('public_slug')) setSlugError(text);
      else setMessage({ tone: 'error', text });
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = () => {
    const run = async () => {
      try {
        await setTournamentPublished(supabase, tournament.id, !published);
        setMessage({ tone: 'success', text: t('statusSaved') });
        onSaved();
      } catch (e) {
        setMessage({ tone: 'error', text: getDataErrorMessage(e) });
      }
    };
    const text = published ? t('unpublishConfirm') : t('publishConfirm');
    if (Platform.OS === 'web') {
      if (window.confirm(text)) run();
      return;
    }
    Alert.alert(published ? t('unpublish') : t('publish'), text, [
      { text: i18n.t('common.cancel'), style: 'cancel' },
      { text: published ? t('unpublish') : t('publish'), style: published ? 'destructive' : 'default', onPress: run },
    ]);
  };

  const themeName = (theme: TournamentTheme) => (theme === 'visitor' ? t('visitorTheme') : themePreferenceText(i18n, theme).name);

  return (
    <Screen
      footer={
        canEdit ? (
          <>
            {message?.tone === 'error' ? <FormMessage message={errorText(message.text)} /> : <SuccessText message={message?.text} />}
            <Button label={t('save')} onPress={save} loading={saving} />
          </>
        ) : undefined
      }>
      <ScreenHeader kicker={tournament.name} title={t('title')} />

      <View style={[styles.status, published ? styles.statusOn : styles.statusOff]}>
        <View style={styles.flex}>
          <Text style={[styles.statusTitle, !published && styles.statusTitleOff]}>{published ? t('online') : t('draft')}</Text>
          <Text style={[styles.statusText, !published && styles.statusTextOff]}>
            {published ? (tournament.visibility === 'public' ? t('onlinePublic') : t('onlinePrivate')) : t('draftText')}
          </Text>
        </View>
        {canEdit && (
          <Pressable accessibilityRole="button" onPress={toggleStatus} style={[styles.statusButton, !published && styles.statusButtonOff]}>
            <Text style={[styles.statusButtonText, !published && styles.statusButtonTextOff]}>{published ? t('unpublish') : t('publish')}</Text>
          </Pressable>
        )}
      </View>
      {!canEdit && <Muted>{t('readOnly')}</Muted>}

      <View style={[styles.stack, { pointerEvents: canEdit ? 'auto' : 'none' }, !canEdit && styles.faded]}>
        <Card style={styles.pad}>
          <Text style={styles.label}>{t('address')}</Text>
          <View style={[styles.slugRow, !!slugError && styles.slugError]}>
            <Text style={styles.slugPrefix}>{displayableUrl(url).replace(tournament.publicSlug, '')}</Text>
            <TextInput
              value={slug}
              onChangeText={(v) => {
                setSlug(slugFromText(v));
                setSlugError(undefined);
              }}
              accessibilityLabel={t('addressLabel')}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={64}
              style={[styles.slugInput, webNoOutline]}
            />
          </View>
          {!!slugError && <Text style={styles.errorText}>{errorText(slugError)}</Text>}
          <Text style={styles.hint}>{t('addressHint')}</Text>
          <View style={styles.row}>
            <SmallButton
              label={copied ? t('copied') : t('copy')}
              onPress={async () => {
                await Clipboard.setStringAsync(url).catch(() => {});
                setCopied(true);
              }}
            />
            <SmallButton label={t('qr')} onPress={() => setShowQr((v) => !v)} />
            <SmallButton label={t('preview')} accent onPress={() => router.push({ pathname: '/t/[slug]', params: { slug: tournament.publicSlug } })} />
          </View>
          {showQr && (
            <View style={styles.qrBox}>
              <Svg width={132} height={132} viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} accessibilityLabel={t('qr')}>
                <Rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill="#FFFFFF" />
                <Path d={qr.path} fill="#0B2423" />
              </Svg>
              <Text style={[styles.hint, styles.flex]}>{t('qrHint')}</Text>
            </View>
          )}
        </Card>

        <MediaSettings
          tournamentId={tournament.id}
          tournamentName={tournament.name}
          sport={tournament.sport}
          city={tournament.city}
          venue={tournament.venue}
          startsOn={tournament.startsOn}
          endsOn={tournament.endsOn}
          displayTheme={tournament.displaySettings.theme}
          publicUrl={url}
          initial={tournament.media}
          canEdit={canEdit}
        />

        <Card style={styles.pad}>
          <Text style={styles.label}>{t('presentation')}</Text>
          <Text style={styles.small}>{t('description')}</Text>
          <TextInput
            value={settings.description}
            onChangeText={(description) => set({ description })}
            accessibilityLabel={t('description')}
            placeholder={t('descriptionPlaceholder')}
            placeholderTextColor={colors.placeholder}
            multiline
            maxLength={DESCRIPTION_MAX}
            style={[styles.textarea, webNoOutline]}
          />
          <Text style={styles.small}>{t('colors')}</Text>
          <Text style={styles.hint}>{t('colorsHint')}</Text>
          <View style={styles.themes} role="radiogroup" aria-label={t('colors')}>
            {TOURNAMENT_THEMES.map((theme) => {
              const on = settings.theme === theme;
              const swatch = theme === 'visitor' ? null : themes[theme].colors;
              return (
                <Pressable key={theme} role="radio" aria-checked={on} onPress={() => set({ theme })} style={[styles.theme, on && styles.themeOn]}>
                  <View style={[styles.swatch, { backgroundColor: swatch?.background ?? colors.background }]}>
                    <View style={[styles.swatchDot, { backgroundColor: swatch?.accent ?? colors.accent }]} />
                  </View>
                  <Text style={styles.themeText} numberOfLines={2}>
                    {themeName(theme)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        <Card style={styles.pad}>
          <Text style={styles.label}>{t('infos')}</Text>
          <TextField
            label={t('venueAddress')}
            value={settings.address}
            onChangeText={(address) => set({ address })}
            placeholder={t('venueAddressPlaceholder')}
            maxLength={PUBLIC_TEXT_MAX}
          />
          <Text style={styles.hint}>{t('venueAddressHint', { venue: tournament.venue })}</Text>
          <TextField
            label={t('contact')}
            value={settings.contact}
            onChangeText={(contact) => set({ contact })}
            placeholder={t('contactPlaceholder')}
            autoCapitalize="none"
            maxLength={PUBLIC_TEXT_MAX}
          />
          <Text style={styles.hint}>{t('contactHint')}</Text>
        </Card>

        <Text style={styles.h2}>{t('sections')}</Text>
        <Card>
          {PUBLIC_SECTIONS.map((key, i) => (
            <View key={key} style={i > 0 && styles.divider}>
              <SwitchRow
                label={t(`sectionItems.${key}.name`)}
                hint={t(`sectionItems.${key}.hint`, { visible, total: tournament.draws.length })}
                value={settings.sections[key]}
                onChange={(v) => set({ sections: { ...settings.sections, [key]: v } })}
              />
            </View>
          ))}
        </Card>
      </View>
    </Screen>
  );
}

function SmallButton({ label, onPress, accent }: { label: string; onPress: () => void; accent?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.small_button, accent && styles.smallAccent, pressed && styles.pressed]}>
      <Text style={[styles.smallText, accent && styles.smallTextAccent]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  stack: { gap: 14 },
  faded: { opacity: 0.6 },
  pressed: { opacity: 0.8 },
  pad: { padding: 14, gap: 10 },
  row: { flexDirection: 'row', gap: 8 },
  divider: { borderTopWidth: 1, borderTopColor: c.borderSubtle },
  h2: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  small: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  hint: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  errorText: { fontFamily: fontFamily.body, fontSize: 13, color: c.danger },
  status: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18 },
  statusOn: { backgroundColor: c.accent },
  statusOff: { backgroundColor: c.warningSurface, borderWidth: 1, borderColor: c.warningBorder },
  statusTitle: { fontFamily: fontFamily.display, fontSize: 17, color: c.onAccent },
  statusTitleOff: { color: c.warning },
  statusText: { fontFamily: fontFamily.body, fontSize: 12, color: c.onAccent },
  statusTextOff: { color: c.warning },
  statusButton: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.background, justifyContent: 'center' },
  statusButtonOff: { backgroundColor: c.accent },
  statusButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  statusButtonTextOff: { color: c.onAccent },
  slugRow: { flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: 14, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.background, paddingLeft: 12 },
  slugError: { borderColor: c.danger },
  slugPrefix: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  slugInput: { flex: 1, minWidth: 0, height: 46, paddingRight: 12, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  small_button: { flex: 1, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  smallAccent: { backgroundColor: c.accent, borderColor: c.accent },
  smallText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  smallTextAccent: { color: c.onAccent },
  qrBox: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, backgroundColor: c.background },
  textarea: { minHeight: 96, borderRadius: 14, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.background, padding: 12, fontFamily: fontFamily.body, fontSize: 15, color: c.text, textAlignVertical: 'top' },
  themes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  theme: { flexBasis: '30%', flexGrow: 1, alignItems: 'center', gap: 6, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: c.fieldBorder },
  themeOn: { borderWidth: 2, borderColor: c.accent },
  swatch: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: c.border, alignItems: 'flex-end', justifyContent: 'flex-end', padding: 6 },
  swatchDot: { width: 12, height: 12, borderRadius: 6 },
  themeText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text, textAlign: 'center' },
}));
