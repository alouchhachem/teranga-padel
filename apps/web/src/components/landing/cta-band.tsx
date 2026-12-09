import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export function CtaBand() {
  const t = useTranslations("vitrine.cta");
  return (
    <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <div className="rounded-[2rem] bg-accent px-6 py-14 text-on-accent sm:px-12">
        <h2 className="max-w-2xl font-display text-4xl leading-[1.05] sm:text-5xl">{t("title")}</h2>
        <p className="mt-3 max-w-xl text-on-accent/80">{t("text")}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/connexion" className="flex min-h-14 items-center justify-center rounded-full bg-on-accent px-8 py-2 text-center font-display uppercase tracking-wider text-accent transition hover:opacity-90">
            {t("create")}
          </Link>
          <Link href="/tarifs" className="flex min-h-14 items-center justify-center rounded-full border border-on-accent/40 px-8 py-2 text-center font-display uppercase tracking-wider transition hover:bg-on-accent/10">
            {t("pricing")}
          </Link>
        </div>
      </div>
    </section>
  );
}
