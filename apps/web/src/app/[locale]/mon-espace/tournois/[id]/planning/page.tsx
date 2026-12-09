import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { defaultPlanningDay, nowLocal } from "@tournois/core";
import { PlanningBoard } from "@/components/planning/planning-board";
import { LoadError, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadBoard, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("planning") };
}

/** Planning du tournoi (lot 3) : frise par terrain, placement manuel et automatique, retard. */
export default function PlanningPage({ params, searchParams }: PageProps<"/[locale]/mon-espace/tournois/[id]/planning">) {
  return (
    <Suspense
      fallback={
        <div className="flex w-full flex-col gap-4 px-5 py-8 lg:px-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-[480px]" />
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
  const [{ data: t, error }, board, errorText, tr] = await Promise.all([loadTournament(id), loadBoard(id), getErrorText(), getTranslations("planning")]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const days = t.days.map((d) => d.day);
  const focus = typeof query.match === "string" ? query.match : null;
  const focusDay = focus ? board.data?.matches.find((m) => m.id === focus)?.day : null;
  const asked = typeof query.jour === "string" && days.includes(query.jour) ? query.jour : null;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  return (
    <div className="flex w-full min-w-0 flex-col gap-3.5 px-5 py-6 lg:px-8">
      <div className="flex flex-col">
        <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{t.name}</span>
        <h1 className="font-display text-[34px] leading-tight">{tr("title")}</h1>
        <span className="text-sm text-muted">{canEdit ? tr("subtitle") : tr("readOnly")}</span>
      </div>
      {board.error || !board.data ? (
        <LoadError message={errorText(board.error ?? "errors.data.matchesUnavailable")} />
      ) : (
        <PlanningBoard board={board.data} initialDay={focusDay ?? asked ?? defaultPlanningDay(days, nowLocal().day)} canEdit={canEdit} canStart={!!t.myRole} focusMatch={focus} />
      )}
    </div>
  );
}
