import {
  OAUTH_PROVIDER,
  completeOAuthProfile,
  getOAuthErrorKind,
  type OAuthErrorKind,
} from '@tournois/supabase';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * « Continuer avec Google » dans l'app : flux OAuth par navigateur (PKCE), sans module natif propre à Google, donc
 * utilisable dans Expo Go. Un bouton Google natif (identifiants iOS / Android, `@react-native-google-signin`)
 * demandera un build de développement : il viendra avec les builds pour les stores.
 *
 * 1. `signInWithOAuth` (skipBrowserRedirect) : adresse de l'écran Google, vérificateur PKCE gardé dans AsyncStorage ;
 * 2. `openAuthSessionAsync` ouvre cette adresse dans une session d'authentification du système et se referme sur
 *    l'adresse de retour (`tournois://auth/google` dans l'app installée, `exp://…/--/auth/google` dans Expo Go —
 *    autorisées dans Supabase par `tournois://**` et `exp://**`) ;
 * 3. le `?code=…` reçu est échangé contre une session (`exchangeCodeForSession`).
 * Sur le web (Expo web), la page entière part vers Google et revient sur /auth/google, qui fait l'étape 3.
 */
export function oauthRedirectUrl() {
  return Linking.createURL('auth/google');
}

export type OAuthResult = { ok: true } | { ok: false; error: OAuthErrorKind };

type ReturnParams = { code?: string; error?: string; error_code?: string; error_description?: string };

const text = (value: unknown) => (typeof value === 'string' ? value : Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined);

/** Paramètres de l'adresse de retour (`?code=…` ou `?error=…`, recopiés par Supabase dans le fragment). */
export function oauthReturnParams(url: string): ReturnParams {
  const { queryParams } = Linking.parse(url);
  const params: ReturnParams = {
    code: text(queryParams?.code),
    error: text(queryParams?.error),
    error_code: text(queryParams?.error_code),
    error_description: text(queryParams?.error_description),
  };
  const hash = url.split('#')[1];
  if (!params.code && !params.error && hash) {
    for (const part of hash.split('&')) {
      const [key, value = ''] = part.split('=');
      if (key === 'error' || key === 'error_code' || key === 'error_description') params[key] = decodeURIComponent(value.replace(/\+/g, ' '));
    }
  }
  return params;
}

/**
 * Un même code peut arriver deux fois (résultat de `openAuthSessionAsync` et lien profond ouvert par Expo Router
 * sur Android) : un seul échange par code, le second appel reçoit le même résultat.
 */
const exchanges = new Map<string, Promise<OAuthResult>>();

/** Termine la connexion à partir des paramètres de retour : session ouverte, profil complété (langue, nom Google). */
export function completeOAuthReturn(params: ReturnParams, locale: string | null): Promise<OAuthResult> {
  if (params.error || !params.code) return Promise.resolve({ ok: false, error: getOAuthErrorKind(params) });
  const code = params.code;
  let exchange = exchanges.get(code);
  if (!exchange) {
    exchange = (async (): Promise<OAuthResult> => {
      try {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error || !data.user) return { ok: false, error: getOAuthErrorKind({ error_code: error?.code }) };
        await completeOAuthProfile(supabase, data.user, locale);
        return { ok: true };
      } catch {
        return { ok: false, error: 'failed' };
      }
    })();
    exchanges.set(code, exchange);
  }
  return exchange;
}

/**
 * Bouton « Continuer avec Google ». Résultat : `ok` (la session change, les routes protégées mènent au tableau de
 * bord), ou une erreur (`cancelled` si la personne a fermé la fenêtre). Sur le web, la page quitte l'app : la
 * promesse ne se termine pas.
 */
export async function signInWithGoogle(locale: string): Promise<OAuthResult> {
  const redirectTo = oauthRedirectUrl();
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: OAUTH_PROVIDER,
      options: {
        redirectTo,
        skipBrowserRedirect: Platform.OS !== 'web',
        // Choix du compte Google à chaque fois (téléphone partagé, plusieurs comptes).
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error || !data.url) return { ok: false, error: getOAuthErrorKind({ error_code: error?.code }) };
    if (Platform.OS === 'web') return new Promise<OAuthResult>(() => {});
    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return { ok: false, error: 'cancelled' };
    return await completeOAuthReturn(oauthReturnParams(result.url), locale);
  } catch {
    return { ok: false, error: 'failed' };
  }
}
