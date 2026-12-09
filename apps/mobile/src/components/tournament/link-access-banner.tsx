import type { MemberRole } from '@tournois/core';
import { getDataErrorMessage, leaveTeamLink, listMyLinkAccess } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useAuth } from '@/lib/auth';
import { useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

/**
 * Bannière discrète de la personne entrée par lien : « Accès arbitre par lien · sur cet appareil » + Quitter.
 * Quitter retire l'accès à ce tournoi ; une session sans compte sans autre accès est fermée sur l'appareil.
 */
export function LinkAccessBanner({ tournamentId, role, name }: { tournamentId: string; role: MemberRole; name: string | null }) {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations('staff.banner');
  const common = useTranslations('common');
  const errorText = useErrorText();
  const { anonymous, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leave = async () => {
    setBusy(true);
    try {
      await leaveTeamLink(supabase, tournamentId);
      const rest = anonymous ? await listMyLinkAccess(supabase).catch(() => []) : [];
      if (anonymous && rest.length === 0) await signOut();
      router.replace(anonymous ? '/' : '/accueil');
    } catch (e) {
      setError(errorText(getDataErrorMessage(e)));
      setBusy(false);
    }
  };
  const confirmLeave = () => {
    if (Platform.OS === 'web') {
      if (window.confirm(t('leaveConfirm'))) leave();
      return;
    }
    Alert.alert('', t('leaveConfirm'), [
      { text: common('cancel'), style: 'cancel' },
      { text: t('leave'), style: 'destructive', onPress: leave },
    ]);
  };

  return (
    <View role="note" style={styles.bar}>
      <Text style={styles.text} numberOfLines={2}>
        {t('text', { role: role === 'referee' ? 'referee' : 'co_organizer' })}
        {name ? <Text style={styles.name}> · {name}</Text> : null}
      </Text>
      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={confirmLeave} style={({ pressed }) => [styles.button, (pressed || busy) && styles.pressed]}>
        <Text style={styles.buttonText}>{t('leave')}</Text>
      </Pressable>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: c.glow, borderTopWidth: 1, borderTopColor: c.borderSubtle },
  text: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text },
  name: { fontFamily: fontFamily.body, color: c.textMuted },
  error: { fontFamily: fontFamily.body, fontSize: 12, color: c.danger },
  button: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, justifyContent: 'center' },
  buttonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  pressed: { opacity: 0.6 },
}));
