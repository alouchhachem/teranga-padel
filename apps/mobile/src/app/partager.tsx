import {
  SHARE_FORMATS,
  THEME_IDS,
  nowLocal,
  photoTargetSize,
  shareColors,
  shareContent,
  shareKinds,
  shareScene,
  shareStage,
  themePreferenceText,
  themes,
  viewerTeam,
  type ShareFormat,
  type ShareKind,
  type ShareTarget,
  type ThemeId,
} from '@tournois/core';
import { getShareSource } from '@tournois/supabase';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, PixelRatio, Platform, Pressable, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { useTranslations } from 'use-intl';

import { ShareVisual } from '@/components/share/share-visual';
import { Chip, ErrorText, LoadState, Muted, Screen, ScreenHeader, SuccessText } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { useRouteParam } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * « Partager un visuel » (maquette Partage-Mobile) : `?tournoi=…&match=…` (résultat d'un match terminé)
 * ou `?tournoi=…&tableau=…` (palmarès). Organisation du tournoi et joueurs de l'équipe.
 *
 * L'image est produite sur le téléphone : la vue du visuel est rendue hors écran à 1080 px physiques puis
 * capturée (react-native-view-shot, inclus dans Expo Go), partagée (expo-sharing) ou enregistrée dans
 * les photos (expo-media-library). La photo choisie ne quitte jamais le téléphone.
 */
export default function ShareScreen() {
  const t = useTranslations('share');
  const tournamentId = useRouteParam('tournoi');
  const matchId = useRouteParam('match');
  const drawId = useRouteParam('tableau');
  const { data, loading, error, reload } = useData(`partager:${tournamentId}`, async () => {
    const source = await getShareSource(supabase, tournamentId);
    if (!source) throw { code: 'P0002' };
    return source;
  });
  const target = useMemo<ShareTarget>(() => ({ matchId: matchId || null, drawId: drawId || null }), [matchId, drawId]);

  if (!data) {
    return (
      <Screen>
        <ScreenHeader icon="close" fallback="/accueil" title={t('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  return <Studio source={data} target={target} />;
}

type Source = NonNullable<Awaited<ReturnType<typeof getShareSource>>>;

function Studio({ source, target }: { source: Source; target: ShareTarget }) {
  const t = useTranslations('share');
  const i18n = useCoreI18n();
  const styles = useStyles();
  const { colors } = useTheme();
  const { board } = source;
  const viewer = { role: board.myRole, userId: board.userId };
  const kinds = useMemo(() => shareKinds(board, target, viewer), [board, target, viewer.role, viewer.userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [kind, setKind] = useState<ShareKind>(kinds.includes('result') ? 'result' : (kinds[kinds.length - 1] ?? 'palmares'));
  const [format, setFormat] = useState<ShareFormat>('story');
  const [theme, setTheme] = useState<ThemeId>(source.theme);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState<'share' | 'save' | 'photo' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const captureView = useRef<ComponentRef<typeof View>>(null);

  const today = useMemo(() => nowLocal().day, []);
  const content = useMemo(
    () => shareContent(i18n, board, source.tournament, target, kind, { today, focusTeamId: viewerTeam(board, target, viewer.userId) }),
    [i18n, board, source.tournament, target, kind, today, viewer.userId],
  );
  const placeholder = t('photoHint');
  const scene = useMemo(
    () => (content ? shareScene(kind, content, format, shareColors(theme), { hasPhoto: !!photo, placeholder }) : null),
    [content, kind, format, theme, photo, placeholder],
  );

  const match = target.matchId ? board.matches.find((m) => m.id === target.matchId) : null;
  const draw = board.draws.find((d) => d.id === (match?.drawId ?? target.drawId));
  const kicker = [draw?.name, match ? shareStage(i18n, board, match) : null].filter(Boolean).join(' · ');

  if (!kinds.length || !content || !scene) {
    return (
      <Screen>
        <ScreenHeader icon="close" fallback="/accueil" kicker={kicker} title={t('title')} />
        <Muted>{t('unavailable')}</Muted>
      </Screen>
    );
  }

  const previewScale = format === 'story' ? 320 / scene.height : 260 / scene.width;
  const web = Platform.OS === 'web';

  const pickPhoto = async (from: 'camera' | 'library') => {
    setMessage(null);
    try {
      if (from === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) return setMessage({ ok: false, text: t('cameraDenied') });
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: format === 'story' ? [9, 16] : [1, 1], quality: 1 };
      let result: ImagePicker.ImagePickerResult;
      try {
        result = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      } catch {
        return setMessage({ ok: false, text: t(from === 'camera' ? 'cameraDenied' : 'libraryDenied') });
      }
      if (result.canceled || !result.assets[0]) return;
      setBusy('photo');
      const asset = result.assets[0];
      const size = photoTargetSize(asset.width || 1080, asset.height || 1920);
      let uri = asset.uri;
      if (!web && (size.width < asset.width || size.height < asset.height)) {
        // Taille utile seulement (story 1080×1920) : pas de photo de 12 Mpx en mémoire.
        const image = await ImageManipulator.manipulate(asset.uri).resize(size).renderAsync();
        uri = (await image.saveAsync({ compress: 0.85, format: SaveFormat.JPEG })).uri;
      }
      setPhoto(uri);
    } catch {
      setMessage({ ok: false, text: t('photoFailed') });
    } finally {
      setBusy(null);
    }
  };

  const capture = async (): Promise<string> => {
    // Laisse le temps à la vue hors écran (et à la photo) de s'afficher.
    await new Promise((resolve) => setTimeout(resolve, 250));
    return captureRef(captureView, { format: 'png', quality: 1, result: 'tmpfile', width: scene.width, height: scene.height });
  };

  const run = async (action: 'share' | 'save') => {
    setMessage(null);
    if (kind === 'photo' && !photo) return setMessage({ ok: false, text: t('photoRequired') });
    if (web) return setMessage({ ok: false, text: t('webPreviewOnly') });
    setBusy(action);
    try {
      if (action === 'save') {
        const permission = await requestPermissionsAsync(true, ['photo']);
        if (!permission.granted) return setMessage({ ok: false, text: t('saveDenied') });
        await Asset.create(await capture());
        setMessage({ ok: true, text: t('saved') });
      } else {
        if (!(await Sharing.isAvailableAsync())) return setMessage({ ok: false, text: t('shareUnavailable') });
        await Sharing.shareAsync(await capture(), {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: t('shareText', { tournament: content.tournamentName, draw: content.drawName }),
        });
      }
    } catch {
      setMessage({ ok: false, text: t('failed') });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.root}>
      <Screen
        footer={
          <>
            {message && (message.ok ? <SuccessText message={message.text} /> : <ErrorText message={message.text} />)}
            <Pressable
              accessibilityRole="button"
              disabled={!!busy}
              onPress={() => run('share')}
              style={({ pressed }) => [styles.share, (pressed || !!busy) && styles.pressed]}>
              {busy === 'share' ? <ActivityIndicator color={colors.onAccent} /> : <Text style={styles.shareText}>{t('share').toLocaleUpperCase(i18n.locale)}</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => run('save')} style={({ pressed }) => [styles.save, pressed && styles.pressed]}>
              {busy === 'save' ? <ActivityIndicator color={colors.text} /> : <Text style={styles.saveText}>{t('save')}</Text>}
            </Pressable>
          </>
        }>
        <ScreenHeader icon="close" fallback="/accueil" kicker={kicker} title={t('title')} />
        <View style={styles.preview} accessibilityRole="image" accessibilityLabel={t('preview')}>
          <View style={styles.previewShadow}>
            <ShareVisual scene={scene} scale={previewScale} photoUri={photo} />
          </View>
          {busy === 'photo' && <ActivityIndicator style={styles.previewBusy} color={colors.accent} />}
        </View>

        <Text style={styles.label}>{t('kindLabel')}</Text>
        <View style={styles.row}>
          {kinds.map((k) => (
            <Chip key={k} label={t(`kinds.${k}`)} selected={kind === k} onPress={() => setKind(k)} />
          ))}
        </View>
        {kind === 'photo' && (
          <>
            <View style={styles.row}>
              {!web && <PhotoButton label={t('takePhoto')} onPress={() => pickPhoto('camera')} />}
              <PhotoButton label={photo ? t('changePhoto') : t('gallery')} onPress={() => pickPhoto('library')} />
            </View>
            <Muted small>{t('photoPrivate')}</Muted>
          </>
        )}

        <Text style={styles.label}>{t('formatLabel')}</Text>
        <View style={styles.row}>
          {SHARE_FORMATS.map((f) => (
            <Chip key={f} label={t(`formats.${f}`)} selected={format === f} onPress={() => setFormat(f)} />
          ))}
        </View>

        <Text style={styles.label}>{t('colorsLabel')}</Text>
        <View style={styles.row}>
          {THEME_IDS.map((id) => {
            const c = themes[id].colors;
            const on = theme === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={themePreferenceText(i18n, id).name}
                accessibilityState={{ selected: on }}
                aria-pressed={on}
                onPress={() => setTheme(id)}
                style={[styles.swatch, { backgroundColor: c.background, borderColor: on ? colors.accent : colors.fieldBorder }]}>
                <View style={[styles.swatchDot, { backgroundColor: c.accent }]} />
              </Pressable>
            );
          })}
        </View>
      </Screen>

      {/* Visuel en taille réelle (1080 px physiques), hors écran, pour la capture. */}
      {!web && (
        <View pointerEvents="none" style={styles.offscreen} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ShareVisual ref={captureView} scene={scene} scale={1 / PixelRatio.get()} photoUri={photo} />
        </View>
      )}
    </View>
  );
}

function PhotoButton({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.photoButton, pressed && styles.pressed]}>
      <Text style={styles.photoButtonText}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  preview: { height: 340, borderRadius: 22, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' },
  previewShadow: { borderRadius: 10, overflow: 'hidden', shadowColor: '#0B2423', shadowOpacity: 0.25, shadowRadius: 15, shadowOffset: { width: 0, height: 12 }, elevation: 6 },
  previewBusy: { position: 'absolute' },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text, marginBottom: -6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photoButton: { flexGrow: 1, flexBasis: 0, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  photoButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  swatch: { width: 52, height: 44, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  swatchDot: { width: 16, height: 16, borderRadius: 8 },
  share: { height: 54, borderRadius: 27, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  shareText: { fontFamily: fontFamily.display, fontSize: 15, letterSpacing: 1, color: c.onAccent },
  save: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  pressed: { opacity: 0.7 },
  offscreen: { position: 'absolute', left: -10000, top: 0 },
}));
