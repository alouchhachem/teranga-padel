"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useTransition } from "react";
import { LOCALE_NAMES, LOCALES, isLocale, splitLocalePath, type Locale } from "@tournois/i18n";
import { useRouter } from "@/i18n/navigation";
import { saveLocaleAction } from "@/lib/locale-actions";

/**
 * Choix de la langue : recharge la même page dans la langue choisie (« /tarifs » → « /de/tarifs »),
 * mémorise le choix dans le cookie NEXT_LOCALE et, si l'utilisateur est connecté, sur son profil
 * (langue des e-mails).
 * `compact` : pastille « 🌐 FR » (en-tête) ; sinon, liste complète avec libellé (pied de page, Apparence).
 */
export function LanguageSwitcher({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  const t = useTranslations("common.language");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const id = useId();

  const change = (next: string) => {
    if (!isLocale(next) || next === locale) return;
    // Chemin lu au clic (et non via usePathname) : le sélecteur reste prérendu statiquement.
    const { path } = splitLocalePath(window.location.pathname);
    const search = window.location.search;
    startTransition(() => {
      router.replace(`${path}${search}`, { locale: next });
    });
    void saveLocaleAction(next).catch(() => {});
  };

  return (
    <span className={`relative inline-flex items-center ${className}`}>
      <label htmlFor={id} className="sr-only">
        {t("label")}
      </label>
      <svg
        width={16}
        height={16}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        aria-hidden
        className="pointer-events-none absolute left-3 text-muted"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
      </svg>
      <select
        id={id}
        value={locale}
        disabled={pending}
        onChange={(event) => change(event.target.value)}
        className={`cursor-pointer appearance-none rounded-full border border-line bg-transparent py-2 pr-7 pl-8 text-sm font-semibold text-foreground transition hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 ${compact ? "uppercase" : ""}`}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l} className="bg-card text-foreground normal-case">
            {compact ? l.toUpperCase() : LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
      <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden className="pointer-events-none absolute right-2.5 text-muted">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </span>
  );
}
