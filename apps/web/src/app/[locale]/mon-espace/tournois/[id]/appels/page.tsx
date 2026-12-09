import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { roleAccess } from "@tournois/core";
import { CallsSettings } from "@/components/calls/calls-settings";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("calls.settings");
  return { title: t("metaTitle") };
}

/** Réglages « Appels et annonces » (lot 9) : organisateur et co-organisateurs. */
export default function CallsSettingsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/appels">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText, tr] = await Promise.all([loadTournament(id), getErrorText(), getTranslations("calls.settings")]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  if (!roleAccess(t.myRole).manage) return <div className="p-6"><LoadError message={errorText("errors.sql.announcementForbidden")} /></div>;
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      <CallsSettings tournamentId={t.id} draws={t.draws.map((d) => ({ id: d.id, name: d.name }))} />
    </div>
  );
}
