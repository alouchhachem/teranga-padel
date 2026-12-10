// Avant tout message : Intl.PluralRules pour Hermes (pluriels de use-intl).
import '@/lib/intl-polyfill';
import { Saira_900Black } from '@expo-google-fonts/saira/900Black';
import { SpaceGrotesk_400Regular } from '@expo-google-fonts/space-grotesk/400Regular';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { AuthProvider, ProfileLocaleSync, useAuth } from '@/lib/auth';
import { LocaleProvider, useLocaleSettings } from '@/lib/i18n';
import { NotificationsBridge } from '@/lib/notifications';
import { ThemeProvider, useTheme } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <LocaleProvider>
      <ThemeProvider>
        <AuthProvider>
          <ProfileLocaleSync />
          <ThemedApp />
        </AuthProvider>
      </ThemeProvider>
    </LocaleProvider>
  );
}

function ThemedApp() {
  const [fontsLoaded, fontsError] = useFonts({
    Saira_900Black,
    SpaceGrotesk_400Regular,
    SpaceGrotesk_600SemiBold,
  });
  const { colors, scheme, ready: themeReady } = useTheme();
  const { session, anonymous, ready: authReady } = useAuth();
  const { ready: localeReady } = useLocaleSettings();
  // On garde l'écran de démarrage jusqu'à connaître le thème, la langue et la session : pas de flash.
  const ready = (fontsLoaded || !!fontsError) && themeReady && authReady && localeReady;
  const signedIn = !!session;
  // Session sans compte (lien d'équipe) : seulement le back-office de ses tournois ; elle peut se connecter.
  const account = signedIn && !anonymous;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <NotificationsBridge />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}>
        {/* Visiteur : accueil et authentification. Une fois connecté → tableau de bord. */}
        <Stack.Protected guard={!account} redirectTo="/accueil">
          <Stack.Screen name="index" />
          <Stack.Screen name="connexion" />
          <Stack.Screen name="inscription" />
          <Stack.Screen name="mot-de-passe-oublie" />
          <Stack.Screen name="email-envoye" />
          {/* Espace visiteur : même barre que le joueur, sans Profil ni carte au classement. */}
          <Stack.Screen name="visite" />
        </Stack.Protected>

        {/* Espace connecté. Sans session → accueil. */}
        <Stack.Protected guard={signedIn} redirectTo="/">
          <Stack.Screen name="tournoi/[id]" />
        </Stack.Protected>

        <Stack.Protected guard={account} redirectTo="/">
          <Stack.Screen name="(app)" />
          {/* Espace club : Mes tournois · + · Mon club (comptes membres d'un club). */}
          <Stack.Screen name="club" />
          <Stack.Screen name="recherche" options={{ animation: 'fade' }} />
          <Stack.Screen name="nouveau-mot-de-passe" />
          <Stack.Screen name="nouveau-tournoi" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="mes-matchs" />
          <Stack.Screen name="mes-inscriptions" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="retours" />
          <Stack.Screen name="supprimer-compte" />
          <Stack.Screen name="partager" options={{ animation: 'slide_from_bottom' }} />
        </Stack.Protected>

        {/* Accessibles à tous : lien des e-mails, apparence et langue, visite en lecture seule. */}
        <Stack.Screen name="auth/confirm/index" />
        <Stack.Screen name="auth/confirm/recuperation" />
        <Stack.Screen name="auth/google" />
        <Stack.Screen name="apparence" />
        <Stack.Screen name="decouvrir" />
        <Stack.Screen name="classement-asps" />
        <Stack.Screen name="t/[slug]/index" />
        <Stack.Screen name="t/[slug]/direct" />
        <Stack.Screen name="rejoindre/[code]" />
        <Stack.Screen name="mentions-legales" />
        <Stack.Screen name="conditions" />
        <Stack.Screen name="conditions-de-vente" />
        <Stack.Screen name="confidentialite" />
      </Stack>
    </>
  );
}
