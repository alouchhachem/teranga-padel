import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { useErrorText } from "@/lib/i18n";

/*
 * Briques visuelles du back-office (maquettes Tournoi-*, Creation-*, Equipes-Saisie).
 * Couleurs uniquement via les classes du thème.
 */

export const card = "rounded-[18px] bg-card";
export const fieldClass =
  "h-[52px] w-full rounded-[14px] border border-field bg-card px-4 text-base text-foreground outline-none transition placeholder:text-placeholder focus:border-accent aria-invalid:border-danger";
export const smallFieldClass =
  "h-12 w-full min-w-0 rounded-xl border border-field bg-background px-3 text-[15px] text-foreground outline-none transition placeholder:text-placeholder focus:border-accent aria-invalid:border-danger";
export const selectClass =
  "h-11 w-full rounded-xl border border-field bg-background px-3 text-sm font-semibold text-foreground outline-none focus:border-accent";
export const primaryButton =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-5 font-display text-sm uppercase tracking-[1px] text-on-accent transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
/** Bouton plein en casse normale (« Gérer ce tableau »). */
export const primaryPill =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-5 text-[15px] font-semibold text-on-accent transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
export const outlineButton =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-field bg-card px-5 text-[15px] font-semibold text-foreground transition hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
export const bigPrimaryButton =
  "flex h-14 w-full items-center justify-center rounded-full bg-accent px-6 font-display text-[15px] uppercase tracking-[1px] text-on-accent transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
export const bigOutlineButton =
  "flex h-14 w-full items-center justify-center rounded-full border border-line px-6 font-display text-[15px] uppercase tracking-[1px] text-foreground transition hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

/** En-tête d'écran : bouton rond (retour / fermer), sur-titre en capitales, titre. */
export function ScreenHeader({
  href,
  icon = "back",
  label,
  kicker,
  title,
  action,
}: {
  href?: string;
  icon?: "back" | "close";
  label?: string;
  kicker?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
}) {
  const t = useTranslations("common");
  return (
    <div className="flex items-center gap-3">
      {href && <RoundLink href={href} icon={icon} label={label ?? (icon === "close" ? t("close") : t("back"))} />}
      <div className="flex min-w-0 grow flex-col">
        {kicker && <span className="truncate text-xs font-semibold uppercase tracking-[1px] text-muted">{kicker}</span>}
        <h1 className="font-display text-2xl leading-[1.1] break-words">{title}</h1>
      </div>
      {action}
    </div>
  );
}

export function RoundLink({ href, icon, label }: { href: string; icon: "back" | "close"; label: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="grid size-11 shrink-0 place-items-center rounded-full border border-field transition hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {icon === "close" ? <CloseIcon /> : <ChevronLeftIcon />}
    </Link>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="font-display text-xl">{children}</h2>
      {aside && <span className="text-[13px] text-muted">{aside}</span>}
    </div>
  );
}

/** Encadré d'information (fond « glow » des maquettes). */
export function InfoBox({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-glow px-3.5 py-3 text-sm text-foreground">
      {icon && <span className="shrink-0 text-accent">{icon}</span>}
      <span>{children}</span>
    </div>
  );
}

/** Carte d'alerte « À traiter ». */
export function WarningCard({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-[18px] border border-warning-line bg-warning-surface px-4 py-3.5">
      <span className="font-semibold text-foreground">{title}</span>
      {children && <span className="text-[13px] text-muted">{children}</span>}
      {action && <span className="font-semibold text-warning">{action}</span>}
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="flex h-1.5 rounded-full bg-foreground/10"
    >
      {pct > 0 && <span className="rounded-full bg-accent" style={{ width: `${pct}%` }} />}
    </span>
  );
}

export function StatTile({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: ReactNode; accent?: boolean }) {
  return (
    <div className={`${card} flex flex-col gap-1 p-3.5`}>
      <span className="text-[13px] text-muted">{label}</span>
      <span className={`font-display text-[34px] leading-none ${accent ? "text-accent" : ""}`}>{value}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** Pastille (« 3 pts / victoire », « Sans équipe », « Brouillon »). */
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "warning" | "accent" }) {
  const tones = {
    neutral: "bg-foreground/8 text-foreground",
    warning: "bg-warning-surface text-warning border border-warning-line",
    accent: "bg-accent text-on-accent",
  };
  return <span className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

/** Message d'erreur de chargement (réseau…) : texte, ou clé traduisible (`msg`). */
export function LoadError({ message }: { message: string }) {
  const errorText = useErrorText();
  return (
    <div role="alert" className="rounded-[14px] border border-danger bg-card p-4 text-sm text-danger">
      {errorText(message)}
    </div>
  );
}

/** Erreur sous un champ : texte, ou clé traduisible (messages zod de @tournois/core, erreurs du serveur). */
export function FieldError({ id, message }: { id?: string; message?: string }) {
  const errorText = useErrorText();
  if (!message) return null;
  return (
    <p id={id} className="text-[13px] leading-[18px] text-danger">
      {errorText(message)}
    </p>
  );
}

/** Placeholder de chargement (Suspense). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-[18px] bg-foreground/6 ${className}`} />;
}

export function ChevronLeftIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

export function CloseIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function PlusIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function TeamIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <circle cx="9" cy="8" r="3.5" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M3 20c.8-3.5 3.2-5 6-5s5.2 1.5 6 5M15 15.5c2.6-.3 4.8 1 5.5 4" />
    </svg>
  );
}
