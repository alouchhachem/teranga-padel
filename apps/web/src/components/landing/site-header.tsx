import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Link } from "@/i18n/navigation";
import { AccountLink, SignInLink } from "./account-link";
import { Logo } from "./logo";

const NAV = [
  { href: "/#fonctionnalites", key: "features" },
  { href: "/#sports", key: "sports" },
  { href: "/#application", key: "app" },
  { href: "/tarifs", key: "pricing" },
] as const;

export function SiteHeader() {
  const t = useTranslations("vitrine.header");
  return (
    <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:gap-6 sm:px-6">
      <Logo />
      <nav className="hidden items-center gap-7 text-sm text-muted lg:flex" aria-label={t("navLabel")}>
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} className="whitespace-nowrap transition hover:text-foreground">
            {t(item.key)}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-2">
        <LanguageSwitcher compact />
        <Link
          href="/decouvrir"
          className="hidden rounded-full border border-line px-4 py-2 text-sm whitespace-nowrap transition hover:bg-foreground/5 md:block"
        >
          {t("browse")}
        </Link>
        {/* Partie dynamique (session) isolée : le reste de la vitrine est prérendu. */}
        <Suspense fallback={<SignInLink />}>
          <AccountLink />
        </Suspense>
      </div>
    </header>
  );
}
