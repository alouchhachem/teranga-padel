"use client";

import { useTranslations } from "next-intl";
import { BRAND_NAME, roleAccess, type MemberRole } from "@tournois/core";
import { Link, usePathname } from "@/i18n/navigation";
import { TrophyIcon } from "@/components/trophy-icon";

type NavKey = "dashboard" | "matches" | "planning" | "draws" | "organizers" | "settings" | "display" | "calls" | "publicPage" | "sponsors" | "predictions" | "gallery" | "payments" | "more";
type Item = { href: string; key: NavKey; soon?: boolean; icon: keyof typeof ICONS; exact?: boolean };

const ICONS = {
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  pen: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  trophy: (
    <>
      <path d="M7 3h10v5a5 5 0 0 1-10 0z" />
      <path d="M12 13v4.5" />
      <path d="M7.5 17.5h9v3h-9z" />
    </>
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
    </>
  ),
};

/**
 * Menus selon le rôle : l'arbitre ne voit que Matchs & scores et le planning (lecture seule) ; l'équipe
 * d'organisation (liens) est réservée à l'organisateur.
 */
function navItems(base: string, role: MemberRole | null): { side: Item[]; bottom: Item[] } {
  const dashboard: Item = { href: base, key: "dashboard", icon: "grid", exact: true };
  const matches: Item = { href: `${base}/matchs`, key: "matches", icon: "pen" };
  const planning: Item = { href: `${base}/planning`, key: "planning", icon: "calendar" };
  const draws: Item = { href: `${base}/tableaux`, key: "draws", icon: "trophy" };
  const team: Item = { href: `${base}/equipe`, key: "organizers", icon: "dots" };
  const settings: Item = { href: `${base}/parametres`, key: "settings", icon: "dots" };
  const display: Item = { href: `${base}/ecran`, key: "display", icon: "dots" };
  const calls: Item = { href: `${base}/appels`, key: "calls", icon: "dots" };
  const publicPage: Item = { href: `${base}/page-publique`, key: "publicPage", icon: "dots" };
  const sponsors: Item = { href: `${base}/sponsors`, key: "sponsors", icon: "dots" };
  const predictions: Item = { href: `${base}/pronostics`, key: "predictions", icon: "dots" };
  const gallery: Item = { href: `${base}/galerie`, key: "gallery", icon: "dots" };
  const payments: Item = { href: `${base}/paiements`, key: "payments", icon: "dots" };
  const more: Item = { href: `${base}/plus`, key: "more", icon: "dots" };
  const access = roleAccess(role);
  if (!access.fullMenu) return { side: [matches, planning], bottom: [matches, planning] };
  const side = [dashboard, matches, planning, draws, payments, ...(access.team ? [team] : []), settings, display, calls, publicPage, sponsors, predictions, gallery];
  return { side, bottom: [dashboard, matches, planning, draws, more] };
}

function isActive(pathname: string, item: Item, base: string) {
  if (item.exact) return pathname === item.href;
  if (item.href === `${base}/plus`) {
    return [`${base}/plus`, `${base}/parametres`, `${base}/equipe`, `${base}/ecran`, `${base}/appels`, `${base}/page-publique`, `${base}/sponsors`, `${base}/pronostics`, `${base}/galerie`, `${base}/paiements`].some((p) => pathname.startsWith(p));
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * Menu du back-office : latéral sur grand écran (maquette Planning-Web), barre d'onglets en bas
 * sur téléphone (maquette Tournoi-Dashboard).
 */
export function TournamentNav({
  tournamentId,
  tournamentName,
  userName,
  roleLabel,
  role,
  anonymous = false,
}: {
  tournamentId: string;
  tournamentName: string;
  userName: string;
  roleLabel: string;
  role: MemberRole | null;
  /** Session sans compte (lien d'équipe) : pas de lien vers « Mes tournois » ni vers les suggestions */
  anonymous?: boolean;
}) {
  const t = useTranslations("tournament.nav");
  const pathname = usePathname();
  const base = `/mon-espace/tournois/${tournamentId}`;
  const { side, bottom } = navItems(base, role);
  return (
    <>
      <nav
        aria-label={t("label")}
        className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1.5 self-start border-r border-line-subtle bg-card px-4 py-6 lg:flex"
      >
        <Link href={anonymous ? "/mon-acces" : "/mon-espace"} className="flex items-center gap-1.5 px-2 pb-1 font-display text-xl" aria-label={t("myTournaments")}>
          <TrophyIcon size={28} />
          <span>
            {BRAND_NAME.start}
            <span className="text-accent">{BRAND_NAME.end}</span>
          </span>
        </Link>
        <span className="truncate px-2 pb-4 text-[13px] text-muted">{tournamentName}</span>
        {side.map((item) => {
          const active = isActive(pathname, item, base);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 font-semibold transition ${
                active ? "bg-glow text-foreground" : "text-foreground hover:bg-foreground/5"
              }`}
            >
              {t(item.key)}
              {item.soon && <span className="shrink-0 text-[11px] font-semibold text-muted">{t("soon")}</span>}
            </Link>
          );
        })}
        {anonymous ? (
          <span className="mt-auto" />
        ) : (
          <Link
            href={`/mon-espace/retours?${new URLSearchParams({ depuis: pathname, tournoi: tournamentId })}`}
            className="mt-auto px-3 py-1 text-xs text-muted hover:text-foreground hover:underline"
          >
            {t("feedback")}
          </Link>
        )}
        <span className="flex items-center gap-2.5 rounded-[14px] bg-background p-3">
          <span aria-hidden className="grid size-9 place-items-center rounded-full bg-accent font-display text-on-accent">
            {userName.charAt(0).toUpperCase()}
          </span>
          <span className="flex min-w-0 flex-col text-[13px]">
            <strong className="truncate">{userName}</strong>
            <span className="text-muted">{roleLabel}</span>
          </span>
        </span>
      </nav>

      {/* LIVE scoring : l'écran de l'arbitre garde tout le bas de l'écran (bouton « Terminer le match »). */}
      {!pathname.endsWith("/live") && <nav
        aria-label={t("label")}
        className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-around border-t border-line-subtle bg-card px-2 pt-2 pb-[max(env(safe-area-inset-bottom),16px)] text-[11px] font-semibold lg:hidden"
      >
        {bottom.map((item) => {
          const active = isActive(pathname, item, base);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 text-center leading-tight ${active ? "text-accent" : "text-muted"}`}
            >
              <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                {ICONS[item.icon]}
              </svg>
              <span className="max-w-full truncate">{t(`${item.key}Short`)}</span>
            </Link>
          );
        })}
      </nav>}
    </>
  );
}

/** Coquille du menu pendant le chargement (même encombrement). */
export function TournamentNavFallback() {
  return <div aria-hidden className="hidden h-dvh w-60 shrink-0 border-r border-line-subtle bg-card lg:block" />;
}
