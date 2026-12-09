import AsyncStorage from '@react-native-async-storage/async-storage';
import { registerPushToken, unregisterPushToken } from '@tournois/supabase';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/*
 * Notifications des appels de match et des annonces (lot 9).
 *
 * L'app enregistre le jeton Expo de l'appareil (`register_push_token`) ; la base envoie ensuite elle-même les
 * notifications au service push d'Expo. Le jeton Expo demande l'identifiant du projet EAS : lu dans la
 * configuration (`extra.eas.projectId` de app.json, mis par `eas init`). S'il est absent — compte Expo pas encore
 * créé —, l'app n'enregistre rien, n'affiche aucune erreur bloquante et le joueur reçoit l'e-mail de secours.
 * Toucher une notification ouvre le match (page en direct) ou le tournoi. Voir le README, « Appel des équipes ».
 */

export type PushStatus =
  /** Jeton enregistré : l'appareil reçoit les notifications */
  | 'ready'
  /** Pas de projectId EAS (compte Expo pas encore créé) ou Expo Go sur Android : e-mail de secours */
  | 'unavailable'
  /** Notifications refusées dans les réglages du téléphone */
  | 'denied'
  /** Simulateur / émulateur sans service push */
  | 'simulator'
  /** Version web de l'app : pas de notification */
  | 'web'
  /** Coupées par le joueur (préférence) */
  | 'off';

const TOKEN_KEY = 'tournaone.pushToken';
/** Canal Android des appels (son, priorité haute) : même nom que `channelId` des messages envoyés par la base. */
export const CALLS_CHANNEL = 'appels';

/** Identifiant du projet EAS (app.json → expo.extra.eas.projectId, ou configuration d'un build EAS). */
export function easProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  const id = extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

/** Les notifications à distance sont-elles possibles sur cet appareil et dans cette version de l'app ? */
export function pushSupport(): Exclude<PushStatus, 'ready' | 'denied' | 'off'> | null {
  if (Platform.OS === 'web') return 'web';
  if (!Device.isDevice) return 'simulator';
  // Expo Go sur Android ne reçoit plus les notifications à distance (SDK 53+) : build de développement nécessaire.
  if (Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return 'unavailable';
  if (!easProjectId()) return 'unavailable';
  return null;
}

async function savedToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Demande l'autorisation (si besoin), récupère le jeton Expo et l'enregistre pour le compte connecté.
 * Ne lève jamais d'erreur : renvoie l'état à afficher.
 */
export async function enablePush(ask = true): Promise<PushStatus> {
  const unsupported = pushSupport();
  if (unsupported) return unsupported;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CALLS_CHANNEL, {
        name: 'Teranga Padel',
        importance: AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return 'denied';
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: easProjectId()! });
    await registerPushToken(supabase, token, Platform.OS === 'ios' ? 'ios' : 'android', Device.modelName ?? null);
    await AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
    return 'ready';
  } catch {
    // Service push injoignable, projet mal configuré… : pas de blocage, l'e-mail de secours prend le relais.
    return 'unavailable';
  }
}

/** Retire le jeton de cet appareil (notifications coupées, déconnexion). */
export async function disablePush(): Promise<void> {
  const token = await savedToken();
  if (!token) return;
  try {
    await unregisterPushToken(supabase, token);
  } catch {
    // Hors connexion : la base retirera le jeton quand Expo le signalera inutilisable.
  }
  await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
}

/** Oublie le jeton sur l'appareil sans appel (compte supprimé : ses jetons sont déjà effacés en base). */
export async function forgetPushToken(): Promise<void> {
  await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
}

