import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { boardTeamName, canScore, formatDateLong, liveConfig, liveCurrentScore, liveState, matchFormat, matchStage, matchTimeRange, type MatchScore } from "@tournois/core";
import { getLiveScores } from "@tournois/supabase";
import { MatchScorePanel } from "@/components/scores/match-score-panel";
import { ShareLink, shareHref } from "@/components/share/share-link";
import { LoadError, ScreenHeader, Skeleton, card } from "@/components/tournament/ui";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";
import { loadBoard, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("scores.page");
  return { title: t("title") };
}

/** Score final d'un match (maquette Score-Final) : saisie, correction, forfait / abandon. */
export default function MatchScorePage({ params, searchParams }: PageProps<"/[locale]/mon-espace/tournois/[id]/matchs/[matchId]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-72" />
        </div>
      }
    >
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; matchId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id, matchId } = await params;
  const query = await searchParams;
  const [{ data: t, error }, board, i18n, errorText, tr, tShare] = await Promise.all([
    loadTournament(id),
    loadBoard(id),
    getCoreI18n(),
    getErrorText(),
    getTranslations("scores.page"),
    getTranslations("share"),
  ]);
  if (error || !t || board.error || !board.data) {
    return <div className="p-6"><LoadError message={errorText(error ?? board.error ?? "errors.data.tournamentNotFound")} /></div>;
  }
  const b = board.data;
  const match = b.matches.find((m) => m.id === matchId);
  if (!match) notFound();
  const draw = b.draws.find((d) => d.id === match.drawId);
  const format = matchFormat(b, match);
  const court = b.courts.find((c) => c.id === match.courtId)?.name;
  const time = matchTimeRange(b, match);
  const back = `/mon-espace/tournois/${id}/matchs${match.day ? `?jour=${match.day}` : ""}`;
  const kicker = [court, draw?.name, matchStage(i18n, b, match)].filter(Boolean).join(" · ");
  // Depuis le LIVE (« Terminer le match ») : score en cours pré-rempli (abandon, match arrêté…).
  let fromLive: MatchScore | null = null;
  const config = liveConfig(b, match);
  if (query.depuis === "live" && match.status !== "finished" && config) {
    const live = await getLiveScores(await createClient(), id, match.id).catch(() => null);
    const snapshot = live?.live[match.id];
    if (snapshot) fromLive = liveCurrentScore(liveState(config, snapshot.events));
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-5 py-8 sm:px-8">
      <ScreenHeader href={back} label={tr("back")} kicker={kicker} title={tr("title")} />
      <p className="-mt-2 text-sm text-muted">
        {match.day && time ? tr("when", { date: formatDateLong(i18n.locale, match.day), start: time.start }) : tr("unscheduled")} · {tr("number", { number: match.number })}
      </p>
      {match.status === "finished" && canScore(match) && (
        <ShareLink className="self-start" href={shareHref(id, { match: match.id }, `/mon-espace/tournois/${id}/matchs/${match.id}`)} label={tShare("openResult")} />
      )}
      {!canScore(match) || !format ? (
        <p className={`${card} p-4 text-sm text-muted`}>{tr("teamsUnknown")}</p>
      ) : (
        <MatchScorePanel
          matchId={match.id}
          format={format}
          sport={b.tournament.sport}
          knockout={match.phase !== "poules"}
          teamA={{ id: match.teamA!, name: boardTeamName(i18n, b, match.teamA) }}
          teamB={{ id: match.teamB!, name: boardTeamName(i18n, b, match.teamB) }}
          status={match.status}
          initial={match.status === "finished" ? { score: match.score, finish: match.finish, winner: match.winner } : fromLive ? { score: fromLive, finish: "played", winner: null } : null}
          initialFinish={query.fin === "walkover" ? "walkover" : null}
          report={match.report}
          backHref={back}
        />
      )}
    </div>
  );
}
