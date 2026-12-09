"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { mainSponsor, type Sponsor } from "@tournois/core";
import { SponsorMark } from "./sponsor-mark";

/** Lien vers le site du sponsor (nouvel onglet, `rel="noopener sponsored"`), ou rien s'il n'a pas de lien. */
function SponsorLink({ sponsor, className, children }: { sponsor: Sponsor; className: string; children: ReactNode }) {
  const t = useTranslations("publicPage.sponsors");
  if (!sponsor.url) return <span className={className}>{children}</span>;
  return (
    <a href={sponsor.url} target="_blank" rel="noopener sponsored" aria-label={t("link", { name: sponsor.name })} className={`${className} transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-accent`}>
      {children}
    </a>
  );
}

/** « Présenté par » + logo du sponsor principal, sous le nom du tournoi (maquette Public-Sponsors). */
export function PresentedBy({ sponsors }: { sponsors: Sponsor[] }) {
  const t = useTranslations("publicPage.sponsors");
  const main = mainSponsor(sponsors);
  if (!main) return null;
  return (
    <SponsorLink sponsor={main} className="flex w-fit items-center gap-2.5 rounded-[14px] bg-foreground/8 py-1.5 pr-1.5 pl-3">
      <span className="text-xs text-muted sm:text-[13px]">{t("presentedBy")}</span>
      <SponsorMark sponsor={main} decorative={!!main.url} className="h-[34px] w-[120px] rounded-[9px] px-2 py-1 lg:h-11 lg:w-[150px]" textClassName="text-[13px]" />
    </SponsorLink>
  );
}

/**
 * Bloc « Nos partenaires » en bas de l'onglet Infos (maquette Public-Sponsors) : le sponsor principal mis en avant,
 * puis la grille des autres ; chaque logo mène au site du partenaire.
 */
export function PublicPartners({ sponsors }: { sponsors: Sponsor[] }) {
  const t = useTranslations("publicPage.sponsors");
  if (!sponsors.length) return null;
  const main = mainSponsor(sponsors);
  const others = sponsors.filter((s) => s !== main);
  return (
    <section aria-labelledby="nos-partenaires" className="flex flex-col gap-3 rounded-[18px] bg-card p-4">
      <h2 id="nos-partenaires" className="font-display text-lg">
        {t("title")}
      </h2>
      {main && (
        <SponsorLink sponsor={main} className="flex flex-col items-center gap-2 rounded-2xl bg-accent/8 px-4 py-4">
          <span className="text-[11px] font-semibold tracking-[1px] text-accent uppercase">{t("main")}</span>
          <SponsorMark sponsor={main} decorative={!!main.url} className="h-14 w-full max-w-[260px] rounded-xl px-3 py-2" textClassName="text-xl" />
          {main.url && <span className="text-xs font-semibold text-accent">{t("visit")}</span>}
        </SponsorLink>
      )}
      {others.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {others.map((s) => (
            <li key={s.id}>
              <SponsorLink sponsor={s} className="flex h-[72px] items-center justify-center rounded-2xl border border-line-subtle bg-white px-2.5">
                <SponsorMark sponsor={s} decorative={!!s.url} className="h-11 w-full px-1 py-1" textClassName="text-sm" />
              </SponsorLink>
            </li>
          ))}
        </ul>
      )}
      {sponsors.some((s) => s.url) && <span className="text-xs text-muted">{t("hintWeb")}</span>}
    </section>
  );
}
