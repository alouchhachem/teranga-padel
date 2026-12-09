import { useTranslations } from "next-intl";
import { LEGAL_DOCS, LEGAL_INFO, LEGAL_PATHS, SPORT_IDS, sportLabel } from "@tournois/core";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Link } from "@/i18n/navigation";
import { useCoreI18n } from "@/lib/i18n";
import { Logo } from "./logo";

const FEATURE_LINKS = ["formats", "planning", "registration", "live", "referees"] as const;
const BRAND_LINKS = ["pricing", "help", "contact", "about"] as const;

export function SiteFooter() {
  const t = useTranslations("vitrine.footer");
  const legal = useTranslations("legal.links");
  const i18n = useCoreI18n();
  const columns = [
    { title: t("features"), links: FEATURE_LINKS.map((key) => ({ href: "#", label: t(`links.${key}`) })) },
    { title: t("sports"), links: SPORT_IDS.map((id) => ({ href: "#", label: sportLabel(i18n, id) })) },
    {
      title: "Teranga Padel",
      links: BRAND_LINKS.map((key) => ({
        href: key === "pricing" ? "/tarifs" : key === "contact" ? `mailto:${LEGAL_INFO.email}` : "#",
        label: t(`links.${key}`),
      })),
    },
  ];
  return (
    <footer className="border-t border-line bg-background-deep">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-4">
        <div className="flex flex-col items-start gap-3">
          <Logo />
          <p className="text-sm text-muted">{t("tagline")}</p>
          <LanguageSwitcher className="mt-2" />
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <p className="font-display text-sm">{col.title}</p>
            <ul className="mt-4 space-y-2 text-sm text-muted">
              {col.links.map((l) => (
                <li key={l.label}>
                  <Link href={l.href} className="hover:text-foreground">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto flex max-w-6xl flex-col gap-2 border-t border-line px-4 py-6 text-sm text-muted sm:flex-row sm:justify-between sm:px-6">
        <p>© {2026} Teranga Padel</p>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {LEGAL_DOCS.map((doc) => (
            <Link key={doc} href={LEGAL_PATHS[doc]} className="hover:text-foreground">
              {legal(doc)}
            </Link>
          ))}
          <Link href="/apparence" className="hover:text-foreground">
            {t("appearance")}
          </Link>
          {/* Personnes connectées : sans session, le proxy passe par la connexion puis revient ici. */}
          <Link href="/mon-espace/retours" className="hover:text-foreground">
            {t("feedback")}
          </Link>
        </div>
      </div>
    </footer>
  );
}
