import { useTranslations } from "next-intl";
import Image from "next/image";

export function AppShowcase() {
  const t = useTranslations("vitrine.app");
  return (
    <section id="application" className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <div className="grid items-center gap-12 overflow-hidden rounded-[2rem] border border-line bg-background-deep/60 px-6 pt-12 sm:px-12 lg:grid-cols-2 lg:pt-0">
        <div className="lg:py-16">
          <h2 className="font-display text-4xl leading-[1.05] sm:text-5xl">
            {t.rich("title", { accent: (chunks) => <span className="text-accent">{chunks}</span> })}
          </h2>
          <p className="mt-4 text-muted">{t("text")}</p>
          <div className="mt-6 flex flex-wrap gap-3 text-sm">
            <span className="rounded-full border border-line px-4 py-2">{t("appStore")}</span>
            <span className="rounded-full border border-line px-4 py-2">{t("googlePlay")}</span>
          </div>
        </div>
        <div className="flex justify-center lg:pt-12">
          <div className="w-64 translate-y-6 rounded-t-[2.5rem] border-8 border-b-0 border-foreground/15 bg-background-deep p-0 shadow-2xl">
            <Image src="/images/app-accueil.png" alt={t("screenshotAlt")} width={390} height={760} className="rounded-t-[2rem]" />
          </div>
        </div>
      </div>
    </section>
  );
}
