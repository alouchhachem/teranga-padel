import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { drawValuesFrom } from "@tournois/core";
import { DrawForm } from "@/components/tournament/draw-form";
import { LoadError, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadDraw } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("editDraw") };
}

export default function EditDrawPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/tableaux/[drawId]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <EditDraw params={params} />
    </Suspense>
  );
}

async function EditDraw({ params }: { params: Promise<{ id: string; drawId: string }> }) {
  const { id, drawId } = await params;
  const [{ data: d, error }, errorText] = await Promise.all([loadDraw(drawId), getErrorText()]);
  if (error || !d) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.drawNotFound")} /></div>;
  if (d.tournament.id !== id) notFound();
  const t = d.tournament;
  const initial = drawValuesFrom(
    {
      name: d.name,
      kind: d.kind,
      startsOn: d.startsOn,
      endsOn: d.endsOn,
      teamCount: d.teamCount,
      poolCount: d.poolCount,
      qualifiedCount: d.qualifiedCount,
      pointsWin: d.pointsPerWin,
      pointsDraw: d.pointsPerDraw,
      pointsLoss: d.pointsPerLoss,
      matchMinutes: d.matchMinutes,
      marginMinutes: d.matchMarginMinutes,
      goldenPoint: d.goldenPoint,
      standing: d.standing,
      registrationLink: d.registrationLink,
      formats: d.formats,
    },
    t.sport,
  );
  return (
    <DrawForm
      tournament={{ id: t.id, name: t.name, sport: t.sport, startsOn: t.startsOn, endsOn: t.endsOn, courtCount: t.courtCount }}
      drawId={d.id}
      initial={initial}
      registeredTeams={d.registeredTeams}
    />
  );
}
