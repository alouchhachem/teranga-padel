import { useFormatter, useTranslations } from "next-intl";
import { SPORTS, sportLabel } from "@tournois/core";
import { ButtonLink } from "@/components/button-link";
import { useCoreI18n } from "@/lib/i18n";
import { SAMPLE_EVENTS } from "./sample-events";

function EventCard({ event }: { event: (typeof SAMPLE_EVENTS)[number] }) {
  const t = useTranslations("vitrine.samples");
  const format = useFormatter();
  const i18n = useCoreI18n();
  const date = format.dateTime(new Date(`${event.date}T12:00:00Z`), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return (
    <li className="flex w-72 shrink-0 items-center gap-4 rounded-2xl border border-line bg-background/60 p-3 backdrop-blur">
      <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-glow text-2xl" aria-hidden>
        {SPORTS[event.sport].icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted">{date}</p>
        <p className="truncate font-semibold">{t(event.id as "winterCup")}</p>
        <p className="text-xs text-muted">
          {sportLabel(i18n, event.sport)} · {event.place}
        </p>
      </div>
    </li>
  );
}

export function Hero() {
  const t = useTranslations("vitrine.hero");
  return (
    <section className="relative pb-20 pt-12 sm:pt-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h1 className="max-w-4xl font-display text-5xl leading-[0.95] break-words hyphens-auto sm:text-7xl">
          {t.rich("title", { accent: (chunks) => <span className="text-accent">{chunks}</span> })}
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-muted">{t("text")}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/connexion">{t("create")}</ButtonLink>
          <ButtonLink href="/decouvrir" variant="outline">
            {t("browse")}
          </ButtonLink>
        </div>
      </div>

      <div className="mt-16">
        <p className="mx-auto mb-4 max-w-6xl px-4 text-sm text-muted sm:px-6">{t("upcoming")}</p>
        <div className="marquee overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
          <ul className="marquee-track flex w-max gap-4">
            {[...SAMPLE_EVENTS, ...SAMPLE_EVENTS].map((event, i) => (
              <EventCard key={i} event={event} />
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
