import { useTranslations } from "next-intl";
import { SPORTS, SPORT_IDS, sportLabel } from "@tournois/core";
import { useCoreI18n } from "@/lib/i18n";

export function SportsGrid() {
  const t = useTranslations("vitrine.sports");
  const i18n = useCoreI18n();
  return (
    <section id="sports" className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
      <h2 className="font-display text-4xl sm:text-5xl">{t("title")}</h2>
      <p className="mt-4 max-w-2xl text-muted">{t("text")}</p>
      <ul className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {SPORT_IDS.map((id) => (
          <li key={id} className="flex items-center gap-3 rounded-2xl border border-line px-5 py-4 transition hover:border-accent">
            <span className="text-2xl" aria-hidden>
              {SPORTS[id].icon}
            </span>
            <span className="font-semibold">{sportLabel(i18n, id)}</span>
          </li>
        ))}
        <li className="flex items-center rounded-2xl border border-dashed border-line px-5 py-4 text-muted">{t("more")}</li>
      </ul>
    </section>
  );
}
