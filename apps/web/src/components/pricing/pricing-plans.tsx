import { useTranslations } from "next-intl";
import { formatPlanPrice, planText, plansFor, type CoreI18n, type Plan } from "@tournois/core";
import { Link } from "@/i18n/navigation";
import { useCoreI18n } from "@/lib/i18n";

const CONTACT_EMAIL = "contact@tournaone.com";

function planHref(plan: Plan, mailSubject: string) {
  if (plan.price === null) return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(mailSubject)}`;
  return plan.price === 0 ? "/inscription" : `/inscription?offre=${plan.id}`;
}

/** Hauteur de chaque marche (grand écran) : la plus haute au centre. */
const STEP_HEIGHT: Record<string, string> = {
  decouverte: "lg:h-48",
  competition: "lg:h-72",
  elite: "lg:h-60",
};

function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-0.5 shrink-0 text-accent">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function PodiumStep({ plan, i18n }: { plan: Plan; i18n: CoreI18n }) {
  const t = useTranslations("pricing");
  const text = planText(i18n, plan);
  const top = plan.highlighted;
  return (
    <article className="flex flex-col">
      <div
        className={`flex grow flex-col gap-3 rounded-t-3xl bg-card p-6 lg:mx-3 ${
          top ? "border-2 border-b-0 border-accent" : "border border-b-0 border-line-subtle"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <h2 className="font-display text-2xl">{text.name}</h2>
          <span
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${top ? "bg-accent text-on-accent" : "bg-background text-muted"}`}
          >
            {text.tag}
          </span>
        </div>
        <p className="text-muted lg:min-h-12">{text.description}</p>
        <p className="text-sm font-semibold text-muted">{text.featuresTitle}</p>
        <ul className="flex flex-col gap-2">
          {text.features.map((f) => (
            <li key={f.label} className="flex gap-2" title={f.detail}>
              <Check />
              <span>{f.label}</span>
            </li>
          ))}
        </ul>
      </div>
      <div
        className={`flex flex-col items-center justify-center gap-1 rounded-t-2xl px-4 py-8 text-center lg:py-0 ${STEP_HEIGHT[plan.id] ?? ""} ${
          top ? "bg-accent text-on-accent" : plan.id === "elite" ? "bg-glow" : "bg-glow/55"
        }`}
      >
        <p className="font-display text-5xl leading-none sm:text-6xl">{formatPlanPrice(i18n, plan)}</p>
        <p className="text-sm opacity-80">{t("perTournament")}</p>
        <Link
          href={planHref(plan, t("mailSubject", { plan: text.name }))}
          className={`mt-3 rounded-full px-7 py-3 font-display text-sm uppercase tracking-wider transition hover:opacity-90 ${
            top ? "bg-on-accent text-accent" : "bg-foreground text-background"
          }`}
        >
          {text.cta}
        </Link>
      </div>
    </article>
  );
}

/** Podium des offres par tournoi, pass saison et offre fédération. */
export function PricingPlans() {
  const t = useTranslations("pricing");
  const i18n = useCoreI18n();
  const [season, federation] = plansFor("year");
  const seasonText = season ? planText(i18n, season) : null;
  const federationText = federation ? planText(i18n, federation) : null;
  return (
    <>
      <div className="mt-12">
        <div className="grid items-end gap-6 lg:grid-cols-[1fr_1.1fr_1fr] lg:gap-0">
          {plansFor("event").map((plan) => (
            <PodiumStep key={plan.id} plan={plan} i18n={i18n} />
          ))}
        </div>
        <div className="hidden h-3.5 rounded-b-lg bg-foreground lg:block" aria-hidden />
      </div>

      {season && seasonText ? (
        <section className="mt-14 flex flex-col gap-8 rounded-[1.75rem] bg-foreground p-8 text-background sm:p-10 lg:flex-row lg:items-center">
          <div className="flex flex-1 flex-col gap-3">
            <span className="self-start rounded-lg bg-accent px-3 py-1 text-sm font-semibold uppercase tracking-wide text-on-accent">
              {seasonText.tag}
            </span>
            <h2 className="font-display text-3xl sm:text-4xl">{t("seasonTitle")}</h2>
            <p className="max-w-2xl text-background/75">{seasonText.description}</p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {seasonText.features.map((f) => (
                <li key={f.label} title={f.detail} className="rounded-full bg-background/10 px-3 py-1 text-sm">
                  {f.label}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col items-start gap-4 lg:items-end">
            <p className="font-display text-6xl leading-none whitespace-nowrap">
              {formatPlanPrice(i18n, season)}
              <span className="text-xl text-background/70"> {t("perYear")}</span>
            </p>
            <Link
              href={planHref(season, t("mailSubject", { plan: seasonText.name }))}
              className="rounded-full bg-background px-8 py-4 text-center font-display text-sm uppercase tracking-wider text-foreground transition hover:opacity-90"
            >
              {seasonText.cta}
            </Link>
          </div>
        </section>
      ) : null}

      {federation && federationText ? (
        <p className="mt-6 text-muted">
          {t.rich("federation", {
            link: (chunks) => (
              <Link href={planHref(federation, t("mailSubject", { plan: federationText.name }))} className="font-semibold text-accent hover:underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      ) : null}
    </>
  );
}
