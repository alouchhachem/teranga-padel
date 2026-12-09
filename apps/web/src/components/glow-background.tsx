/**
 * Fond vert profond avec halo lumineux (même rendu que GlowBackground côté mobile).
 * - "screen" : fixe, couvre toute la fenêtre
 * - "section" : couvre seulement le bloc parent (qui doit être en position relative)
 */
export function GlowBackground({ variant = "screen" }: { variant?: "screen" | "section" }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none inset-0 -z-10 ${variant === "screen" ? "fixed" : "absolute"}`}
      style={{
        background: `
          radial-gradient(circle at ${variant === "screen" ? "50% 36%" : "75% 30%"},
            var(--brand-glow) 0,
            color-mix(in srgb, var(--brand-glow) 40%, transparent) min(20vmax, 300px),
            transparent min(45vmax, 640px)),
          linear-gradient(var(--brand-background), var(--brand-background-deep))`,
      }}
    />
  );
}
