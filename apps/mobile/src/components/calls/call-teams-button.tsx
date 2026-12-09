import {
  callButtonKey,
  callHeadline,
  callPreviewText,
  deliveryLabel,
  withAlpha,
  type CallDelivery,
  type DeliveryTone,
  type MatchCall,
  type MatchCalls,
} from '@tournois/core';
import { callMatch, getDataErrorMessage, getMatchCalls } from '@tournois/supabase';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

type Status = 'scheduled' | 'in_progress' | 'finished' | 'cancelled';

const inFlight = (call: MatchCall | undefined) =>
  !!call && call.deliveries.some((d) => d.status === 'pending' || d.status === 'sending') && Date.now() - new Date(call.createdAt).getTime() < 5 * 60_000;

/**
 * « 📣 Appeler les équipes » (maquette Appel-Organisateur) : organisateur, co-organisateurs, arbitres. Avant le
 * premier appel, ce que recevra chaque équipe ; ensuite « Rappeler les équipes » et le détail par équipe
 * (notification reçue, e-mail envoyé, rien), relu toutes les 3 s tant que des envois sont en cours.
 */
export function CallTeamsButton({ matchId, court, status }: { matchId: string; court: string | null; status: Status }) {
  const styles = useStyles();
  const t = useTranslations('calls.button');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<MatchCalls | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [older, setOlder] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await getMatchCalls(supabase, matchId);
      setData(next);
      setWait(next.retryIn);
    } catch (e) {
      setError(getDataErrorMessage(e));
    }
  }, [matchId]);

  useEffect(() => {
    // Chargement à l'ouverture (l'état change après la réponse).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const latest = data?.calls[0];
  useEffect(() => {
    if (!inFlight(latest)) return;
    const id = setTimeout(() => void load(), 3000);
    return () => clearTimeout(id);
  }, [latest, load]);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  if (status === 'finished' || status === 'cancelled') return null;

  const call = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await callMatch(supabase, matchId);
      if (result.status === 'too_soon') setWait(result.retryIn);
      else if (result.status === 'limit') setError(t('limit'));
      await load();
    } catch (e) {
      setError(getDataErrorMessage(e));
    }
    setBusy(false);
  };

  const calls = data?.calls ?? [];
  const disabled = busy || !data || wait > 0;
  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" disabled={disabled} onPress={call} style={({ pressed }) => [styles.button, (pressed || disabled) && styles.dim]}>
        <View style={styles.icon}>
          <Text style={styles.iconText}>📣</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>{(busy ? t('sending') : t(callButtonKey(calls))).toLocaleUpperCase(i18n.locale)}</Text>
          <Text style={styles.hint}>{wait > 0 ? t('wait', { seconds: wait }) : court ? t('hint', { court }) : t('hintNoCourt')}</Text>
        </View>
      </Pressable>
      {!data && !error && <Text style={styles.muted}>{t('loading')}</Text>}
      {!!data && calls.length === 0 && data.preview.length > 0 && <Text style={styles.muted}>{callPreviewText(i18n, data.preview)}</Text>}
      {!!latest && <CallDetail call={latest} />}
      {calls.length > 1 && (
        <Pressable accessibilityRole="button" onPress={() => setOlder((o) => !o)}>
          <Text style={styles.link}>
            {older ? '▾' : '▸'} {t('older')}
          </Text>
        </Pressable>
      )}
      {older && calls.slice(1).map((c) => <CallDetail key={c.id} call={c} />)}
      {!!data?.reminderMinutes && <Text style={styles.small}>⏰ {t('reminderOn', { minutes: data.reminderMinutes })}</Text>}
      {!!error && <Text style={styles.err}>{errorText(error)}</Text>}
    </View>
  );
}

function CallDetail({ call }: { call: MatchCall }) {
  const styles = useStyles();
  const i18n = useCoreI18n();
  return (
    <View style={styles.detail}>
      <Text style={styles.headline}>✓ {callHeadline(i18n, call)}</Text>
      {call.deliveries.map((d, i) => (
        <DeliveryRow key={`${d.label}-${i}`} delivery={d} />
      ))}
    </View>
  );
}

export function DeliveryRow({ delivery }: { delivery: CallDelivery }) {
  const styles = useStyles();
  const i18n = useCoreI18n();
  const view = deliveryLabel(i18n, delivery);
  const tone: Record<DeliveryTone, [object, object]> = {
    ok: [styles.pillOk, styles.pillOkText],
    sent: [styles.pillSent, styles.pillSentText],
    pending: [styles.pillMuted, styles.pillMutedText],
    warning: [styles.pillWarn, styles.pillWarnText],
    muted: [styles.pillMuted, styles.pillMutedText],
  };
  const [pill, pillText] = tone[view.tone];
  return (
    <View style={styles.rowWrap}>
      <View style={styles.row}>
        <Text style={[styles.flex, styles.line]} numberOfLines={2}>
          <Text style={styles.strong}>{delivery.label}</Text> · {view.how}
        </Text>
        <View style={[styles.pill, pill]}>
          <Text style={[styles.pillText, pillText]}>{view.state}</Text>
        </View>
      </View>
      {!!view.note && <Text style={styles.small}>{view.note}</Text>}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  wrap: { gap: 8 },
  flex: { flex: 1 },
  dim: { opacity: 0.6 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: c.accent },
  icon: { width: 42, height: 42, borderRadius: 21, backgroundColor: withAlpha(c.onAccent, 0.15), alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 20 },
  title: { fontFamily: fontFamily.display, fontSize: 15, letterSpacing: 1, color: c.onAccent },
  hint: { fontFamily: fontFamily.body, fontSize: 13, color: withAlpha(c.onAccent, 0.85) },
  muted: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  small: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.textMuted },
  err: { fontFamily: fontFamily.body, fontSize: 13, color: c.danger },
  detail: { gap: 8, padding: 14, borderRadius: 16, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderSubtle },
  headline: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  rowWrap: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  strong: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  pill: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 9 },
  pillText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  pillOk: { backgroundColor: c.glow },
  pillOkText: { color: c.accent },
  pillSent: { backgroundColor: c.warningSurface },
  pillSentText: { color: c.warning },
  pillWarn: { backgroundColor: withAlpha(c.danger, 0.12) },
  pillWarnText: { color: c.danger },
  pillMuted: { backgroundColor: withAlpha(c.text, 0.07) },
  pillMutedText: { color: c.textMuted },
}));
