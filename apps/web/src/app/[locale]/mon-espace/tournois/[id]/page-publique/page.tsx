import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { localizedPath, type Locale } from "@tournois/i18n";
import { publicTournamentPath, siteUrl } from "@tournois/core";
import { MediaSettings } from "@/components/public/media-settings";
import { PublicSettingsForm } from "@/components/public/public-settings-form";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { SITE_URL, getErrorText } from "@/lib/i18n-server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("publicPage") };
}

/** Réglages « Page publique » (lot 6, maquette Public-Parametres) : organisateur et co-organisateurs. */
export default function PublicPageSettingsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/page-publique">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText, tr, locale] = await Promise.all([loadTournament(id), getErrorText(), getTranslations("publicSettings"), getLocale()]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      <PublicSettingsForm
        tournamentId={t.id}
        venue={t.venue}
        initial={t.publicPage}
        initialSlug={t.publicSlug}
        siteBase={SITE_URL}
        previewBase={localizedPath(locale as Locale, "/").replace(/\/$/, "")}
        published={t.status === "published"}
        visibility={t.visibility}
        teamsVisible={t.draws.filter((d) => d.teamsPublic).length}
        drawTotal={t.draws.length}
        canEdit={canEdit}
        media={
          <MediaSettings
            tournamentId={t.id}
            tournamentName={t.name}
            sport={t.sport}
            city={t.city}
            venue={t.venue}
            startsOn={t.startsOn}
            endsOn={t.endsOn}
            displayTheme={t.displaySettings.theme}
            publicUrl={siteUrl(SITE_URL, publicTournamentPath(t.publicSlug))}
            initial={t.media}
            canEdit={canEdit}
          />
        }
      />
    </div>
  );
}
