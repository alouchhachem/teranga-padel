import {
  LOGO_SIZE,
  POSTER_MAX_SIDE,
  fitWithin,
  formatDateArrow,
  formatDateRange,
  qrCode,
  sportLabel,
  squareCrop,
  tournamentInitials,
  type MediaKind,
  type MediaType,
  type SportId,
  type ThemeId,
  type TournamentMedia,
} from '@tournois/core';
import { getDataErrorMessage, removeTournamentMedia, uploadTournamentMedia } from '@tournois/supabase';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Pressable, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTranslations } from 'use-intl';

import { Card } from '@/components/tournament/ui';
import { TournamentLogo } from '@/components/tournament-logo';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { ThemeOverride, createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Logo et affiche du tournoi (maquette Logo-Affiche), dans Plus → Page publique : Changer / Retirer pour
 * chacun (enregistré aussitôt), aperçus de l'en-tête de la page publique et de l'écran « Affiche » de la TV.
 * Galerie (`expo-image-picker`, recadrage carré pour le logo), puis réduction sur l'appareil
 * (`expo-image-manipulator` : logo 512 px PNG, affiche 2000 px au plus en JPEG) avant l'envoi.
 */
export function MediaSettings({
  tournamentId,
  tournamentName,
  sport,
  city,
  venue,
  startsOn,
  endsOn,
  displayTheme,
  publicUrl,
  initial,
  canEdit,
  onChange,
}: {
  tournamentId: string;
  tournamentName: string;
  sport: SportId;
  city: string;
  venue: string;
  startsOn: string;
  endsOn: string;
  displayTheme: ThemeId;
  publicUrl: string;
  initial: TournamentMedia;
  canEdit: boolean;
  onChange?: () => void;
}) {
  const styles = useStyles();
  const t = useTranslations('tournamentMedia');
  const td = useTranslations('display');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [media, setMedia] = useState(initial);
  const [busy, setBusy] = useState<MediaKind | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const initials = tournamentInitials(tournamentName);
  const qr = useMemo(() => qrCode(publicUrl), [publicUrl]);

  /** Image choisie dans la galerie, préparée sur l'appareil (recadrée / réduite). */
  const prepare = async (kind: MediaKind): Promise<{ uri: string; type: MediaType; width: number; height: number } | null> => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: kind === 'logo',
      aspect: kind === 'logo' ? [1, 1] : undefined,
      quality: 1,
    });
    if (result.canceled || !result.assets[0]) return null;
    const asset = result.assets[0];
    const width = asset.width || 0;
    const height = asset.height || 0;
    const context = ImageManipulator.manipulate(asset.uri);
    if (kind === 'logo') {
      // Carré centré (iOS et le web ne recadrent pas toujours), puis 512 px au plus.
      const crop = width && height ? squareCrop(width, height) : null;
      if (crop && (crop.sx || crop.sy)) context.crop({ originX: crop.sx, originY: crop.sy, width: crop.side, height: crop.side });
      const side = Math.min(LOGO_SIZE, crop?.side ?? LOGO_SIZE);
      context.resize({ width: side, height: side });
      const saved = await (await context.renderAsync()).saveAsync({ format: SaveFormat.PNG });
      return { uri: saved.uri, type: 'image/png', width: saved.width, height: saved.height };
    }
    const size = width && height ? fitWithin(width, height, POSTER_MAX_SIDE) : null;
    if (size && (size.width < width || size.height < height)) context.resize(size);
    const saved = await (await context.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.86 });
    return { uri: saved.uri, type: 'image/jpeg', width: saved.width, height: saved.height };
  };

  const change = async (kind: MediaKind) => {
    setMessage(null);
    if (Platform.OS !== 'web') {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) return setMessage({ ok: false, text: t('galleryDenied') });
    }
    setBusy(kind);
    try {
      const prepared = await prepare(kind).catch(() => {
        throw new Error('tournamentMedia.errors.readFailed');
      });
      if (!prepared) return;
      const body = await (await fetch(prepared.uri)).arrayBuffer();
      setMedia(await uploadTournamentMedia(supabase, tournamentId, kind, body, prepared.type, { width: prepared.width, height: prepared.height }));
      setMessage({ ok: true, text: t(kind === 'logo' ? 'logoSaved' : 'posterSaved') });
      onChange?.();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error && e.message.startsWith('tournamentMedia.') ? errorText(e.message) : errorText(getDataErrorMessage(e)) });
    } finally {
      setBusy(null);
    }
  };

  const remove = (kind: MediaKind) => {
    const run = async () => {
      setMessage(null);
      setBusy(kind);
      try {
        setMedia(await removeTournamentMedia(supabase, tournamentId, kind));
        setMessage({ ok: true, text: t(kind === 'logo' ? 'logoRemoved' : 'posterRemoved') });
        onChange?.();
      } catch (e) {
        setMessage({ ok: false, text: errorText(getDataErrorMessage(e)) });
      } finally {
        setBusy(null);
      }
    };
    const text = kind === 'logo' ? t('removeLogoConfirm', { initials }) : t('removePosterConfirm');
    if (Platform.OS === 'web') {
      if (window.confirm(text)) run();
      return;
    }
    Alert.alert(t(kind === 'logo' ? 'removeLogo' : 'removePoster'), text, [
      { text: i18n.t('common.cancel'), style: 'cancel' },
      { text: t(kind === 'logo' ? 'removeLogo' : 'removePoster'), style: 'destructive', onPress: run },
    ]);
  };

  const actions = (kind: MediaKind, present: boolean) =>
    canEdit && (
      <View style={styles.actions}>
        <SmallButton
          label={t(present ? (kind === 'logo' ? 'changeLogo' : 'changePoster') : kind === 'logo' ? 'addLogo' : 'addPoster')}
          onPress={() => change(kind)}
          disabled={busy !== null}
          loading={busy === kind}
        />
        {present && <SmallButton label={t(kind === 'logo' ? 'removeLogo' : 'removePoster')} onPress={() => remove(kind)} disabled={busy !== null} danger />}
      </View>
    );

  const posterBox = (big: boolean) =>
    media.poster ? (
      <Image source={{ uri: media.poster.url }} resizeMode="contain" accessibilityLabel={t('posterAlt', { tournament: tournamentName })} style={styles.fill} />
    ) : (
      <View style={[styles.fill, styles.posterFallback]}>
        <Text style={[styles.posterTitle, big && styles.posterTitleBig]} numberOfLines={3}>
          {tournamentName.toLocaleUpperCase(i18n.locale)}
        </Text>
        <Text style={[styles.posterDates, big && styles.posterDatesBig]}>{formatDateArrow(i18n.locale, startsOn, endsOn).toLocaleUpperCase(i18n.locale)}</Text>
        <Text style={styles.posterVenue} numberOfLines={1}>
          {venue} · {city}
        </Text>
      </View>
    );

  const landscape = media.poster?.orientation === 'landscape';
  return (
    <Card style={styles.pad}>
      <View>
        <Text style={styles.kicker}>{t('kicker').toLocaleUpperCase(i18n.locale)}</Text>
        <Text style={styles.label} accessibilityRole="header">
          {t('title')}
        </Text>
      </View>

      <View style={styles.block}>
        <Text style={styles.strong}>{t('logo')}</Text>
        <View style={styles.row}>
          <TournamentLogo name={tournamentName} logoUrl={media.logoUrl} size={76} />
          <View style={styles.flex}>
            {actions('logo', !!media.logoUrl)}
            <Text style={styles.hint}>{t('logoHint', { initials })}</Text>
          </View>
        </View>
      </View>

      <View style={styles.block}>
        <Text style={styles.strong}>{t('poster')}</Text>
        <View style={styles.row}>
          <View style={landscape ? styles.thumbLandscape : styles.thumb}>{posterBox(false)}</View>
          <View style={styles.flex}>
            {actions('poster', !!media.poster)}
            <Text style={styles.hint}>{t('posterHint')}</Text>
          </View>
        </View>
        <Text style={styles.small}>
          {t('usedFor')}
          {'\n'}✓ {t('usedTv')}
          {'\n'}✓ {t('usedInfos')}
          {'\n'}✓ {t('usedShare')}
        </Text>
      </View>

      {message && <Text style={message.ok ? styles.success : styles.error}>{message.text}</Text>}
      <Text style={styles.hint}>{t('footnote')}</Text>

      <Text style={styles.small}>{t('previewPublic')}</Text>
      <View style={styles.previewPublic}>
        <TournamentLogo name={tournamentName} logoUrl={media.logoUrl} size={60} />
        <View style={styles.flex}>
          <Text style={styles.previewName}>{tournamentName}</Text>
          <Text style={styles.hint}>
            {sportLabel(i18n, sport)} · {city} · {formatDateRange(i18n, startsOn, endsOn)}
          </Text>
        </View>
      </View>

      <Text style={styles.small}>{t('previewTv')}</Text>
      <ThemeOverride themeId={displayTheme}>
        <TvPreview poster={posterBox(true)} logo={<TournamentLogo name={tournamentName} logoUrl={media.logoUrl} size={44} />} qrTitle={td('qr')} qr={qr} />
      </ThemeOverride>
      <Text style={styles.hint}>{t('tvHint')}</Text>
    </Card>
  );
}

function TvPreview({ poster, logo, qrTitle, qr }: { poster: React.ReactNode; logo: React.ReactNode; qrTitle: string; qr: { size: number; path: string } }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.tv, { backgroundColor: colors.backgroundDeep }]}>
      <View style={styles.tvPoster}>{poster}</View>
      <View style={styles.tvSide}>
        {logo}
        <Text style={[styles.tvTitle, { color: colors.text }]}>{qrTitle}</Text>
        <Svg width={64} height={64} viewBox={`-1 -1 ${qr.size + 2} ${qr.size + 2}`}>
          <Rect x={-1} y={-1} width={qr.size + 2} height={qr.size + 2} fill="#FFFFFF" />
          <Path d={qr.path} fill="#0B2423" />
        </Svg>
      </View>
    </View>
  );
}

function SmallButton({ label, onPress, disabled, loading, danger }: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean; danger?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, (pressed || disabled) && styles.pressed]}>
      {loading ? <ActivityIndicator size="small" color={colors.accent} /> : null}
      <Text style={[styles.buttonText, danger && styles.danger]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1, minWidth: 0, gap: 6 },
  pad: { padding: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  block: { gap: 8, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: c.borderSubtle },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, color: c.textMuted },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  small: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, lineHeight: 19, color: c.text },
  hint: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  success: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent },
  error: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.danger },
  danger: { color: c.danger },
  pressed: { opacity: 0.6 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card },
  buttonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text },
  fill: { width: '100%', height: '100%', borderRadius: 10 },
  thumb: { width: 92, height: 130 },
  thumbLandscape: { width: 130, height: 73 },
  posterFallback: { alignItems: 'center', justifyContent: 'center', gap: 4, padding: 6, backgroundColor: c.accent },
  posterTitle: { fontFamily: fontFamily.display, fontSize: 11, lineHeight: 12, color: c.onAccent, textAlign: 'center' },
  posterTitleBig: { fontSize: 16, lineHeight: 17 },
  posterDates: { fontFamily: fontFamily.display, fontSize: 9, color: c.onAccent, textAlign: 'center' },
  posterDatesBig: { fontSize: 12 },
  posterVenue: { fontFamily: fontFamily.bodySemiBold, fontSize: 7, color: c.onAccent, opacity: 0.8 },
  previewPublic: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: c.background },
  previewName: { fontFamily: fontFamily.display, fontSize: 18, lineHeight: 20, color: c.text },
  tv: { flexDirection: 'row', gap: 10, padding: 10, borderRadius: 16, aspectRatio: 16 / 9 },
  tvPoster: { flex: 1, borderRadius: 10, overflow: 'hidden' },
  tvSide: { width: '38%', justifyContent: 'center', gap: 6 },
  tvTitle: { fontFamily: fontFamily.display, fontSize: 12, lineHeight: 14 },
}));
