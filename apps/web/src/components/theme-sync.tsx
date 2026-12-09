"use client";

import { useLayoutEffect } from "react";
import {
  applyThemePreference,
  readThemePreference,
  subscribeThemePreference,
} from "@/lib/theme-store";

/**
 * Garde `data-theme` de <html> à jour : le réapplique après le remontage du mode strict
 * (développement) et suit les changements (autre onglet, mode clair/sombre du système pour `auto`).
 * Le premier rendu est géré par le script bloquant de <head>.
 */
export function ThemeSync() {
  useLayoutEffect(() => {
    const apply = () => applyThemePreference(readThemePreference());
    apply();
    return subscribeThemePreference(apply);
  }, []);
  return null;
}
