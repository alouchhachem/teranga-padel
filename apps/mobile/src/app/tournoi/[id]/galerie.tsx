import { GALLERY_CONTRIBUTORS, GALLERY_RETENTION_DAYS, formatDateLong, galleryUntil, type GallerySettings } from '@tournois/core';
import { NO_GALLERY, getDataErrorMessage, getGallery, saveGallerySettings, type GalleryData, type TournamentDetail } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Card, Chip, LoadState, Muted, Screen, ScreenHeader, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { confirmAction } from '@/lib/gallery';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Réglages « Galerie photos » (maquette Galerie-Reglages) : organisateur et co-organisateurs. */
export default function GallerySettingsScreen() {
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const tr = useTranslations('gallerySettings');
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
  const router = useRouter();
  const t = useTranslations('gallerySettings');
  const i18n = useCoreI18n();
  const canEdit = canEditTournament(tournament.myRole);
  const [saved, setSaved] = useState<GallerySettings>(tournament.gallery);
  const [settings, setSettings] = useState<GallerySettings>(tournament.gallery);
  const [gallery, setGallery] = useState<GalleryData>(NO_GALLERY);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    // Nombre de photos (en attente, signalées) : lecture de l'organisation, même en brouillon.
    getGallery(supabase, tournament.publicSlug).then(setGallery, () => {});
  }, [tournament.publicSlug]);

  const photos = gallery.enabled ? gallery.photos : [];
  const stats = { count: photos.length, pending: photos.filter((p) => p.status === 'pending').length, reported: photos.filter((p) => (p.reports ?? 0) > 0).length };
  const until = galleryUntil(tournament.endsOn, settings.retentionDays);
  const disabling = saved.enabled && !settings.enabled && stats.count > 0;

  const set = (patch: Partial<GallerySettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };
  const run = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const result = await saveGallerySettings(supabase, tournament.id, settings);
      setSettings(result.settings);
      setSaved(result.settings);
      if (!result.settings.enabled && saved.enabled) {
        setGallery(NO_GALLERY);
        setMessage({ tone: 'success', text: t('disabled', { count: result.removed }) });
      } else {
        setMessage({ tone: 'success', text: t('saved') });
        getGallery(supabase, tournament.publicSlug).then(setGallery, () => {});
      }
      onSaved();
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setSaving(false);
    }
  };
  const save = () =>
    disabling
      ? confirmAction(t('disableButton', { count: stats.count }), t('disableConfirm', { count: stats.count }), { cancel: i18n.t('common.cancel'), confirm: t('disableButton', { count: stats.count }) }, run, true)
      : run();

  return (
    <Screen
      footer={
        canEdit ? (
          <>
            {message?.tone === 'error' ? <FormMessage message={message.text} /> : <SuccessText message={message?.text} />}
            <Button label={disabling ? t('disableButton', { count: stats.count }) : t('save')} onPress={save} loading={saving} />
          </>
        ) : undefined
      }>
      <ScreenHeader kicker={tournament.name} title={t('title')} />
      {!canEdit && <Muted>{t('readOnly')}</Muted>}
      {saved.enabled && !gallery.enabled && tournament.status === 'published' && <Text style={styles.warning}>{t('expiredNote')}</Text>}
      <View style={[styles.stack, !canEdit && styles.faded, { pointerEvents: canEdit ? 'auto' : 'none' }]}>
        <Card>
          <SwitchRow label={t('enable')} hint={t('enableHint')} value={settings.enabled} onChange={(enabled) => set({ enabled })} />
          {saved.enabled && gallery.enabled && <Text style={styles.stats}>{t('stats', stats)}</Text>}
        </Card>
        {settings.enabled && (
          <>
            <Card style={styles.pad}>
              <Text style={styles.label}>{t('who')}</Text>
              <View style={styles.wrap}>
                {GALLERY_CONTRIBUTORS.map((who) => (
                  <Chip key={who} label={t(who === 'team' ? 'whoTeam' : 'whoAccounts')} selected={settings.contributors === who} onPress={() => set({ contributors: who })} />
                ))}
              </View>
              <Muted small>{t('whoHint')}</Muted>
            </Card>
            <Card>
              <SwitchRow label={t('moderation')} hint={t('moderationHint')} value={settings.moderation} onChange={(moderation) => set({ moderation })} />
            </Card>
            <Card style={styles.pad}>
              <Text style={styles.label}>{t('retention')}</Text>
              <View style={styles.wrap}>
                {GALLERY_RETENTION_DAYS.map((days) => (
                  <Chip key={days} label={t('days', { count: days })} selected={settings.retentionDays === days} onPress={() => set({ retentionDays: days })} />
                ))}
              </View>
              <Text style={styles.text} testID="gallery-until">
                {t.rich('until', { date: formatDateLong(i18n.locale, until), strong: (chunks) => <Text style={styles.bold}>{chunks}</Text> })}
              </Text>
            </Card>
            <Text style={styles.note}>{t('note')}</Text>
            {tournament.status !== 'published' && <Muted small>{t('draftNote')}</Muted>}
          </>
        )}
        {saved.enabled && gallery.enabled && (
          <Text
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/t/[slug]', params: { slug: tournament.publicSlug, onglet: 'photos' } })}
            style={styles.link}>
            {stats.pending + stats.reported > 0 ? t('moderate') : t('viewPublic')} →
          </Text>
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
  text: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  bold: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  stats: { paddingHorizontal: 16, paddingBottom: 14, fontFamily: fontFamily.body, fontSize: 13, color: c.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  note: { padding: 12, borderRadius: 16, backgroundColor: c.glow, fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.text, overflow: 'hidden' },
  warning: { padding: 12, borderRadius: 16, backgroundColor: c.warningSurface, fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.warning, overflow: 'hidden' },
  link: { alignSelf: 'flex-start', paddingVertical: 6, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
}));
