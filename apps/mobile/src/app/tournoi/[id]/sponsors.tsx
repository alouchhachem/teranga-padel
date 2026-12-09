import {
  SPONSORS_MAX,
  SPONSOR_LOGO_MAX_SIDE,
  SPONSOR_NAME_MAX,
  courtLabel,
  displayableUrl,
  fitWithin,
  sponsorFormSchema,
  translateMessage,
  type Sponsor,
  type SponsorDisplay,
  type SponsorPlace,
} from '@tournois/core';
import {
  deleteSponsor,
  getDataErrorMessage,
  getSponsorSettings,
  reorderSponsors,
  saveSponsor,
  saveSponsorDisplay,
  setCourtSponsor,
  setMainSponsor,
  type SponsorLogoFile,
  type SponsorSettings,
} from '@tournois/supabase';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { TextField } from '@/components/form';
import { SponsorMark } from '@/components/sponsors/sponsor-mark';
import { Card, ErrorText, LoadState, Muted, PillButton, Screen, ScreenHeader, Select, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { asTranslate, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

const PLACES: SponsorPlace[] = ['band', 'screen', 'header', 'page', 'visuals', 'emails'];
type Draft = { id: string | null; name: string; url: string; logo: (SponsorLogoFile & { uri: string }) | 'remove' | null; current: string | null };

/**
 * Plus → Sponsors (maquette Sponsors-Reglages) : liste ordonnée par flèches, ★ sponsor principal, ajout et
 * modification (logo choisi dans la galerie, réduit à 800 px en PNG sur le téléphone ; nom ; lien https), retrait
 * confirmé, « Où les afficher » et terrains sponsorisés. Chaque action est enregistrée aussitôt. Organisateur et
 * co-organisateurs ; lecture seule sinon.
 */
export default function SponsorsScreen() {
  const id = useRouteParam('id');
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('sponsors');
  const tAll = useTranslations();
  const errorText = useErrorText();
  const { data: tournament } = useTournament(id);
  const canEdit = canEditTournament(tournament?.myRole);
  const [data, setData] = useState<SponsorSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftErrors, setDraftErrors] = useState<{ name?: string; url?: string }>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getSponsorSettings(supabase, id));
      setLoadError(null);
    } catch (e) {
      setLoadError(getDataErrorMessage(e));
    }
  }, [id]);
  useEffect(() => {
    let cancelled = false;
    getSponsorSettings(supabase, id)
      .then((next) => !cancelled && setData(next))
      .catch((e) => !cancelled && setLoadError(getDataErrorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const run = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (success) setMessage({ ok: true, text: success });
      return true;
    } catch (e) {
      setMessage({ ok: false, text: errorText(e instanceof Error && e.message.includes('.') && !e.message.includes(' ') ? e.message : getDataErrorMessage(e)) });
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  };

  const header = <ScreenHeader onBack={() => router.navigate({ pathname: '/tournoi/[id]/plus', params: { id } })} kicker={tournament?.name} title={t('title')} />;
  if (!data) {
    return (
      <Screen>
        {header}
        <LoadState loading={!loadError} error={loadError} onRetry={load} />
      </Screen>
    );
  }
  const { sponsors } = data;
  const full = sponsors.length >= SPONSORS_MAX;

  const move = (from: number, to: number) => {
    const next = [...sponsors];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setData({ ...data, sponsors: next });
    void run(() => reorderSponsors(supabase, id, next.map((s) => s.id)));
  };

  const confirmRemove = (s: Sponsor) => {
    const go = () => void run(() => deleteSponsor(supabase, id, s.id), t('removed'));
    const text = t('removeConfirm', { name: s.name });
    if (Platform.OS === 'web') {
      if (window.confirm(text)) go();
      return;
    }
    Alert.alert(t('removeTitle'), text, [
      { text: t('cancel'), style: 'cancel' },
      { text: t('remove'), style: 'destructive', onPress: go },
    ]);
  };

  const pickLogo = async () => {
    if (!draft) return;
    setMessage(null);
    if (Platform.OS !== 'web') {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) return setMessage({ ok: false, text: tAll('tournamentMedia.galleryDenied') });
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 1 });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const context = ImageManipulator.manipulate(asset.uri);
      // Proportions gardées (pas de recadrage), plus grand côté réduit à 800 px, PNG (transparence gardée).
      const size = asset.width && asset.height ? fitWithin(asset.width, asset.height, SPONSOR_LOGO_MAX_SIDE) : null;
      if (size && (size.width < asset.width || size.height < asset.height)) context.resize(size);
      const saved = await (await context.renderAsync()).saveAsync({ format: SaveFormat.PNG });
      const body = await (await fetch(saved.uri)).arrayBuffer();
      setDraft({ ...draft, logo: { body, type: 'image/png', width: saved.width, height: saved.height, uri: saved.uri } });
    } catch {
      setMessage({ ok: false, text: tAll('tournamentMedia.errors.readFailed') });
    }
  };

  const submit = async () => {
    if (!draft) return;
    const parsed = sponsorFormSchema.safeParse({ name: draft.name, url: draft.url });
    if (!parsed.success) {
      const errors: { name?: string; url?: string } = {};
      for (const issue of parsed.error.issues) errors[issue.path[0] as 'name' | 'url'] ??= translateMessage(asTranslate(tAll), issue.message);
      setDraftErrors(errors);
      return;
    }
    setDraftErrors({});
    const logo = draft.logo === 'remove' ? 'remove' : draft.logo ? { body: draft.logo.body, type: draft.logo.type, width: draft.logo.width, height: draft.logo.height } : undefined;
    if (await run(() => saveSponsor(supabase, id, draft.id, parsed.data, logo), t('saved'))) setDraft(null);
  };

  const placeOn = (place: SponsorPlace) => (place === 'screen' ? data.partnersScreen : data.display[place]);
  const togglePlace = (place: SponsorPlace) => {
    const display: SponsorDisplay = { ...data.display };
    let screen = data.partnersScreen;
    if (place === 'screen') screen = !screen;
    else display[place] = !display[place];
    setData({ ...data, display, partnersScreen: screen });
    void run(() => saveSponsorDisplay(supabase, id, display, screen));
  };

  const nameOf = (sponsorId: string | null) => sponsors.find((s) => s.id === sponsorId)?.name ?? null;
  const uses = (sponsorId: string | null) => data.courts.filter((c) => sponsorId && c.sponsorId === sponsorId).length;
  const previewLogo = draft?.logo && draft.logo !== 'remove' ? draft.logo.uri : draft?.logo === 'remove' ? null : (draft?.current ?? null);

  const draftForm = draft && (
    <Card style={styles.form}>
      <Text style={styles.formTitle} accessibilityRole="header">
        {draft.id ? t('editTitle') : t('addTitle')}
      </Text>
      <View style={styles.row}>
        <SponsorMark sponsor={{ name: draft.name || t('namePlaceholder'), logoUrl: previewLogo }} style={styles.preview} textSize={13} />
        <View style={styles.flex}>
          <View style={styles.actions}>
            <PillButton label={previewLogo ? t('changeLogo') : t('chooseLogo')} variant="outline" onPress={pickLogo} disabled={busy} />
            {!!previewLogo && <PillButton label={t('removeLogo')} variant="outline" onPress={() => setDraft({ ...draft, logo: draft.current ? 'remove' : null })} disabled={busy} />}
          </View>
          <Muted small>{previewLogo ? t('logoHintApp', { size: SPONSOR_LOGO_MAX_SIDE }) : t('noLogo')}</Muted>
        </View>
      </View>
      <TextField label={t('name')} value={draft.name} maxLength={SPONSOR_NAME_MAX} onChangeText={(name) => setDraft({ ...draft, name })} placeholder={t('namePlaceholder')} error={draftErrors.name} />
      <TextField
        label={t('url')}
        value={draft.url}
        onChangeText={(url) => setDraft({ ...draft, url })}
        placeholder={t('urlPlaceholder')}
        autoCapitalize="none"
        keyboardType="url"
        error={draftErrors.url}
      />
      {!draftErrors.url && <Muted small>{t('urlHint')}</Muted>}
      <View style={styles.actions}>
        <PillButton label={t('cancel')} variant="outline" onPress={() => setDraft(null)} disabled={busy} grow />
        <PillButton label={busy ? t('saving') : t('save')} onPress={submit} disabled={busy} grow />
      </View>
    </Card>
  );

  return (
    <Screen>
      {header}
      <Muted>{t('intro')}</Muted>
      {!canEdit && <ErrorText message={t('readOnly')} />}
      {message && (message.ok ? <SuccessText message={message.text} /> : <ErrorText message={message.text} />)}

      <View style={styles.titleRow}>
        <Text style={styles.h2}>{t('title')}</Text>
        <Text style={styles.count}>{t('count', { count: sponsors.length, max: SPONSORS_MAX })}</Text>
      </View>
      {sponsors.length === 0 && (
        <Card>
          <Muted>{t('empty')}</Muted>
        </Card>
      )}
      {sponsors.map((s, i) => {
        const courts = data.courts.filter((c) => c.sponsorId === s.id).map((c) => c.name);
        return (
          <View key={s.id} style={[styles.item, s.isMain && styles.itemMain]}>
            <View style={styles.row}>
              <SponsorMark sponsor={s} decorative style={styles.thumb} textSize={9} />
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>
                  {s.name}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {[s.url ? displayableUrl(s.url) : t('noLink'), ...courts].join(' · ')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: s.isMain, disabled: !canEdit || busy }}
                accessibilityLabel={s.isMain ? t('unsetMain', { name: s.name }) : t('setMain', { name: s.name })}
                disabled={!canEdit || busy}
                onPress={() => run(() => setMainSponsor(supabase, id, s.isMain ? null : s.id))}
                hitSlop={6}
                style={styles.iconButton}>
                <Text style={[styles.star, s.isMain && styles.starOn]}>★</Text>
              </Pressable>
            </View>
            {s.isMain && <Text style={styles.badge}>{t('mainBadge')}</Text>}
            {canEdit && (
              <View style={styles.itemActions}>
                <Pressable accessibilityRole="button" accessibilityLabel={t('moveUp', { name: s.name })} disabled={busy || i === 0} onPress={() => move(i, i - 1)} style={styles.iconButton}>
                  <Text style={[styles.arrow, (busy || i === 0) && styles.dim]}>↑</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('moveDown', { name: s.name })}
                  disabled={busy || i === sponsors.length - 1}
                  onPress={() => move(i, i + 1)}
                  style={styles.iconButton}>
                  <Text style={[styles.arrow, (busy || i === sponsors.length - 1) && styles.dim]}>↓</Text>
                </Pressable>
                <View style={styles.flex} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('editNamed', { name: s.name })}
                  disabled={busy}
                  onPress={() => {
                    setDraftErrors({});
                    setDraft({ id: s.id, name: s.name, url: s.url ?? '', logo: null, current: s.logoUrl });
                  }}
                  style={styles.smallButton}>
                  <Text style={styles.smallButtonText}>{t('edit')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t('removeNamed', { name: s.name })} disabled={busy} onPress={() => confirmRemove(s)} style={styles.smallButton}>
                  <Text style={[styles.smallButtonText, { color: colors.danger }]}>{t('remove')}</Text>
                </Pressable>
              </View>
            )}
            {draft?.id === s.id && draftForm}
          </View>
        );
      })}
      {busy && <ActivityIndicator color={colors.accent} />}
      {draft && !draft.id && draftForm}
      {canEdit && !draft && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || full }}
          disabled={busy || full}
          onPress={() => {
            setDraftErrors({});
            setDraft({ id: null, name: '', url: '', logo: null, current: null });
          }}
          style={[styles.add, (busy || full) && styles.dim]}>
          <Text style={styles.addText}>{t('add')}</Text>
        </Pressable>
      )}
      {full && canEdit && <Muted small>{t('limit', { max: SPONSORS_MAX })}</Muted>}
      {canEdit && <Muted small>{t('listHintApp')}</Muted>}

      <Card>
        <Text style={styles.cardTitle}>{t('places.title')}</Text>
        {PLACES.map((place) => (
          <SwitchRow key={place} label={t(`places.${place}.name`)} hint={t(`places.${place}.hint`)} value={placeOn(place)} onChange={() => togglePlace(place)} disabled={!canEdit || busy} />
        ))}
      </Card>

      <Card>
        <Text style={styles.cardTitle}>{t('courts.title')}</Text>
        <Muted small>{t('courts.hint')}</Muted>
        {sponsors.length === 0 && <Muted small>{t('courts.noSponsors')}</Muted>}
        {data.courts.map((c) => (
          <View key={c.id} style={styles.court}>
            <View style={styles.titleRow}>
              <Text style={styles.courtName}>{c.name}</Text>
              <Text style={[styles.sub, !!c.sponsorId && styles.courtLabel]} numberOfLines={1}>
                {c.sponsorId ? courtLabel(c.name, nameOf(c.sponsorId), uses(c.sponsorId) > 1) : t('courts.none')}
              </Text>
            </View>
            {canEdit && sponsors.length > 0 && (
              <Select
                label={t('courts.label', { court: c.name })}
                value={c.sponsorId ?? ''}
                options={[{ value: '', label: t('courts.none') }, ...sponsors.map((s) => ({ value: s.id, label: s.name }))]}
                onChange={(value) => {
                  const sponsorId = value || null;
                  setData({ ...data, courts: data.courts.map((x) => (x.id === c.id ? { ...x, sponsorId } : x)) });
                  void run(() => setCourtSponsor(supabase, c.id, sponsorId));
                }}
              />
            )}
          </View>
        ))}
      </Card>
      <View style={styles.plan}>
        <Text style={styles.planText}>{t('plan')}</Text>
      </View>
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  h2: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  count: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  item: { gap: 10, padding: 12, borderRadius: 18, backgroundColor: c.card, borderWidth: 2, borderColor: c.card },
  itemMain: { borderColor: '#E8590C' },
  thumb: { width: 64, height: 46, borderWidth: 1, borderColor: c.borderSubtle, padding: 4 },
  name: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  sub: { flexShrink: 1, fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  star: { fontSize: 24, color: c.text, opacity: 0.25 },
  starOn: { color: '#E8590C', opacity: 1 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden', backgroundColor: '#E8590C1A', color: '#B3440A', fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  arrow: { fontSize: 20, color: c.text },
  dim: { opacity: 0.35 },
  smallButton: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  add: { height: 48, borderRadius: 24, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.textMuted, alignItems: 'center', justifyContent: 'center' },
  addText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.accent },
  form: { gap: 12, borderWidth: 2, borderColor: c.accent },
  formTitle: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  preview: { width: 120, height: 64, borderWidth: 1, borderColor: c.borderSubtle },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cardTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text, paddingBottom: 4 },
  court: { gap: 6, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: c.borderSubtle, backgroundColor: c.background, marginTop: 8 },
  courtName: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  courtLabel: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  plan: { padding: 12, borderRadius: 16, backgroundColor: c.glow },
  planText: { fontFamily: fontFamily.body, fontSize: 13, color: c.text },
}));
