import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { drawKindLabel, participantCount } from "@tournois/core";
import { PoolGenerator } from "@/components/tournament/pool-generator";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { loadDraw, loadDrawGeneration, loadDrawTeams, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("drawPools") };
}

/** Génération des poules (maquette Poules-Generation), puis poules enregistrées. */
export default function DrawPoolsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/tableaux/[drawId]/poules">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-36" />
          <Skeleton className="h-72" />
        </div>
      }
    >
      <DrawPools params={params} />
    </Suspense>
  );
}

async function DrawPools({ params }: { params: Promise<{ id: string; drawId: string }> }) {
  const { id, drawId } = await params;
  const [{ data: d, error }, { data: t }, i18n, errorText, tr] = await Promise.all([
    loadDraw(drawId),
    loadTournament(id),
    getCoreI18n(),
    getErrorText(),
    getTranslations("pools.page"),
  ]);
  if (error || !d) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.drawNotFound")} /></div>;
  if (d.tournament.id !== id) notFound();
  const [teams, generation] = await Promise.all([loadDrawTeams(drawId, d.kind), loadDrawGeneration(drawId)]);
  const canEdit = t?.myRole === "organizer" || t?.myRole === "co_organizer";
  const base = `/mon-espace/tournois/${id}/tableaux/${drawId}`;
  const kind = d.kind === "team" ? "" : ` · ${drawKindLabel(i18n, d.kind, "short")}`;
  const generated = (generation.data?.pools.length ?? 0) > 0;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3.5 px-5 py-8 sm:px-8">
      <ScreenHeader
        href={`${base}/equipes`}
        label={tr("back")}
        kicker={`${d.name}${kind} · ${participantCount(i18n, d.kind, d.registeredTeams)} · ${tr("poolCount", { count: d.poolCount })}`}
        title={generated ? tr("titleGenerated") : tr("titleGenerate")}
      />
      {teams.error || generation.error || !teams.data || !generation.data ? (
        <LoadError message={errorText(teams.error ?? generation.error ?? "errors.data.poolsUnavailable")} />
      ) : (
        <PoolGenerator
          draw={{ id: d.id, kind: d.kind, poolCount: d.poolCount, qualifiedCount: d.qualifiedCount, consolation: d.consolation }}
          teams={teams.data}
          generation={generation.data}
          canEdit={canEdit}
          matchesHref={`${base}/matchs`}
          teamsHref={`${base}/equipes`}
        />
      )}
    </div>
  );
}
