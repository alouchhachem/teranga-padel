import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { defaultPlanningDay, nowLocal, roleAccess } from "@tournois/core";
import { MatchesDay } from "@/components/scores/matches-day";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadBoard, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("matches") };
}

/** Matchs & scores du tournoi : matchs du jour, filtres, saisie du score (lot 4). */
export default function MatchesPage({ params, searchParams }: PageProps<"/[locale]/mon-espace/tournois/[id]/matchs">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-14" />
          <Skeleton className="h-48" />
        </div>
      }
    >
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const [{ data: t, error }, board, errorText, tr] = await Promise.all([loadTournament(id), loadBoard(id), getErrorText(), getTranslations("scores.list")]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const base = `/mon-espace/tournois/${id}`;
  const days = t.days.map((d) => d.day);
  const asked = typeof query.jour === "string" && days.includes(query.jour) ? query.jour : null;
  const initialDay = asked ?? defaultPlanningDay(days, nowLocal().day);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 py-8 sm:px-8">
      <ScreenHeader href={roleAccess(t.myRole).fullMenu ? base : undefined} label={tr("back")} kicker={t.name} title={tr("title")} />
      <p className="-mt-2 text-sm text-muted">{tr("subtitle")}</p>
      {board.error || !board.data ? (
        <LoadError message={errorText(board.error ?? "errors.data.matchesUnavailable")} />
      ) : (
        <MatchesDay
          board={board.data}
          initialDay={initialDay}
          base={base}
          canEnterScores={!!t.myRole}
          canPlan={t.myRole === "organizer" || t.myRole === "co_organizer"}
          authors={board.data.authors}
        />
      )}
    </div>
  );
}
