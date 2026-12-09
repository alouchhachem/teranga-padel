import {
  DEFAULT_THEME,
  isThemePreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "@tournois/core";

/**
 * Préférence de thème côté navigateur (localStorage), lisible avec `useSyncExternalStore`.
 * À n'utiliser que dans des Client Components.
 */
const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

export function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** Pose le thème résolu sur <html> (comme le script de <head>). */
export function applyThemePreference(preference: ThemePreference) {
  const dark = window.matchMedia(DARK_QUERY).matches;
  document.documentElement.setAttribute("data-theme", resolveTheme(preference, dark ? "dark" : "light"));
}

export function saveThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Stockage indisponible (navigation privée…) : le thème s'applique pour cette page seulement.
  }
  applyThemePreference(preference);
  listeners.forEach((listener) => listener());
}

/** Abonnement aux changements : cette page, autres onglets et mode clair/sombre du système. */
export function subscribeThemePreference(listener: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  media.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    media.removeEventListener("change", listener);
  };
}
