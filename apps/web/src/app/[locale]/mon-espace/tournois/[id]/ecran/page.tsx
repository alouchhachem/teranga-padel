import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { displayPath, displayableUrl, siteUrl } from "@tournois/core";
import { localizedPath, type Locale } from "@tournois/i18n";
import { DisplaySettingsForm } from "@/components/display/display-settings-form";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { SITE_URL, getErrorText } from "@/lib/i18n-server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("display") };
}

/** Réglages « Affichage sur écrans » (lot 7) : organisateur et co-organisateurs. */
export default function DisplaySettingsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/ecran">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText, tr, locale] = await Promise.all([loadTournament(id), getErrorText(), getTranslations("displaySettings"), getLocale()]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  const path = displayPath(t.publicSlug);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      <DisplaySettingsForm
        tournamentId={t.id}
        initial={t.displaySettings}
        draws={t.draws.map((d) => ({ id: d.id, name: d.name, hasPools: d.poolCount > 0, teamsPublic: d.teamsPublic }))}
        displayUrl={siteUrl(SITE_URL, path)}
        previewPath={localizedPath(locale as Locale, path)}
        languageExample={displayableUrl(siteUrl(SITE_URL, localizedPath("en", path)))}
        published={t.status === "published"}
        canEdit={canEdit}
      />
    </div>
  );
}
