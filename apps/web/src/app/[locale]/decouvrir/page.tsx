import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { SPORT_IDS, formatDateArrow, isSportId, nowLocal, sportLabel, type SportId } from "@tournois/core";
import { searchPublicTournaments, toDataError, type PublicTournamentSummary } from "@tournois/supabase";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { LoadError, Skeleton } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { getCoreI18n, pageMetadata } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("discover");
  return pageMetadata("/decouvrir", t("title"), t("intro"));
}

/**
 * Découvrir les tournois (lot 6) : les tournois publiés et publics, en cours et à venir d'abord, avec une
 * recherche (nom, club, ville) et un filtre par sport. Les tournois privés et les brouillons n'y sont jamais.
 */
export default function DiscoverPage({ searchParams }: PageProps<"/[locale]/decouvrir">) {
  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-4 pb-16 sm:px-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

async function Results({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  await connection();
  const q = typeof query.q === "string" ? query.q.slice(0, 80) : "";
  const sport: SportId | null = isSportId(query.sport) ? query.sport : null;
  const [t, tSearch, i18n, supabase] = await Promise.all([getTranslations("discover"), getTranslations("mobile.search"), getCoreI18n(), createClient()]);
  let list: PublicTournamentSummary[] = [];
  let error: string | null = null;
  try {
    list = await searchPublicTournaments(supabase, { query: q, sport, limit: 60 });
  } catch (e) {
    error = toDataError(e).message;
  }
  const today = nowLocal().day;
  const current = list.filter((x) => x.endsOn >= today);
  const past = list.filter((x) => x.endsOn < today);
  const chip = (on: boolean) =>
    `flex min-h-10 items-center rounded-full border px-4 text-[13px] font-semibold whitespace-nowrap transition ${on ? "border-accent bg-accent text-on-accent" : "border-field bg-card hover:bg-foreground/5"}`;
  const sportHref = (id: SportId | null) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (id) params.set("sport", id);
    const s = params.toString();
    return `/decouvrir${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-[32px] leading-[1.05] sm:text-5xl">{t("title")}</h1>
        <p className="max-w-2xl text-muted">{t("intro")}</p>
      </div>
      <form role="search" className="flex gap-2" action="">
        {sport && <input type="hidden" name="sport" value={sport} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          aria-label={tSearch("label")}
          placeholder={tSearch("placeholder")}
          className="h-12 min-w-0 grow rounded-full border-2 border-accent bg-card px-5 text-[15px] outline-none placeholder:text-placeholder"
        />
        <button type="submit" className="h-12 shrink-0 rounded-full bg-accent px-5 font-semibold text-on-accent hover:brightness-110">
          {t("search")}
        </button>
      </form>
      <nav aria-label={tSearch("filter")} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href={sportHref(null)} aria-current={sport === null ? "page" : undefined} className={chip(sport === null)}>
          {tSearch("allSports")}
        </Link>
        {SPORT_IDS.map((id) => (
          <Link key={id} href={sportHref(id)} aria-current={sport === id ? "page" : undefined} className={chip(sport === id)}>
            {sportLabel(i18n, id)}
          </Link>
        ))}
      </nav>
      {error ? (
        <LoadError message={error} />
      ) : list.length === 0 ? (
        <p className="rounded-[18px] bg-card p-5 text-[15px] text-muted">{q || sport ? t("empty") : tSearch("emptyText")}</p>
      ) : (
        <>
          {current.length > 0 && <TournamentGrid title={t("current")} list={current} />}
          {past.length > 0 && <TournamentGrid title={t("past")} list={past} />}
        </>
      )}
      <p className="text-center text-[13px] text-muted">{tSearch("note")}</p>
    </>
  );
}

async function TournamentGrid({ title, list }: { title: string; list: PublicTournamentSummary[] }) {
  const [t, i18n] = await Promise.all([getTranslations("discover"), getCoreI18n()]);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-xl">{title}</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((x) => (
          <li key={x.id}>
            <Link href={`/t/${x.publicSlug}`} className="flex h-full flex-col gap-1.5 rounded-[18px] bg-card p-4 transition hover:ring-2 hover:ring-accent/40">
              <span className="flex flex-wrap items-center gap-2">
                {x.liveCount > 0 && (
                  <span className="flex items-center gap-1.5 rounded-full bg-live/15 px-2.5 py-1 text-xs font-semibold text-live">
                    <span aria-hidden className="size-1.5 rounded-full bg-live" />
                    {t("live", { count: x.liveCount })}
                  </span>
                )}
                {x.following && <span className="rounded-full bg-glow px-2.5 py-1 text-xs font-semibold text-accent">{t("followed")}</span>}
              </span>
              <span className="font-display text-lg leading-tight break-words">{x.name}</span>
              <span className="text-sm text-muted">
                {sportLabel(i18n, x.sport)} · {x.city} · {formatDateArrow(i18n.locale, x.startsOn, x.endsOn)}
              </span>
              <span className="text-[13px] text-muted">{x.venue}</span>
              <span className="mt-auto pt-1 text-sm font-semibold text-accent">{t("open")} →</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
