import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { boardTeamName, canScore, liveConfig, matchSides, matchStage, matchTimeRange } from "@tournois/core";
import { LiveScoring } from "@/components/live/live-scoring";
import { LoadError, ScreenHeader, Skeleton, card } from "@/components/tournament/ui";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { loadBoard, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("live");
  return { title: t("scoringTitle") };
}

/** LIVE scoring d'un match par l'arbitre (organisateur, co-organisateurs, arbitres). */
export default function LiveScoringPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/matchs/[matchId]/live">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-5 py-6">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-40" />
          <Skeleton className="h-52" />
        </div>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string; matchId: string }> }) {
  const { id, matchId } = await params;
  const [{ data: t, error }, board, i18n, errorText, tr] = await Promise.all([loadTournament(id), loadBoard(id), getCoreI18n(), getErrorText(), getTranslations("live")]);
  if (error || !t || board.error || !board.data) {
    return (
      <div className="p-6">
        <LoadError message={errorText(error ?? board.error ?? "errors.data.tournamentNotFound")} />
      </div>
    );
  }
  const b = board.data;
  const match = b.matches.find((m) => m.id === matchId);
  if (!match) notFound();
  const back = `/mon-espace/tournois/${id}/matchs${match.day ? `?jour=${match.day}` : ""}`;
  const config = liveConfig(b, match);
  if (!t.myRole || !canScore(match) || !config) {
    const sides = matchSides(i18n, b, match);
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-5 py-6">
        <ScreenHeader href={back} icon="close" label={tr("quit")} kicker={`${sides.a.text} – ${sides.b.text}`} title={tr("title")} />
        <p className={`${card} p-4 text-sm text-muted`}>{t.myRole ? tr("notReady") : errorText("errors.sql.cannotScore")}</p>
      </div>
    );
  }
  const draw = b.draws.find((d) => d.id === match.drawId);
  const court = b.courts.find((c) => c.id === match.courtId)?.name;
  const time = matchTimeRange(b, match);
  const kicker = [court, draw?.name, matchStage(i18n, b, match), time ? tr("startsAt", { time: time.start }) : null].filter(Boolean).join(" · ");
  const published = t.status === "published" && !!t.draws.find((d) => d.id === match.drawId)?.teamsPublic;
  return (
    <LiveScoring
      tournamentId={id}
      matchId={matchId}
      sport={b.tournament.sport}
      config={config}
      names={{ a: boardTeamName(i18n, b, match.teamA), b: boardTeamName(i18n, b, match.teamB) }}
      kicker={kicker}
      backHref={back}
      finalHref={`/mon-espace/tournois/${id}/matchs/${matchId}?depuis=live`}
      publicHref={published && draw ? `/${i18n.locale === "fr" ? "" : `${i18n.locale}/`}t/${t.publicSlug}/direct?match=${matchId}` : null}
    />
  );
}
