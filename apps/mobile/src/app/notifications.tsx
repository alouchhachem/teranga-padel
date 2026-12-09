import { getDataErrorMessage, getNotificationPrefs, myPushDevices, saveNotificationPrefs, type NotificationPrefs } from '@tournois/supabase';
import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { useTranslations } from 'use-intl';

import { ErrorText, InfoBox, LoadState, Muted, PillButton, Screen, ScreenHeader, Strong, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { useAuth } from '@/lib/auth';
import { useErrorText } from '@/lib/i18n';
import { disablePush, enablePush, pushSupport, type PushStatus } from '@/lib/push-token';
import { supabase } from '@/lib/supabase';

/**
 * Notifications (Profil) : notifications de l'app (appels de ses matchs, annonces) et e-mail de secours. Sans
 * projet EAS (compte Expo pas encore créé), sur simulateur ou dans Expo Go sur Android : l'app l'indique et le
 * joueur reçoit l'e-mail de secours.
 */
export default function NotificationsScreen() {
  const t = useTranslations('calls.prefs');
  const errorText = useErrorText();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [devices, setDevices] = useState(0);
  const [push, setPush] = useState<PushStatus | null>(pushSupport());
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [p, n] = await Promise.all([getNotificationPrefs(supabase, userId), myPushDevices(supabase)]);
      setPrefs(p);
      setDevices(n);
      setError(null);
    } catch (e) {
      setError(getDataErrorMessage(e));
    }
  }, [userId]);

  useEffect(() => {
    // Chargement à l'ouverture (l'état change après la réponse).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = async (next: NotificationPrefs) => {
    if (!userId || !prefs) return;
    setBusy(true);
    const before = prefs;
    setPrefs(next);
    try {
      setPrefs(await saveNotificationPrefs(supabase, userId, next));
      // Notifications activées : cet appareil s'enregistre (autorisation demandée) ; coupées : il se retire.
      if (next.push !== before.push) {
        if (next.push) setPush(await enablePush(true));
        else {
          await disablePush();
          setPush('off');
        }
      }
      setDevices(await myPushDevices(supabase).catch(() => devices));
      setMessage({ ok: true, text: t('saved') });
    } catch (e) {
      setPrefs(before);
      setMessage({ ok: false, text: errorText(getDataErrorMessage(e)) });
    }
    setBusy(false);
  };

  const note =
    push === 'unavailable' ? t('unavailable') : push === 'simulator' ? t('simulator') : push === 'web' ? t('web') : push === 'denied' ? t('denied') : null;

  return (
    <Screen>
      <ScreenHeader fallback="/profil" title={t('title')} />
      <Muted small>{t('intro')}</Muted>
      {!prefs ? (
        <LoadState loading={!error} error={error} onRetry={load} />
      ) : (
        <>
          <SwitchRow label={t('pushLabel')} hint={t('pushHint')} value={prefs.push} disabled={busy} onChange={(v) => void save({ ...prefs, push: v })} />
          <SwitchRow label={t('emailLabel')} hint={t('emailHint')} value={prefs.email} disabled={busy} onChange={(v) => void save({ ...prefs, email: v })} />
          <InfoBox>
            {note ? `${note}\n` : ''}
            <Strong>{t('devices', { count: devices })}</Strong>
          </InfoBox>
          {push === 'denied' && <PillButton label={t('openSettings')} onPress={() => void Linking.openSettings()} />}
          {message?.ok ? <SuccessText message={message.text} /> : <ErrorText message={message?.text} />}
        </>
      )}
    </Screen>
  );
}
