import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { publicTournamentPath } from "@tournois/core";
import { localizedPath, type Locale } from "@tournois/i18n";
import { NO_PREDICTIONS, getPredictions } from "@tournois/supabase";
import { PredictionSettingsForm } from "@/components/public/prediction-settings-form";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("predictions") };
}

/** Réglages « Pronostics » (maquette Prono-Reglages) : organisateur et co-organisateurs. */
export default function PredictionSettingsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/pronostics">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText, tr, locale] = await Promise.all([loadTournament(id), getErrorText(), getTranslations("predictionSettings"), getLocale()]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  // État et nombre de pronostiqueurs des tableaux déjà ouverts (lecture des membres, même en brouillon).
  const predictions = await getPredictions(await createClient(), t.publicSlug).catch(() => NO_PREDICTIONS);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      <PredictionSettingsForm
        tournamentId={t.id}
        initial={t.predictions}
        draws={t.draws.map((d) => ({ id: d.id, name: d.name, teamsPublic: d.teamsPublic }))}
        status={Object.fromEntries(predictions.draws.map((d) => [d.drawId, { state: d.state, participants: d.participants }]))}
        publicPath={`${localizedPath(locale as Locale, publicTournamentPath(t.publicSlug))}?onglet=pronostics`}
        canEdit={canEdit}
      />
    </div>
  );
}
