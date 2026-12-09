import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { GlowBackground } from "@/components/glow-background";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { PricingPlans } from "@/components/pricing/pricing-plans";
import { getCoreI18n, pageMetadata } from "@/lib/i18n-server";
import { formatEuros } from "@tournois/core";

export async function generateMetadata() {
  const [t, i18n] = await Promise.all([getTranslations("pricing"), getCoreI18n()]);
  const euros = (n: number) => formatEuros(i18n.locale, n);
  return pageMetadata("/tarifs", t("metaTitle"), t("metaDescription", { competition: euros(35), elite: euros(100), season: euros(300) }));
}

export default function TarifsPage() {
  const t = useTranslations("pricing");
  return (
    <>
      <div className="relative">
        <GlowBackground variant="section" />
        <SiteHeader />
        <main className="relative mx-auto max-w-6xl px-4 pt-10 pb-24 sm:px-6 sm:pt-16">
          <div className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-accent">{t("kicker")}</p>
            <h1 className="mt-2 font-display text-5xl leading-none break-words sm:text-6xl">{t("title")}</h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-muted">{t("intro")}</p>
          </div>
          <PricingPlans />
          <p className="mt-8 text-sm text-muted">{t("footnote")}</p>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
