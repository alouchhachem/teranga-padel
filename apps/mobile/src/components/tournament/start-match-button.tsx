import { setMatchLive } from '@tournois/supabase';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

type Status = 'scheduled' | 'in_progress' | 'finished' | 'cancelled';

/**
 * Démarrage manuel d'un match : il passe « en cours » pour tout le monde (planning, liste des matchs,
 * pages publiques). Sans rapport avec le LIVE scoring. Un match en cours peut être remis « à venir ».
 */
export function StartMatchButton({ matchId, status, compact = false, onChanged }: { matchId: string; status: Status; compact?: boolean; onChanged: () => void }) {
  const styles = useStyles();
  const t = useTranslations('scores.start');
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  if (status === 'finished' || status === 'cancelled') return null;
  const live = status === 'in_progress';
  const toggle = async () => {
    setBusy(true);
    try {
      await setMatchLive(supabase, matchId, !live);
      setMessage({ ok: true, text: live ? t('unstarted') : t('started') });
      onChanged();
    } catch (e) {
      setMessage({ ok: false, text: errorText((e as Error).message) });
    }
    setBusy(false);
  };
  return (
    <View style={styles.wrap}>
      {live ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={toggle} style={({ pressed }) => [styles.outline, (pressed || busy) && styles.dim]}>
          <Text style={styles.outlineText}>{t('unstart')}</Text>
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" disabled={busy} onPress={toggle} style={({ pressed }) => [styles.start, (pressed || busy) && styles.dim]}>
          <View style={styles.icon}>
            <Text style={styles.iconText}>▶</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.startTitle}>{t('start')}</Text>
            {!compact && <Text style={styles.startHint}>{t('startHint')}</Text>}
          </View>
        </Pressable>
      )}
      {!!message && <Text style={message.ok ? styles.ok : styles.err}>{message.text}</Text>}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  wrap: { gap: 6 },
  flex: { flex: 1 },
  dim: { opacity: 0.7 },
  start: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: '#D92D20' },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 255, 0.2)' },
  iconText: { fontSize: 16, color: '#FFFFFF' },
  startTitle: { fontFamily: fontFamily.display, fontSize: 15, letterSpacing: 1, color: '#FFFFFF', textTransform: 'uppercase' },
  startHint: { fontFamily: fontFamily.body, fontSize: 13, color: 'rgba(255, 255, 255, 0.9)' },
  outline: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card },
  outlineText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  ok: { fontFamily: fontFamily.body, fontSize: 13, color: c.accent },
  err: { fontFamily: fontFamily.body, fontSize: 13, color: c.danger },
}));
