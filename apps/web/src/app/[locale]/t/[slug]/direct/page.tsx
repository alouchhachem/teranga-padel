import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { matchSides, publicTournamentPath, themes } from "@tournois/core";
import { getPublicTournament, type PublicTournamentResult } from "@tournois/supabase";
import { LiveMatchPage } from "@/components/live/live-match-page";
import { Skeleton } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { getCoreI18n, pageMetadata } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

async function load(slug: string): Promise<PublicTournamentResult | null> {
  try {
    return await getPublicTournament(await createClient(), slug);
  } catch {
    return null;
  }
}

const asMatch = (value: string | string[] | undefined) => (typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value) ? value : null);

export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]/t/[slug]/direct">): Promise<Metadata> {
  const { slug } = await params;
  const matchId = asMatch((await searchParams).match);
  await connection();
  const [result, t, i18n] = await Promise.all([load(slug), getTranslations("live"), getCoreI18n()]);
  if (result?.status !== "ok") return { title: t("title"), robots: { index: false, follow: false } };
  const { board, visibility } = result.data;
  const match = board.matches.find((m) => m.id === matchId);
  const sides = match ? matchSides(i18n, board, match) : null;
  const name = sides ? `${sides.a.text} – ${sides.b.text}` : board.tournament.name;
  const base = await pageMetadata(`${publicTournamentPath(slug)}/direct`, t("pageTitle", { match: name }), t("pageDescription", { match: name }));
  return { ...base, robots: visibility === "private" ? { index: false, follow: false } : undefined };
}

/**
 * Page publique du match en direct (lot 5, maquette Live-Public-Web) : `/t/<slug>/direct?match=<id>`,
 * ouverte sans compte comme la page du tournoi.
 */
export default function LiveDirectPage({ params, searchParams }: PageProps<"/[locale]/t/[slug]/direct">) {
  return (
    <Suspense fallback={<Skeleton className="m-6 h-[70dvh]" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const matchId = asMatch((await searchParams).match);
  await connection();
  const [result, t, tp] = await Promise.all([load(slug), getTranslations("live"), getTranslations("publicPage")]);
  if (result?.status !== "ok") {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
        <h1 className="font-display text-3xl">{tp(result === null ? "loadFailed" : result.status === "unpublished" ? "unpublishedTitle" : "notFoundTitle")}</h1>
        <Link href="/decouvrir" className="mt-3 font-semibold text-accent hover:underline">
          {tp("discover")} →
        </Link>
      </main>
    );
  }
  const theme = result.data.page.theme;
  const imposed = theme === "visitor" ? null : theme;
  return (
    <div data-theme={imposed ?? undefined} className="flex flex-1 flex-col bg-background text-foreground">
      {imposed && <style>{`html,body{background:${themes[imposed].colors.background}}`}</style>}
      <h1 className="sr-only">{t("pageTitle", { match: result.data.board.tournament.name })}</h1>
      <LiveMatchPage key={result.data.userId ?? "visiteur"} slug={slug} initial={result.data} initialMatchId={matchId} />
    </div>
  );
}
