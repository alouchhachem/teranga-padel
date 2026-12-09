import {
  DEFAULT_SITE_URL,
  FEEDBACK_ICONS,
  FEEDBACK_KINDS,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  screenshotError,
  screenshotPath,
  type FeedbackContext,
  type FeedbackKind,
  type FeedbackStatus,
} from '@tournois/core';
import { getDataErrorMessage, listMyFeedback, removeFeedbackScreenshot, submitFeedback, uploadFeedbackScreenshot, type FeedbackItem } from '@tournois/supabase';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { webNoOutline } from '@/components/form';
import { ErrorText, LoadState, Screen, ScreenHeader, SwitchRow } from '@/components/tournament/ui';
import { useAuth } from '@/lib/auth';
import { useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type ThemeColors = ReturnType<typeof useTheme>['colors'];

/**
 * « Suggestions et problèmes » (maquette Retours-App) : type, message, capture d'écran (problème), réponse
 * par e-mail, contexte technique joint automatiquement ; remerciement, puis « Mes demandes » (statut et
 * réponse). Personnes connectées seulement. Paramètres : `depuis` (écran d'origine), `tournoi` (id).
 */
export default function FeedbackScreen() {
  const styles = useStyles();
  const t = useTranslations('feedback');
  const { session } = useAuth();
  const params = useLocalSearchParams<{ depuis?: string; tournoi?: string }>();
  const userId = session?.user.id ?? '';
  const mine = useData(`retours:${userId}`, () => listMyFeedback(supabase, userId));
  const [sent, setSent] = useState(false);
  return (
    <Screen>
      <ScreenHeader fallback="/profil" kicker={t('kicker')} title={t('title')} />
      {sent ? (
        <View style={styles.thanks} role="status">
          <View style={styles.thanksIcon}>
            <Text style={styles.thanksEmoji}>🙏</Text>
          </View>
          <Text style={styles.thanksTitle}>{t('thanks.title')}</Text>
          <Text style={styles.thanksText}>{t('thanks.text')}</Text>
          <Text accessibilityRole="button" onPress={() => setSent(false)} style={styles.link}>
            {t('thanks.another')}
          </Text>
        </View>
      ) : (
        <FeedbackForm
          userId={userId}
          email={session?.user.email ?? ''}
          route={typeof params.depuis === 'string' ? params.depuis : '/profil'}
          tournamentId={typeof params.tournoi === 'string' ? params.tournoi : null}
          onSent={() => {
            setSent(true);
            mine.reload();
          }}
        />
      )}
      <Text style={styles.h2} accessibilityRole="header">
        {t('mine.title')}
      </Text>
      {mine.data ? <MyRequests items={mine.data} /> : <LoadState loading={mine.loading} error={mine.error} onRetry={mine.reload} />}
    </Screen>
  );
}

type Shot = { uri: string; name: string; type: string; size: number };

function FeedbackForm({ userId, email, route, tournamentId, onSent }: { userId: string; email: string; route: string; tournamentId: string | null; onSent: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('feedback');
  const locale = useLocale();
  const errorText = useErrorText();
  const [kind, setKind] = useState<FeedbackKind>('idea');
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<Shot | null>(null);
  const [shotError, setShotError] = useState<string | null>(null);
  const [replyByEmail, setReplyByEmail] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tournamentName, setTournamentName] = useState<string | null>(null);

  useEffect(() => {
    if (!tournamentId) return;
    supabase
      .from('tournaments')
      .select('name')
      .eq('id', tournamentId)
      .maybeSingle()
      .then(({ data }) => setTournamentName(data?.name ?? null), () => {});
  }, [tournamentId]);

  const pickShot = async () => {
    setShotError(null);
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    let next: Shot = { uri: asset.uri, name: asset.fileName ?? 'capture.png', type: asset.mimeType ?? 'image/jpeg', size: asset.fileSize ?? 0 };
    // Trop lourde (ou format inconnu) : réduite et convertie en JPEG sur l'appareil.
    if (screenshotError(next) || next.size > FEEDBACK_SCREENSHOT_MAX_BYTES) {
      try {
        const image = await ImageManipulator.manipulate(asset.uri).resize({ width: Math.min(asset.width || 1600, 1600) }).renderAsync();
        const saved = await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
        next = { uri: saved.uri, name: next.name.replace(/\.\w+$/, '.jpg'), type: 'image/jpeg', size: 0 };
      } catch {
        setShotError('feedback.form.screenshotType');
        return;
      }
    }
    setShot(next);
  };

  const send = async () => {
    setError(null);
    setSending(true);
    let path: string | null = null;
    try {
      if (kind === 'bug' && shot) {
        const body = await (await fetch(shot.uri)).arrayBuffer();
        if (body.byteLength > FEEDBACK_SCREENSHOT_MAX_BYTES) throw new Error('feedback.form.screenshotTooBig');
        const target = screenshotPath(userId, randomId(), shot.type);
        if (target) path = await uploadFeedbackScreenshot(supabase, target, body, shot.type);
      }
      const context: FeedbackContext = {
        route,
        platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
        appVersion: Constants.expoConfig?.version ?? '',
        locale,
        tournamentId,
        tournamentName,
        device: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || Platform.OS,
      };
      const id = await submitFeedback(supabase, { kind, message, replyByEmail, screenshotPath: path, context });
      notifyAdmin(id);
      setMessage('');
      setShot(null);
      onSent();
    } catch (e) {
      if (path) await removeFeedbackScreenshot(supabase, path);
      setError(e instanceof Error && e.message.startsWith('feedback.') ? e.message : getDataErrorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.form}>
      <View role="radiogroup" aria-label={t('form.kindLabel')} style={styles.kinds}>
        {FEEDBACK_KINDS.map((k) => (
          <Pressable key={k} role="radio" aria-checked={kind === k} onPress={() => setKind(k)} style={[styles.kind, kind === k && styles.kindOn]}>
            <Text style={styles.kindLabel}>
              {FEEDBACK_ICONS[k]} {t('kinds.label', { kind: k })}
            </Text>
            <Text style={styles.kindHint}>{t('kinds.hint', { kind: k })}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        accessibilityLabel={t('form.message')}
        multiline
        value={message}
        maxLength={FEEDBACK_MESSAGE_MAX}
        placeholder={t('form.placeholder', { kind })}
        placeholderTextColor={colors.placeholder}
        onChangeText={setMessage}
        style={[styles.message, webNoOutline]}
      />
      <Text style={styles.counter}>{t('form.counter', { count: message.length, max: FEEDBACK_MESSAGE_MAX })}</Text>
      {kind === 'bug' && (
        <>
          <Pressable accessibilityRole="button" onPress={() => (shot ? setShot(null) : pickShot())} style={styles.attach}>
            <Text style={styles.attachText} numberOfLines={1}>
              📎 {shot ? t('form.remove', { name: shot.name }) : t('form.attach')}
            </Text>
          </Pressable>
          <Text style={shotError ? styles.errorSmall : styles.small}>{shotError ? errorText(shotError) : t('form.screenshotHint')}</Text>
        </>
      )}
      <View style={styles.replyCard}>
        <SwitchRow label={t('form.replyByEmail')} hint={email} value={replyByEmail} onChange={setReplyByEmail} />
      </View>
      {!!tournamentName && <Text style={styles.small}>{t('form.tournament', { name: tournamentName })}</Text>}
      <Text style={styles.small}>{t('form.contextNote')}</Text>
      <ErrorText message={error} />
      <Button label={t('form.send').toLocaleUpperCase(locale)} onPress={send} loading={sending} disabled={message.trim().length < 5} />
    </View>
  );
}

function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

/**
 * E-mail à l'administrateur : le site l'envoie (s'il est configuré) après avoir vérifié que la demande est
 * bien celle du compte. Aucune attente ni erreur pour l'utilisateur.
 */
function notifyAdmin(id: string) {
  supabase.auth
    .getSession()
    .then(({ data }) => {
      const token = data.session?.access_token;
      if (!token) return;
      const base = (process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
      return fetch(`${base}/api/retours/notifier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id }),
      });
    })
    .catch(() => {});
}

function statusStyle(colors: ThemeColors, status: FeedbackStatus) {
  switch (status) {
    case 'new':
      return { color: colors.danger, backgroundColor: colors.warningSurface };
    case 'in_progress':
      return { color: colors.warning, backgroundColor: colors.warningSurface };
    case 'planned':
      return { color: colors.accent, backgroundColor: colors.glow };
    case 'done':
      return { color: colors.onAccent, backgroundColor: colors.accent };
    default:
      return { color: colors.textMuted, backgroundColor: colors.borderSubtle };
  }
}

function MyRequests({ items }: { items: FeedbackItem[] }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('feedback');
  const format = useFormatter();
  if (!items.length) return <Text style={styles.empty}>{t('mine.empty')}</Text>;
  return (
    <View style={styles.list}>
      {items.map((f) => (
        <View key={f.id} style={styles.item}>
          <View style={styles.itemHead}>
            <Text style={styles.small} numberOfLines={1}>
              {FEEDBACK_ICONS[f.kind]} {t('kinds.label', { kind: f.kind })} ·{' '}
              {t('mine.sentOn', { date: format.dateTime(new Date(f.createdAt), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })}
            </Text>
            <Text style={[styles.status, statusStyle(colors, f.status)]}>{t('status', { status: f.status })}</Text>
          </View>
          <Text style={styles.itemText}>{f.message}</Text>
          {!!f.screenshotPath && <Text style={styles.small}>📎 {t('mine.screenshot')}</Text>}
          {!!f.reply && (
            <View style={styles.reply}>
              <Text style={styles.replyTitle}>{t('mine.reply')}</Text>
              <Text style={styles.itemText}>{f.reply}</Text>
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  form: { gap: 10 },
  kinds: { gap: 8 },
  kind: { padding: 12, borderRadius: 16, borderWidth: 2, borderColor: 'transparent', backgroundColor: c.card, gap: 2 },
  kindOn: { borderColor: c.accent },
  kindLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  kindHint: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  message: { minHeight: 130, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: c.text, textAlignVertical: 'top' },
  counter: { alignSelf: 'flex-end', fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  attach: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: c.fieldBorder, backgroundColor: c.card },
  attachText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  replyCard: { borderRadius: 16, backgroundColor: c.card },
  small: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  errorSmall: { fontFamily: fontFamily.body, fontSize: 12, color: c.danger },
  h2: { marginTop: 12, fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  thanks: { alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 16, borderRadius: 20, backgroundColor: c.card },
  thanksIcon: { width: 80, height: 80, borderRadius: 40, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' },
  thanksEmoji: { fontSize: 36 },
  thanksTitle: { fontFamily: fontFamily.display, fontSize: 24, color: c.text },
  thanksText: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: c.textMuted, textAlign: 'center' },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.accent, paddingTop: 4 },
  empty: { padding: 14, borderRadius: 16, backgroundColor: c.card, fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted, overflow: 'hidden' },
  list: { gap: 10 },
  item: { padding: 14, borderRadius: 16, backgroundColor: c.card, gap: 6 },
  itemHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  itemText: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: c.text },
  status: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 10, overflow: 'hidden', fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  reply: { padding: 10, borderRadius: 12, backgroundColor: c.glow, gap: 2 },
  replyTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text },
}));
