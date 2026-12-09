import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_THEME,
  isThemePreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  themes,
  type ColorScheme,
  type ThemeColors,
  type ThemeId,
  type ThemePreference,
} from '@tournois/core';
import * as SystemUI from 'expo-system-ui';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  useColorScheme,
  type ImageStyle,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

/** Noms des polices chargées dans `app/_layout.tsx`. */
export const fontFamily = {
  display: 'Saira_900Black',
  body: 'SpaceGrotesk_400Regular',
  bodySemiBold: 'SpaceGrotesk_600SemiBold',
} as const;

type ThemeContextValue = {
  /** Thème effectivement affiché (préférence résolue) */
  themeId: ThemeId;
  scheme: ColorScheme;
  colors: ThemeColors;
  /** Choix de l'utilisateur, `auto` compris */
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  /** `false` tant que la préférence enregistrée n'a pas été lue */
  ready: boolean;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Fournit le thème à toute l'app. La préférence est persistée localement
 * (AsyncStorage, même clé que le site) ; `auto` suit le mode clair/sombre de l'appareil.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(DEFAULT_THEME);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((stored) => {
        if (!cancelled && isThemePreference(stored)) setPreferenceState(stored);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const themeId = resolveTheme(preference, systemScheme === 'dark' ? 'dark' : 'light');
  const theme = themes[themeId];

  useEffect(() => {
    // Fond de la vue racine (visible pendant les transitions et derrière le clavier).
    SystemUI.setBackgroundColorAsync(theme.colors.background).catch(() => {});
  }, [theme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      scheme: theme.scheme,
      colors: theme.colors,
      preference,
      ready,
      setPreference: (next) => {
        setPreferenceState(next);
        AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => {});
      },
    }),
    [themeId, theme, preference, ready],
  );

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

/**
 * Thème imposé à une partie de l'app (page publique d'un tournoi aux couleurs choisies par l'organisateur) :
 * les écrans dessous utilisent ce thème ; la préférence de l'utilisateur reste inchangée.
 * `themeId` null : aucun changement.
 */
export function ThemeOverride({ themeId, children }: { themeId: ThemeId | null; children: ReactNode }) {
  const parent = useTheme();
  const value = useMemo<ThemeContextValue>(() => {
    if (!themeId) return parent;
    const theme = themes[themeId];
    return { ...parent, themeId, scheme: theme.scheme, colors: theme.colors };
  }, [parent, themeId]);
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeContextValue {
  const value = use(ThemeContext);
  if (!value) throw new Error('useTheme() doit être utilisé dans <ThemeProvider>.');
  return value;
}

/**
 * Crée un hook de styles dépendant du thème :
 * `const useStyles = createThemedStyles((c) => ({ root: { backgroundColor: c.background } }));`
 */
type Styles = Record<string, ViewStyle | TextStyle | ImageStyle>;

export function createThemedStyles<S extends Styles>(factory: (colors: ThemeColors) => S & Styles) {
  return function useThemedStyles(): Readonly<S> {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}
