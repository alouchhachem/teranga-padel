import { LIVE_REACTIONS, emptyReactions, type LiveReaction } from '@tournois/core';
import { reactToMatch } from '@tournois/supabase';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useDeviceId } from '@/lib/live';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

/**
 * Réactions émojis d'un match (page du match en direct) : compteurs visibles par tous, en direct ; réagir sans
 * compte (identifiant anonyme de l'appareil), une fois toutes les 10 s par émoji. À rendre avec `key={matchId}`.
 */
export function Reactions({ matchId, counts }: { matchId: string; counts: Record<LiveReaction, number> | undefined }) {
  const s = useStyles();
  const t = useTranslations('live');
  const device = useDeviceId();
  const [local, setLocal] = useState<Record<LiveReaction, number>>(emptyReactions);
  const [message, setMessage] = useState<string | null>(null);
  const shown = (r: LiveReaction) => Math.max(counts?.[r] ?? 0, local[r] ?? 0);

  const react = async (emoji: LiveReaction) => {
    if (!device) return;
    try {
      const result = await reactToMatch(supabase, matchId, emoji, device);
      setLocal(result.counts);
      setMessage(result.ok ? null : result.reason === 'cooldown' ? t('reactCooldown', { seconds: result.retryIn || 10 }) : t('reactLimit'));
    } catch {
      setMessage(t('reactError'));
    }
  };

  return (
    <View style={s.wrap}>
      <View style={s.row} accessibilityLabel={t('reactions')}>
        {LIVE_REACTIONS.map((emoji) => (
          <Pressable
            key={emoji}
            accessibilityRole="button"
            accessibilityLabel={t('react', { emoji, count: shown(emoji) })}
            disabled={!device}
            onPress={() => void react(emoji)}
            style={({ pressed }) => [s.button, pressed && s.pressed]}>
            <Text style={s.emoji}>{emoji}</Text>
            <Text style={s.count}>{shown(emoji)}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.hint} accessibilityLiveRegion="polite">
        {message ?? t('reactionsHint')}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  wrap: { gap: 6, alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, minWidth: 64, paddingHorizontal: 12, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  pressed: { transform: [{ scale: 0.94 }] },
  emoji: { fontSize: 18 },
  count: { fontFamily: fontFamily.display, fontSize: 14, color: c.text },
  hint: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted, textAlign: 'center' },
}));
