import { AUTO_DARK_THEME, DEFAULT_THEME, themes, type ThemePreference } from "@tournois/core";

/**
 * Miniature d'un thème (fond, barre de texte, pastille d'accent) — même dessin que sur mobile.
 * `auto` : fond coupé en diagonale entre le thème clair et le thème sombre.
 */
export function ThemeSwatch({ preference }: { preference: ThemePreference }) {
  const light = themes[DEFAULT_THEME].colors;
  const dark = themes[AUTO_DARK_THEME].colors;
  const theme = preference === "auto" ? null : themes[preference].colors;

  return (
    <svg
      width={52}
      height={52}
      viewBox="0 0 52 52"
      aria-hidden
      className="shrink-0 overflow-hidden rounded-xl border border-line"
    >
      {theme ? (
        <>
          <rect width={52} height={52} fill={theme.background} />
          <rect x={10} y={14} width={24} height={6} rx={3} fill={theme.text} />
          <circle cx={36} cy={35} r={7} fill={theme.accent} />
        </>
      ) : (
        <>
          <polygon points="0,0 52,0 0,52" fill={light.background} />
          <polygon points="52,0 52,52 0,52" fill={dark.background} />
          <rect x={8} y={12} width={18} height={6} rx={3} fill={light.text} />
          <circle cx={36} cy={36} r={7} fill={dark.accent} />
        </>
      )}
    </svg>
  );
}
