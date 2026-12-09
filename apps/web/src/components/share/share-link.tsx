import { Link } from "@/i18n/navigation";

/** Adresse de « Partager un visuel » : résultat d'un match ou palmarès d'un tableau ; `retour` : page d'origine. */
export function shareHref(tournamentId: string, target: { match?: string; tableau?: string }, retour?: string): string {
  const params = new URLSearchParams();
  if (target.match) params.set("match", target.match);
  if (target.tableau) params.set("tableau", target.tableau);
  if (retour) params.set("retour", retour);
  return `/mon-espace/partager/${tournamentId}?${params.toString()}`;
}

export function ShareIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v12" />
      <path d="M7 8l5-5 5 5" />
      <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

/**
 * Lien « Partager le résultat » / « Partager le palmarès ». `variant` : bouton contour (par défaut),
 * bouton sur l'accent (bandeau vainqueur) ou icône seule (listes).
 */
export function ShareLink({ href, label, variant = "outline", className = "" }: { href: string; label: string; variant?: "outline" | "onAccent" | "icon"; className?: string }) {
  if (variant === "icon") {
    return (
      <Link href={href} aria-label={label} title={label} className={`grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-foreground/5 hover:text-accent ${className}`}>
        <ShareIcon size={18} />
      </Link>
    );
  }
  const style =
    variant === "onAccent"
      ? "border-on-accent/40 text-on-accent hover:bg-on-accent/10"
      : "border-field bg-card text-foreground hover:bg-foreground/5";
  return (
    <Link href={href} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-[14px] font-semibold transition ${style} ${className}`}>
      <ShareIcon size={18} />
      {label}
    </Link>
  );
}
