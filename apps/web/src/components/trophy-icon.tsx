import { logoMark } from "@tournois/core";

/**
 * Logo Teranga Padel (T-trophée dans l'anneau). Suit le thème actif : anneau et étoile à l'accent,
 * T à la couleur du texte. `accent` / `ink` forcent d'autres couleurs.
 */
export function TrophyIcon({
  size = 62,
  className,
  accent = "var(--brand-accent)",
  ink = "var(--brand-text)",
}: {
  size?: number;
  className?: string;
  accent?: string;
  ink?: string;
}) {
  return (
    <svg width={size} height={size} viewBox={logoMark.viewBox} aria-hidden className={className}>
      {logoMark.accent.map((d) => (
        <path key={d} d={d} fill={accent} />
      ))}
      {logoMark.ink.map((d) => (
        <path key={d} d={d} fill={ink} />
      ))}
    </svg>
  );
}
