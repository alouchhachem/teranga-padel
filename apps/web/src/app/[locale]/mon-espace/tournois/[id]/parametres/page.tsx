import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { PlayerScoringSwitch } from "@/components/scores/player-scoring-switch";
import { SettingsForm } from "@/components/tournament/settings-form";
import { DuplicateTournament } from "@/components/tournament/duplicate-tournament";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("settings") };
}

export default function SettingsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/parametres">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <Settings params={params} />
    </Suspense>
  );
}

async function Settings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText, tr] = await Promise.all([loadTournament(id), getErrorText(), getTranslations("tournament.settings")]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      {canEdit && <PlayerScoringSwitch tournamentId={t.id} value={t.playerScoreEntry} />}
      {canEdit ? <SettingsForm tournament={t} /> : <p className="text-sm text-muted">{tr("readOnly")}</p>}
      {canEdit && <DuplicateTournament tournament={{ id: t.id, name: t.name, startsOn: t.startsOn, endsOn: t.endsOn }} />}
    </div>
  );
}
