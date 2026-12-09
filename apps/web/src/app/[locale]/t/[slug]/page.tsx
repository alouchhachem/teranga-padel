import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { formatDateRange, nowLocal, publicTournamentPath, siteUrl, sportLabel, themes } from "@tournois/core";
import { getPublicTournament, type PublicTournamentResult } from "@tournois/supabase";
import { LanguageSwitcher } from "@/components/language-switcher";
import { AccountLink, SignInLink } from "@/components/landing/account-link";
import { Logo } from "@/components/landing/logo";
import { PublicTournament } from "@/components/public/public-tournament";
import { Skeleton } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { SITE_URL, getCoreI18n, pageMetadata } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

async function load(slug: string): Promise<PublicTournamentResult | null> {
  try {
    return await getPublicTournament(await createClient(), slug);
  } catch {
    return null;
  }
}

/** Titre, description et Open Graph (nom, dates, lieu, affiche ou image générée) ; adresses dans chaque langue (hreflang). */
export async function generateMetadata({ params }: PageProps<"/[locale]/t/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  // Lecture au moment de la requête (session du visiteur : aperçu d'un brouillon pour les membres).
  await connection();
  const [result, t, i18n] = await Promise.all([load(slug), getTranslations("publicPage"), getCoreI18n()]);
  if (result?.status !== "ok") {
    return { title: t(result?.status === "unpublished" ? "unpublishedTitle" : "notFoundTitle"), robots: { index: false, follow: false } };
  }
  const { board, venue, city, visibility, preview, page, media } = result.data;
  const title = board.tournament.name;
  // Résumé toujours présent dans l'aperçu des liens partagés : sport, lieu, dates.
  const summary = t("metaDescription", {
    sport: sportLabel(i18n, board.tournament.sport),
    venue,
    city,
    dates: formatDateRange(i18n, board.tournament.startsOn, board.tournament.endsOn, true, true),
  });
  const description = page.description ? `${page.description.split("\n")[0].slice(0, 160)} · ${summary}` : summary;
  const base = await pageMetadata(publicTournamentPath(slug), title, description);
  // Aperçu du lien partagé : l'affiche du tournoi, sinon une image générée (logo, nom, lieu, dates).
  const tm = await getTranslations("tournamentMedia");
  const image = media.poster
    ? { url: media.poster.url, width: media.poster.width, height: media.poster.height, alt: tm("posterAlt", { tournament: title }) }
    : { url: siteUrl(SITE_URL, `/api/apercu/${encodeURIComponent(result.data.publicSlug)}?langue=${i18n.locale}`), width: 1200, height: 630, alt: title };
  return {
    ...base,
    // Tournoi privé ou aperçu : ouvert par son lien, jamais indexé.
    robots: visibility === "private" || preview ? { index: false, follow: false } : undefined,
    openGraph: {
      type: "website",
      siteName: "Teranga Padel",
      title: `${title} · ${city}`,
      description: summary,
      url: siteUrl(SITE_URL, publicTournamentPath(slug)),
      locale: i18n.locale,
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

/**
 * Page publique d'un tournoi (lot 6) : `/t/<slug>`, ouverte sans compte dès que le tournoi est publié
 * (public, ou privé ouvert par son lien) ; brouillon → « pas encore disponible » (les membres en voient
 * l'aperçu). C'est la page du QR code de l'écran TV et du lien des visuels partagés.
 */
export default function PublicTournamentPage({ params, searchParams }: PageProps<"/[locale]/t/[slug]">) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 flex-col">
          <Skeleton className="m-4 h-48 sm:mx-8 lg:mx-16" />
          <Skeleton className="mx-4 h-96 sm:mx-8 lg:mx-16" />
        </div>
      }
    >
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function TopBar() {
  return (
    <div className="border-b border-line-subtle">
      <div className="mx-auto flex h-[72px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-8 lg:px-16">
        <Logo />
        <span className="flex items-center gap-2">
          <LanguageSwitcher compact />
          <DiscoverLink />
          <Suspense fallback={<SignInLink />}>
            <AccountLink />
          </Suspense>
        </span>
      </div>
    </div>
  );
}

async function DiscoverLink() {
  const t = await getTranslations("publicPage");
  return (
    <Link href="/decouvrir" className="hidden h-10 items-center rounded-full border border-line px-4 text-sm whitespace-nowrap transition hover:bg-foreground/5 md:flex">
      {t("discover")}
    </Link>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  // `?onglet=pronostics` / `?onglet=photos` : retour sur l'onglet après la connexion (ou lien des réglages, e-mail).
  const onglet = (await searchParams).onglet;
  const initialTab = onglet === "pronostics" ? "predictions" : onglet === "photos" ? "photos" : null;
  await connection();
  const [result, t] = await Promise.all([load(slug), getTranslations("publicPage")]);
  if (result?.status !== "ok") {
    const unpublished = result?.status === "unpublished";
    return (
      <div className="flex flex-1 flex-col">
        <TopBar />
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
          <h1 className="font-display text-3xl">{t(result === null ? "loadFailed" : unpublished ? "unpublishedTitle" : "notFoundTitle")}</h1>
          {result !== null && <p className="text-muted">{t(unpublished ? "unpublishedText" : "notFoundText")}</p>}
          <Link href="/decouvrir" className="mt-3 font-semibold text-accent hover:underline">
            {t("discover")} →
          </Link>
        </main>
      </div>
    );
  }
  const theme = result.data.page.theme;
  const imposed = theme === "visitor" ? null : theme;
  return (
    <div data-theme={imposed ?? undefined} className="flex flex-1 flex-col bg-background text-foreground">
      {/* Couleurs imposées par l'organisateur : aussi pour le fond hors de la page (défilement élastique). */}
      {imposed && <style>{`html,body{background:${themes[imposed].colors.background}}`}</style>}
      <TopBar />
      <PublicTournament key={result.data.userId ?? "visiteur"} slug={slug} initial={result.data} initialTab={initialTab} today={nowLocal().day} shareUrl={siteUrl(SITE_URL, publicTournamentPath(result.data.publicSlug))} />
    </div>
  );
}
