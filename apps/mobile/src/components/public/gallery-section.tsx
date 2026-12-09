import {
  GALLERY_SIGNED_URL_SECONDS,
  PHOTO_PICK_MAX,
  filterPhotos,
  formatDateLong,
  galleryCountdown,
  galleryDays,
  intlTag,
  parseIsoDate,
  photosLeft,
  type GalleryFilter,
  type GalleryPhoto,
} from '@tournois/core';
import {
  deleteGalleryPhoto,
  getDataErrorMessage,
  getGallery,
  publishGalleryPhoto,
  reportGalleryPhoto,
  signGalleryUrls,
  uploadGalleryPhoto,
  type GalleryData,
} from '@tournois/supabase';
import * as ImagePicker from 'expo-image-picker';
import { useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { confirmAction, preparePhoto, savePhoto } from '@/lib/gallery';
import { publicTournamentUrl, setPendingPath } from '@/lib/public';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type OpenGallery = Extract<GalleryData, { enabled: true }>;
type Message = { tone: 'error' | 'success'; text: string } | null;

/** « Samedi 21 » : filtre par journée. */
function dayLabel(locale: string, iso: string): string {
  const text = new Intl.DateTimeFormat(intlTag(locale), { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).format(parseIsoDate(iso));
  return text.charAt(0).toLocaleUpperCase(intlTag(locale)) + text.slice(1);
}

/** Message d'erreur d'une action : clé de la galerie (préparation) ou erreur de données traduite. */
function errorKey(e: unknown): string {
  return e instanceof Error && e.message.startsWith('gallery.') ? e.message : getDataErrorMessage(e);
}

/**
 * Onglet « Photos » de la page publique dans l'app (maquette Galerie-Public) : bandeau de conservation (renforcé
 * 2 jours avant la suppression), Ajouter (plusieurs photos, réduites sur le téléphone), Tout télécharger (ouvre
 * le site, qui prépare le ZIP), filtres Toutes / par jour / Mes photos (+ À valider et Signalées pour
 * l'organisation), grille de vignettes et visionneuse (agrandir, enregistrer, signaler, retirer, publier).
 */
export function GallerySection({
  slug,
  tournamentName,
  signedIn,
  initial,
  onUpdate,
}: {
  slug: string;
  tournamentName: string;
  signedIn: boolean;
  initial: OpenGallery;
  onUpdate: (gallery: GalleryData) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations('gallery');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const { width } = useWindowDimensions();
  const [gallery, setGallery] = useState(initial);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<GalleryFilter>({ kind: 'all' });
  const [viewer, setViewer] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [askSignIn, setAskSignIn] = useState(false);

  const reload = useCallback(async () => {
    const next = await getGallery(supabase, slug);
    onUpdate(next);
    if (next.enabled) setGallery(next);
    return next;
  }, [slug, onUpdate]);

  // Vignettes : adresses signées, renouvelées (relecture de la galerie) avant leur expiration.
  const paths = useMemo(() => gallery.photos.map((p) => p.thumbPath), [gallery.photos]);
  useEffect(() => {
    let cancelled = false;
    const missing = paths.filter((p) => !thumbs[p]);
    if (!missing.length) return;
    signGalleryUrls(supabase, missing)
      .then((urls) => {
        if (!cancelled) setThumbs((current) => ({ ...current, ...urls }));
      })
      .catch(() => {
        if (!cancelled) setMessage({ tone: 'error', text: t('errors.loadFailed') });
      });
    return () => {
      cancelled = true;
    };
  }, [paths, thumbs, t]);
  useEffect(() => {
    const timer = setInterval(() => {
      setThumbs({});
      reload().catch(() => {});
    }, (GALLERY_SIGNED_URL_SECONDS - 600) * 1000);
    return () => clearInterval(timer);
  }, [reload]);

  const countdown = galleryCountdown(gallery.until, gallery.today);
  const untilText = formatDateLong(i18n.locale, gallery.until);
  const days = galleryDays(gallery.photos);
  const shown = filterPhotos(gallery.photos, filter);
  const pending = gallery.photos.filter((p) => p.status === 'pending').length;
  const reported = gallery.photos.filter((p) => (p.reports ?? 0) > 0).length;
  const published = gallery.photos.filter((p) => p.status === 'published').length;
  const left = photosLeft(gallery);
  const columns = width >= 520 ? 4 : 3;
  const tile = (Math.min(width, 560) - 40 - 6 * (columns - 1)) / columns;

  const goSignIn = (path: Href) => {
    setPendingPath(`/t/${slug}?onglet=photos`);
    router.push(path);
  };

  const add = async () => {
    setMessage(null);
    if (Platform.OS !== 'web') {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) return setMessage({ tone: 'error', text: t('galleryDenied') });
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, Math.min(PHOTO_PICK_MAX, left)),
      quality: 1,
      exif: false,
    });
    if (picked.canceled || !picked.assets.length) return;
    const list = picked.assets.slice(0, Math.min(PHOTO_PICK_MAX, left));
    setUpload({ done: 0, total: list.length });
    let ok = 0;
    let waiting = 0;
    let failed = 0;
    let lastError: string | null = null;
    for (const [index, asset] of list.entries()) {
      try {
        const status = await uploadGalleryPhoto(supabase, gallery.tournamentId, await preparePhoto(asset));
        if (status === 'published') ok += 1;
        else waiting += 1;
      } catch (e) {
        failed += 1;
        lastError = errorKey(e);
      }
      setUpload({ done: index + 1, total: list.length });
    }
    setUpload(null);
    await reload().catch(() => {});
    const parts = [
      ok ? t('addedPublished', { count: ok }) : null,
      waiting ? t('addedPending', { count: waiting }) : null,
      failed ? `${t('addFailed', { count: failed })} ${errorText(lastError)}` : null,
    ].filter(Boolean);
    setMessage({ tone: failed ? 'error' : 'success', text: parts.join(' ') });
  };

  const filters: { key: string; label: string; value: GalleryFilter }[] = [
    { key: 'all', label: t('filterAll'), value: { kind: 'all' } },
    ...days.map((day) => ({ key: day, label: dayLabel(i18n.locale, day), value: { kind: 'day', day } as GalleryFilter })),
    ...(signedIn || gallery.canAdd ? [{ key: 'mine', label: t('filterMine'), value: { kind: 'mine' } as GalleryFilter }] : []),
    ...(gallery.canModerate
      ? [
          { key: 'pending', label: t('filterPending', { count: pending }), value: { kind: 'pending' } as GalleryFilter },
          { key: 'reported', label: t('filterReported', { count: reported }), value: { kind: 'reported' } as GalleryFilter },
        ]
      : []),
  ];
  const same = (a: GalleryFilter, b: GalleryFilter) => a.kind === b.kind && (a.kind !== 'day' || (b.kind === 'day' && a.day === b.day));
  const index = viewer ? shown.findIndex((p) => p.id === viewer) : -1;

  return (
    <View style={styles.gap} testID="gallery">
      <View>
        <Text style={styles.kicker}>{t('kicker', { tournament: tournamentName, count: published }).toUpperCase()}</Text>
        <Text style={styles.title} accessibilityRole="header">
          {t('title')}
        </Text>
      </View>

      <View role="status" style={[styles.banner, countdown.soon && styles.bannerSoon]} testID="gallery-banner">
        <Text style={[styles.bannerTitle, countdown.soon && styles.bannerTitleSoon]}>
          {countdown.soon ? `⚠ ${t('soonTitle', { days: countdown.days })}` : `⏳ ${t('until', { date: untilText })}`}
        </Text>
        <Text style={[styles.bannerText, countdown.soon && styles.bannerTextSoon]}>{countdown.soon ? t('soonText', { date: untilText }) : t('untilText')}</Text>
      </View>

      <View style={styles.row}>
        {(gallery.canAdd || !signedIn) && (
          <Pressable
            accessibilityRole="button"
            disabled={upload !== null || (gallery.canAdd && left === 0)}
            onPress={() => (gallery.canAdd ? add() : setAskSignIn((v) => !v))}
            style={({ pressed }) => [styles.button, styles.buttonPrimary, (upload !== null || (gallery.canAdd && left === 0)) && styles.disabled, pressed && styles.pressed]}>
            {upload && <ActivityIndicator color={styles.buttonPrimaryText.color} size="small" />}
            <Text style={styles.buttonPrimaryText}>
              {upload ? t('adding', { done: upload.done, total: upload.total }) : `＋ ${t('add')}`}
            </Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="link"
          disabled={!published}
          onPress={() => Linking.openURL(`${publicTournamentUrl(slug)}?onglet=photos`)}
          style={({ pressed }) => [styles.button, !published && styles.disabled, pressed && styles.pressed]}>
          <Text style={styles.buttonText}>
            ⬇︎ {t('downloadAll')}
          </Text>
        </Pressable>
      </View>

      {askSignIn && !signedIn && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('signInTitle')}</Text>
          <Text style={styles.muted}>{t('signInText')}</Text>
          <Pressable accessibilityRole="button" onPress={() => goSignIn('/connexion')} style={[styles.button, styles.buttonPrimary]}>
            <Text style={styles.buttonPrimaryText}>{i18n.t('common.signIn')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => goSignIn('/inscription')} style={styles.button}>
            <Text style={styles.buttonText}>{i18n.t('common.signUp')}</Text>
          </Pressable>
        </View>
      )}
      {signedIn && !gallery.canAdd && <Text style={styles.muted}>{t('teamOnly')}</Text>}
      {gallery.canAdd && (
        <Text style={styles.muted}>
          {left > 0 ? t('left', { count: left }) : t('full')} {!gallery.directPublish && t('moderationNotice')}
        </Text>
      )}
      <Text style={styles.small}>{t('appDownloadNote')}</Text>
      {message && (
        <Text role={message.tone === 'error' ? 'alert' : 'status'} style={[styles.message, message.tone === 'error' && styles.error]}>
          {message.text}
        </Text>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} aria-label={t('filtersLabel')}>
        {filters.map((f) => (
          <Pressable
            key={f.key}
            accessibilityRole="button"
            accessibilityState={{ selected: same(filter, f.value) }}
            onPress={() => setFilter(f.value)}
            style={[styles.chip, same(filter, f.value) && styles.chipOn]}>
            <Text style={[styles.chipText, same(filter, f.value) && styles.chipTextOn]}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {gallery.canModerate && <Text style={styles.small}>{t('moderationNote')}</Text>}

      {shown.length === 0 ? (
        <Text style={styles.empty}>{gallery.photos.length ? t('emptyFilter') : t('empty')}</Text>
      ) : (
        <View style={styles.grid} testID="gallery-grid">
          {shown.map((photo, i) => (
            <Pressable
              key={photo.id}
              accessibilityRole="button"
              accessibilityLabel={t('open', { index: i + 1 })}
              onPress={() => setViewer(photo.id)}
              style={[styles.tile, { width: tile, height: tile }]}>
              {thumbs[photo.thumbPath] && (
                <Image source={{ uri: thumbs[photo.thumbPath] }} accessibilityLabel={t('alt', { index: i + 1, tournament: tournamentName })} style={styles.thumb} />
              )}
              {(photo.status === 'pending' || (photo.reports ?? 0) > 0) && (
                <View style={styles.badges}>
                  {photo.status === 'pending' && <Text style={styles.pending}>{t('pendingBadge')}</Text>}
                  {(photo.reports ?? 0) > 0 && <Text style={styles.reported}>{t('reportedBadge', { count: photo.reports ?? 0 })}</Text>}
                </View>
              )}
            </Pressable>
          ))}
        </View>
      )}
      <Text style={styles.small}>{t('hintApp')}</Text>
      {gallery.canAdd && <Text style={styles.small}>{t('reduceNote')}</Text>}

      {index >= 0 && (
        <Viewer
          photos={shown}
          index={index}
          tournamentName={tournamentName}
          gallery={gallery}
          signedIn={signedIn}
          onMove={(i) => setViewer(shown[i]?.id ?? null)}
          onClose={() => setViewer(null)}
          onChanged={async (text) => {
            setMessage(text ? { tone: 'success', text } : null);
            await reload().catch(() => {});
          }}
          onAskSignIn={() => {
            setViewer(null);
            setAskSignIn(true);
          }}
        />
      )}
    </View>
  );
}

/** Visionneuse plein écran : photo, précédente / suivante, enregistrer, publier, signaler, retirer. */
function Viewer({
  photos,
  index,
  tournamentName,
  gallery,
  signedIn,
  onMove,
  onClose,
  onChanged,
  onAskSignIn,
}: {
  photos: GalleryPhoto[];
  index: number;
  tournamentName: string;
  gallery: OpenGallery;
  signedIn: boolean;
  onMove: (index: number) => void;
  onClose: () => void;
  onChanged: (message: string | null) => Promise<void>;
  onAskSignIn: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useTranslations('gallery');
  const errorText = useErrorText();
  const photo = photos[index];
  const [urls, setUrls] = useState<{ id: string; view: string; download: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Message>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([signGalleryUrls(supabase, [photo.path], { expiresIn: 600 }), signGalleryUrls(supabase, [photo.path], { expiresIn: 600, download: true })])
      .then(([view, download]) => {
        if (!cancelled && view[photo.path]) setUrls({ id: photo.id, view: view[photo.path], download: download[photo.path] ?? view[photo.path] });
      })
      .catch(() => {
        if (!cancelled) setNote({ tone: 'error', text: t('errors.loadFailed') });
      });
    return () => {
      cancelled = true;
    };
  }, [photo.id, photo.path, t]);

  const act = async (run: () => Promise<string | null>) => {
    setBusy(true);
    setNote(null);
    try {
      await onChanged(await run());
    } catch (e) {
      setNote({ tone: 'error', text: errorText(errorKey(e)) });
    } finally {
      setBusy(false);
    }
  };
  const labels = { cancel: t('cancel'), confirm: t('confirm') };
  const view = urls?.id === photo.id ? urls : null;
  const canRemove = photo.mine || gallery.canModerate;
  const canReport = photo.status === 'published' && !photo.mine;
  const ratio = photo.width / photo.height;

  const save = async () => {
    if (!view) return;
    setBusy(true);
    setNote(null);
    try {
      const result = await savePhoto(photo, view.download);
      if (result === 'saved') setNote({ tone: 'success', text: t('saved') });
      if (result === 'denied') setNote({ tone: 'error', text: t('saveDenied') });
    } catch {
      setNote({ tone: 'error', text: t('saveFailed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.viewer, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]} testID="gallery-viewer">
        <View style={styles.viewerTop}>
          <Text style={styles.viewerText}>{t('position', { index: index + 1, total: photos.length })}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.viewerButton}>
            <Text style={styles.viewerText}>{t('close')}</Text>
          </Pressable>
        </View>
        <View style={styles.viewerPhoto}>
          {view ? (
            <Image
              source={{ uri: view.view }}
              accessibilityLabel={t('alt', { index: index + 1, tournament: tournamentName })}
              resizeMode="contain"
              style={[styles.viewerImage, { aspectRatio: ratio }]}
            />
          ) : (
            <ActivityIndicator color="#FFFFFF" />
          )}
          {index > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('previous')} onPress={() => onMove(index - 1)} style={[styles.arrow, styles.arrowLeft]}>
              <Text style={styles.arrowText}>‹</Text>
            </Pressable>
          )}
          {index < photos.length - 1 && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('next')} onPress={() => onMove(index + 1)} style={[styles.arrow, styles.arrowRight]}>
              <Text style={styles.arrowText}>›</Text>
            </Pressable>
          )}
        </View>
        <View style={styles.viewerBottom}>
          {(photo.status === 'pending' || !!photo.author || (photo.reports ?? 0) > 0) && (
            <View style={styles.viewerInfo}>
              {photo.status === 'pending' && <Text style={styles.pending}>{t('pendingBadge')}</Text>}
              {(photo.reports ?? 0) > 0 && <Text style={styles.reported}>{t('reportedBadge', { count: photo.reports ?? 0 })}</Text>}
              {!!photo.author && <Text style={styles.viewerMuted}>{t('by', { name: photo.author })}</Text>}
            </View>
          )}
          <View style={styles.viewerActions}>
            <Pressable accessibilityRole="button" disabled={!view || busy} onPress={save} style={[styles.viewerButton, styles.viewerSave, (!view || busy) && styles.disabled]}>
              <Text style={styles.viewerSaveText}>⬇︎ {t('save')}</Text>
            </Pressable>
            {gallery.canModerate && (photo.status === 'pending' || (photo.reports ?? 0) > 0) && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => act(async () => (await publishGalleryPhoto(supabase, photo.id), t('published')))}
                style={[styles.viewerButton, { backgroundColor: colors.accent, borderColor: colors.accent }]}>
                <Text style={[styles.viewerText, { color: colors.onAccent }]}>{t('publish')}</Text>
              </Pressable>
            )}
            {canReport &&
              (photo.reportedByMe ? (
                <View style={[styles.viewerButton, styles.disabled]}>
                  <Text style={styles.viewerText}>{t('reported')}</Text>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() =>
                    signedIn || gallery.canReport
                      ? confirmAction(t('report'), t('reportConfirm'), labels, () => act(async () => (await reportGalleryPhoto(supabase, photo.id), t('reportDone'))))
                      : onAskSignIn()
                  }
                  style={styles.viewerButton}>
                  <Text style={styles.viewerText}>⚑ {t('report')}</Text>
                </Pressable>
              ))}
            {canRemove && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() =>
                  confirmAction(
                    t('remove'),
                    t('removeConfirm'),
                    labels,
                    () =>
                      act(async () => {
                        await deleteGalleryPhoto(supabase, photo);
                        if (photos.length <= 1) onClose();
                        else if (index >= photos.length - 1) onMove(index - 1);
                        return t('removed');
                      }),
                    true,
                  )
                }
                style={[styles.viewerButton, styles.viewerDanger]}>
                <Text style={styles.viewerText}>{t('remove')}</Text>
              </Pressable>
            )}
          </View>
          {note && (
            <Text role={note.tone === 'error' ? 'alert' : 'status'} style={note.tone === 'error' ? styles.viewerError : styles.viewerMuted}>
              {note.text}
            </Text>
          )}
          {busy && <ActivityIndicator color="#FFFFFF" />}
        </View>
      </View>
    </Modal>
  );
}

const useStyles = createThemedStyles((c) => ({
  gap: { gap: 12 },
  row: { flexDirection: 'row', gap: 8 },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.textMuted },
  title: { fontFamily: fontFamily.display, fontSize: 24, lineHeight: 27, color: c.text },
  banner: { padding: 14, borderRadius: 16, backgroundColor: c.text, gap: 4 },
  bannerSoon: { backgroundColor: c.card, borderWidth: 2, borderColor: c.danger },
  bannerTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.background },
  bannerTitleSoon: { color: c.danger },
  bannerText: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.background, opacity: 0.75 },
  bannerTextSoon: { color: c.text, opacity: 1 },
  button: {
    flex: 1,
    minHeight: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: c.fieldBorder,
    backgroundColor: c.card,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 12,
  },
  buttonPrimary: { backgroundColor: c.accent, borderColor: c.accent },
  buttonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text, textAlign: 'center', flexShrink: 1 },
  buttonPrimaryText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.onAccent, textAlign: 'center', flexShrink: 1 },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.8 },
  card: { padding: 14, borderRadius: 18, backgroundColor: c.card, gap: 8 },
  cardTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  muted: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  small: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  message: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  error: { color: c.danger },
  chips: { gap: 6 },
  chip: { minHeight: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  chipOn: { backgroundColor: c.accent, borderColor: c.accent },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  chipTextOn: { color: c.onAccent },
  empty: { padding: 24, borderRadius: 18, backgroundColor: c.card, fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted, textAlign: 'center', overflow: 'hidden' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: { borderRadius: 8, overflow: 'hidden', backgroundColor: c.glow },
  thumb: { width: '100%', height: '100%' },
  badges: { position: 'absolute', left: 4, right: 4, bottom: 4, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  pending: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: c.warningSurface, color: c.warning, fontFamily: fontFamily.bodySemiBold, fontSize: 11, overflow: 'hidden' },
  reported: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: c.danger, color: '#FFFFFF', fontFamily: fontFamily.bodySemiBold, fontSize: 11, overflow: 'hidden' },
  viewer: { flex: 1, backgroundColor: '#000000', paddingHorizontal: 12, gap: 8 },
  viewerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewerPhoto: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', maxHeight: '100%' },
  viewerBottom: { alignItems: 'center', gap: 10 },
  viewerInfo: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 8 },
  viewerActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  viewerButton: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  viewerSave: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  viewerSaveText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: '#000000' },
  viewerDanger: { borderColor: c.danger },
  viewerText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: '#FFFFFF' },
  viewerMuted: { fontFamily: fontFamily.body, fontSize: 13, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
  viewerError: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: '#FCA5A5', textAlign: 'center' },
  arrow: { position: 'absolute', top: '50%', width: 48, height: 48, marginTop: -24, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  arrowLeft: { left: 4 },
  arrowRight: { right: 4 },
  arrowText: { fontSize: 28, lineHeight: 30, color: '#FFFFFF' },
}));
