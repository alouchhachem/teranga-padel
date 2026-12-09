import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

/** Bouton rond « Retour » des maquettes. */
export function BackLink({ href, label }: { href: string; label?: string }) {
  const t = useTranslations("common");
  return (
    <Link
      href={href}
      aria-label={label ?? t("back")}
      className="grid size-11 shrink-0 place-items-center rounded-full border border-field transition hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </Link>
  );
}

/** Titre et sous-titre d'un écran d'authentification. */
export function AuthHeading({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="font-display text-[34px] leading-[1.05] break-words">{title}</h1>
      {subtitle && <p className="text-base text-muted">{subtitle}</p>}
    </div>
  );
}

/** Pied de page : « Pas encore de compte ? Créer un compte ». */
export function AuthFooter({ text, href, linkLabel }: { text: string; href: string; linkLabel: string }) {
  return (
    <p className="mt-auto pt-8 text-center text-[15px] text-muted sm:mt-10">
      {text}{" "}
      <Link href={href} className="font-semibold text-accent hover:underline">
        {linkLabel}
      </Link>
    </p>
  );
}

/** Pastille ronde avec icône (écrans de message). */
export function StatusBadge({ children }: { children: ReactNode }) {
  return (
    <span className="grid size-24 place-items-center rounded-full border border-line-subtle bg-card text-accent">
      {children}
    </span>
  );
}

export function MailIcon({ className = "" }: { className?: string }) {
  return (
    <svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  );
}

/** Classes des grands boutons arrondis (police d'affichage, capitales). */
export const bigButton =
  "flex min-h-14 w-full items-center justify-center rounded-full px-6 py-2 text-center font-display text-[15px] uppercase tracking-[1px] transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60";
export const bigButtonPrimary = `${bigButton} bg-accent text-on-accent hover:brightness-110`;
export const bigButtonOutline = `${bigButton} border border-line text-foreground hover:bg-foreground/5`;
