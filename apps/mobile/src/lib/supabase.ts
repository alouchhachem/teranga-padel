import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import type { Database, TypedSupabaseClient } from '@tournois/supabase';
import { AppState, Platform } from 'react-native';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
/** Clé de la session dans le stockage (celle que Supabase choisit par défaut, écrite ici pour pouvoir l'effacer). */
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

/** Client Supabase mobile : même projet, mêmes comptes que le web. */
export const supabase: TypedSupabaseClient = createClient<Database>(SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
  auth: {
    storage: AsyncStorage,
    storageKey: AUTH_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // Liens d'e-mail au format « ?code=… », échangé contre une session dans auth/confirm.
    flowType: 'pkce',
  },
});

/**
 * Efface la session enregistrée sur l'appareil, sans appel au serveur (compte supprimé : la session n'existe
 * plus côté serveur, l'appel de déconnexion échouerait). Suivi d'un `signOut` local qui prévient l'app.
 */
export async function forgetStoredSession(): Promise<void> {
  await AsyncStorage.multiRemove([AUTH_STORAGE_KEY, `${AUTH_STORAGE_KEY}-code-verifier`, `${AUTH_STORAGE_KEY}-user`]).catch(() => {});
}

// Rafraîchit le jeton uniquement quand l'app est au premier plan.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
