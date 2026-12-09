import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { initialDrawValues } from "@tournois/core";
import { DrawForm } from "@/components/tournament/draw-form";
import { LoadError, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("newDraw") };
}

export default function NewDrawPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/tableaux/nouveau">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <NewDraw params={params} />
    </Suspense>
  );
}

async function NewDraw({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText] = await Promise.all([loadTournament(id), getErrorText()]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const tournament = { id: t.id, name: t.name, sport: t.sport, startsOn: t.startsOn, endsOn: t.endsOn, courtCount: t.courts.length };
  return <DrawForm tournament={tournament} drawId={null} initial={initialDrawValues(tournament)} />;
}
