import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { BRAND_NAME } from "@tournois/core";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemePicker } from "@/components/theme-picker";
import { Link } from "@/i18n/navigation";
import { pageMetadata } from "@/lib/i18n-server";

export async function generateMetadata() {
  const t = await getTranslations("appearance");
  return pageMetadata("/apparence", t("title"));
}

/** Langue et thème du site (même contenu que l'écran « Apparence et langue » de l'application). */
export default function AppearancePage() {
  const t = useTranslations("appearance");
  const common = useTranslations("common");
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8 sm:py-14">
      <div className="mb-8 flex items-center gap-3.5">
        <Link
          href="/"
          aria-label={common("backHome")}
          className="grid size-11 shrink-0 place-items-center rounded-full border border-line transition hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="font-display text-[28px] leading-tight">{t("title")}</h1>
      </div>

      <section className="mb-8 flex flex-col gap-3" aria-labelledby="langue">
        <h2 id="langue" className="text-[13px] font-semibold tracking-[1px] text-muted uppercase">
          {t("languageLegend")}
        </h2>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-card p-[18px]">
          <p className="min-w-0 flex-1 text-[13px] text-muted">{t("languageHint")}</p>
          <LanguageSwitcher />
        </div>
      </section>

      <ThemePicker />

      <div className="mt-6 flex items-center justify-between rounded-[18px] bg-card p-[18px]" aria-label={t("previewLabel")}>
        <p className="font-display text-2xl">
          {BRAND_NAME.start}
          <span className="text-accent">{BRAND_NAME.end}</span>
        </p>
        <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold tracking-[1px] text-on-accent uppercase">{t("preview")}</span>
      </div>

      <p className="mt-4 text-center text-[13px] text-muted">{t("note")}</p>
    </main>
  );
}
