import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { getSponsorSettings, toDataError } from "@tournois/supabase";
import { SponsorsSettings } from "@/components/sponsors/sponsors-settings";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("sponsors") };
}

/** Réglages « Sponsors » (maquette Sponsors-Reglages) : organisateur et co-organisateurs, lecture seule sinon. */
export default function SponsorsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/sponsors">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  const [{ data: t, error }, errorText, tr] = await Promise.all([loadTournament(id), getErrorText(), getTranslations("sponsors")]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  let settings;
  try {
    settings = await getSponsorSettings(await createClient(), t.id);
  } catch (e) {
    return <div className="p-6"><LoadError message={errorText(toDataError(e).message)} /></div>;
  }
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      <SponsorsSettings tournamentId={t.id} initial={settings} canEdit={canEdit} />
    </div>
  );
}
