import type { CoreI18n } from "./i18n";

/**
 * Identité visuelle Teranga Padel — partagée par le web et le mobile.
 */
/** Nom provisoire : à changer ici seulement (le reste du code et des textes s'appuie sur cette constante ou sur BRAND_FULL_NAME). */
export const BRAND_NAME = { start: "Teranga", end: " Padel" } as const;
export const BRAND_FULL_NAME = `${BRAND_NAME.start}${BRAND_NAME.end}`;

/** Rôles de couleur communs à tous les thèmes. */
export type ThemeColors = {
  /** Fond principal */
  background: string;
  /** Fond plus profond (bas des dégradés) */
  backgroundDeep: string;
  /** Halo lumineux décoratif */
  glow: string;
  /** Fond des cartes */
  card: string;
  /** Couleur d'accent (boutons, « ONE », sélection) */
  accent: string;
  /** Texte posé sur l'accent */
  onAccent: string;
  text: string;
  textMuted: string;
  /** Bordure marquée (boutons contour) */
  border: string;
  /** Bordure des champs de saisie, puces et boutons ronds */
  fieldBorder: string;
  /** Bordure discrète (cartes, barre d'onglets, séparateurs de liste) */
  borderSubtle: string;
  /** Texte indicatif des champs */
  placeholder: string;
  /** Messages d'erreur */
  danger: string;
  /** Pastille « En direct », posée sur l'accent */
  live: string;
  /** Texte des alertes « À traiter » */
  warning: string;
  /** Fond des alertes « À traiter » */
  warningSurface: string;
  /** Bordure des alertes « À traiter » */
  warningBorder: string;
};

export type ColorScheme = "light" | "dark";

export type Theme = {
  scheme: ColorScheme;
  colors: ThemeColors;
};

/** Les 4 thèmes de l'application, dans l'ordre d'affichage. */
export const themes = {
  craie: {
    scheme: "light",
    colors: {
      background: "#F4F1E8",
      backgroundDeep: "#ECE7DA",
      glow: "#DCE8C4",
      card: "#FFFFFF",
      accent: "#0F6B3A",
      onAccent: "#F4F1E8",
      text: "#0B2423",
      textMuted: "#3E504D",
      border: "rgba(11, 36, 35, 0.4)",
      fieldBorder: "rgba(11, 36, 35, 0.25)",
      borderSubtle: "rgba(11, 36, 35, 0.12)",
      placeholder: "#6B7A77",
      danger: "#B42318",
      live: "#FF8A80",
      warning: "#6B4E00",
      warningSurface: "#FFF8E1",
      warningBorder: "#E0B23C",
    },
  },
  // « Night Court » : thème de Teranga Padel (maquette B) — terrain de nuit, balle citron, chiffres façon tableau d'affichage.
  stade: {
    scheme: "dark",
    colors: {
      background: "#0B0C0A",
      backgroundDeep: "#060705",
      glow: "#26330C",
      card: "#16181A",
      accent: "#C8F031",
      onAccent: "#0B0C0A",
      text: "#F2F4EE",
      textMuted: "rgba(242, 244, 238, 0.7)",
      border: "rgba(242, 244, 238, 0.3)",
      fieldBorder: "rgba(242, 244, 238, 0.22)",
      borderSubtle: "rgba(242, 244, 238, 0.1)",
      placeholder: "rgba(242, 244, 238, 0.5)",
      danger: "#FF7A66",
      live: "#D92D20",
      warning: "#F5C451",
      warningSurface: "rgba(245, 196, 81, 0.12)",
      warningBorder: "rgba(245, 196, 81, 0.5)",
    },
  },
  petrole: {
    scheme: "dark",
    colors: {
      background: "#06222E",
      backgroundDeep: "#041821",
      glow: "#0F4A5E",
      card: "#0D3140",
      accent: "#2EE6C5",
      onAccent: "#04211C",
      text: "#EAF6F4",
      textMuted: "rgba(234, 246, 244, 0.72)",
      border: "rgba(234, 246, 244, 0.3)",
      fieldBorder: "rgba(234, 246, 244, 0.22)",
      borderSubtle: "rgba(234, 246, 244, 0.12)",
      placeholder: "rgba(234, 246, 244, 0.5)",
      danger: "#FF8A80",
      live: "#D92D20",
      warning: "#F5C451",
      warningSurface: "rgba(245, 196, 81, 0.12)",
      warningBorder: "rgba(245, 196, 81, 0.5)",
    },
  },
  bordeaux: {
    scheme: "dark",
    colors: {
      background: "#2A0E14",
      backgroundDeep: "#1C090D",
      glow: "#6B2232",
      card: "#3A161E",
      accent: "#F2B544",
      onAccent: "#2A0E14",
      text: "#F7EFE6",
      textMuted: "rgba(247, 239, 230, 0.72)",
      border: "rgba(247, 239, 230, 0.3)",
      fieldBorder: "rgba(247, 239, 230, 0.22)",
      borderSubtle: "rgba(247, 239, 230, 0.12)",
      placeholder: "rgba(247, 239, 230, 0.5)",
      danger: "#FF9A8A",
      live: "#B42318",
      warning: "#FFC98A",
      warningSurface: "rgba(255, 201, 138, 0.12)",
      warningBorder: "rgba(255, 201, 138, 0.5)",
    },
  },
} as const satisfies Record<string, Theme>;

export type ThemeId = keyof typeof themes;
export const THEME_IDS = Object.keys(themes) as ThemeId[];

/** Préférence d'un utilisateur : un thème précis, ou `auto` (suit le mode clair/sombre de l'appareil). */
export type ThemePreference = ThemeId | "auto";
/** Choix proposés dans l'écran « Apparence » (web et mobile), dans l'ordre d'affichage. */
export const THEME_PREFERENCES = ["auto", ...THEME_IDS] as ThemePreference[];

/** Thème d'un tournoi : imposé par l'organisateur, ou `visitor` (chacun voit son propre thème). */
export type TournamentTheme = ThemeId | "visitor";

/** Night Court par défaut, en clair comme en sombre (choix de Teranga Padel). */
export const DEFAULT_THEME: ThemeId = "stade";
/** Thème retenu par `auto` quand l'appareil est en mode sombre. */
export const AUTO_DARK_THEME: ThemeId = "stade";
/** Clé de stockage local de la préférence (localStorage sur le web, AsyncStorage sur mobile). */
export const THEME_STORAGE_KEY = "teranga-padel-theme";

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(themes, value);
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "auto" || isThemeId(value);
}

/**
 * Thème effectif d'une préférence.
 * `auto` → Craie si l'appareil est en clair (ou inconnu), Vert stade s'il est en sombre.
 * Une valeur inconnue retombe sur le thème par défaut.
 */
export function resolveTheme(
  preference: ThemePreference | null | undefined,
  systemScheme: ColorScheme | null | undefined,
): ThemeId {
  if (preference === "auto") return systemScheme === "dark" ? AUTO_DARK_THEME : DEFAULT_THEME;
  return isThemeId(preference) ? preference : DEFAULT_THEME;
}

/** Nom (« Craie & gazon ») et description (« Clair · thème par défaut ») d'un choix de thème. */
export function themePreferenceText(i18n: CoreI18n, preference: ThemePreference): { name: string; description: string } {
  return { name: i18n.t(`core.themes.${preference}.name`), description: i18n.t(`core.themes.${preference}.description`) };
}

/** Thème d'une page de tournoi : celui imposé par le tournoi, sinon celui du visiteur. */
export function resolveTournamentTheme(
  tournamentTheme: TournamentTheme,
  visitorThemeId: ThemeId,
): ThemeId {
  return tournamentTheme === "visitor" ? visitorThemeId : tournamentTheme;
}

/**
 * Applique une opacité à une couleur `#RRGGBB` (ex. texte posé sur l'accent, atténué).
 * Les autres formats sont renvoyés tels quels.
 */
export function withAlpha(color: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return color;
  const value = parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

export const fonts = {
  /** Titres et boutons */
  display: "Saira",
  /** Texte courant */
  body: "Space Grotesk",
} as const;

/**
 * Logo Teranga Padel : un « T » en forme de trophée, posé dans un anneau (le « O ») et surmonté d'une étoile.
 * Deux couleurs, qui suivent le thème : `accent` (anneau et étoile) et `ink` (le T, couleur du texte).
 * Grille 400×400, `viewBox` recadrée sur le dessin. Formes pleines (fill), sans contour.
 */
export const logoMark = {
  viewBox: "26 20 348 348",
  /** Étoile, calotte de l'anneau au-dessus de la barre, puis ses deux côtés. */
  accent: [
    "M200.00 22.40L204.94 37.60L220.92 37.60L207.99 47.00L212.93 62.20L200.00 52.80L187.07 62.20L192.01 47.00L179.08 37.60L195.06 37.60Z",
    "M129.69 104A115 115 0 0 1 270.31 104Z",
    "M94.6 149H128.52A85 85 0 0 0 178 277.1V307.88A115 115 0 0 1 94.6 149Z",
    "M305.4 149H271.48A85 85 0 0 1 222 277.1V307.88A115 115 0 0 0 305.4 149Z",
  ],
  /** Barre du T avec ses deux retombées, fût, pied et socle. */
  ink: [
    "M64 112H336C342 112 346 116 346 124V128C346 133 343 138 340 142L331 158C329.5 160.5 327.5 161 325.5 160.5C323 160 322 158.5 322 156V142H78V156C78 158.5 77 160 74.5 160.5C72.5 161 70.5 160.5 69 158L60 142C57 138 54 133 54 128V124C54 116 58 112 64 112Z",
    "M186 140H214V319H186Z",
    "M162 318H238L247.5 342H152.5Z",
    "M139 346H261A3 3 0 0 1 264 349V363A3 3 0 0 1 261 366H139A3 3 0 0 1 136 363V349A3 3 0 0 1 139 346Z",
  ],
} as const;

/** Couleurs du logo pour un thème : anneau et étoile à l'accent, T à la couleur du texte. */
export function logoColors(theme: Theme): { accent: string; ink: string } {
  return { accent: theme.colors.accent, ink: theme.colors.text };
}
