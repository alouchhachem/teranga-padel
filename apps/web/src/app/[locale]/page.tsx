import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AccountDeletedNotice } from "@/components/account/account-deleted-notice";
import { GlowBackground } from "@/components/glow-background";
import { AppShowcase } from "@/components/landing/app-showcase";
import { Audiences } from "@/components/landing/audiences";
import { BracketDemo } from "@/components/landing/bracket-demo";
import { CtaBand } from "@/components/landing/cta-band";
import { Features } from "@/components/landing/features";
import { Hero } from "@/components/landing/hero";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { SportsGrid } from "@/components/landing/sports-grid";
import { pageMetadata } from "@/lib/i18n-server";

export async function generateMetadata() {
  const t = await getTranslations("meta");
  const metadata = await pageMetadata("/", t("homeTitle"), t("description"));
  return { ...metadata, title: { absolute: t("homeTitle") } };
}

/** Page d'accueil du site (vitrine). */
export default function HomePage() {
  return (
    <>
      <Suspense fallback={null}>
        <AccountDeletedNotice />
      </Suspense>
      <div className="relative">
        <GlowBackground variant="section" />
        <SiteHeader />
        <Hero />
      </div>
      <main>
        <Audiences />
        <Features />
        <BracketDemo />
        <SportsGrid />
        <AppShowcase />
        <CtaBand />
      </main>
      <SiteFooter />
    </>
  );
}
