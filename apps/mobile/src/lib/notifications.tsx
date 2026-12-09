import { notificationTarget } from '@tournois/core';
import { getNotificationPrefs } from '@tournois/supabase';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/lib/auth';
import { enablePush, pushSupport } from '@/lib/push-token';
import { supabase } from '@/lib/supabase';

/** Notification affichée même app ouverte (bannière + son). */
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

/**
 * À placer sous <AuthProvider> : enregistre l'appareil d'un compte (pas d'une session anonyme) qui accepte les
 * notifications, et ouvre le match ou le tournoi quand on touche une notification (app ouverte ou lancée par elle).
 */
export function NotificationsBridge() {
  const router = useRouter();
  const { session, anonymous, demo } = useAuth();
  const userId = session && !anonymous && !demo ? session.user.id : null;

  useEffect(() => {
    if (!userId || pushSupport()) return;
    let cancelled = false;
    getNotificationPrefs(supabase, userId)
      .then((prefs) => {
        if (!cancelled && prefs.push) void enablePush(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response || handled.current === response.notification.request.identifier) return;
      handled.current = response.notification.request.identifier;
      const target = notificationTarget(response.notification.request.content.data);
      if (!target) return;
      if (target.matchId) router.push({ pathname: '/t/[slug]/direct', params: { slug: target.slug, match: target.matchId } });
      else router.push({ pathname: '/t/[slug]', params: { slug: target.slug } });
    };
    // App lancée en touchant une notification.
    Notifications.getLastNotificationResponseAsync()
      .then(open)
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router]);

  return null;
}
