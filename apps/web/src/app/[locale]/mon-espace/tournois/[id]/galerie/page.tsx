import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { publicTournamentPath } from "@tournois/core";
import { localizedPath, type Locale } from "@tournois/i18n";
import { NO_GALLERY, getGallery } from "@tournois/supabase";
import { GallerySettingsForm } from "@/components/public/gallery-settings-form";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("gallery") };
}

/** Réglages « Galerie photos » (maquette Galerie-Reglages) : organisateur et co-organisateurs. */
export default function GallerySettingsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/galerie">) {
  return (
    <Suspense fallback={<Skeleton className="mx-5 my-8 h-96" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, errorText, tr, locale] = await Promise.all([loadTournament(id), getErrorText(), getTranslations("gallerySettings"), getLocale()]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  // Nombre de photos (en attente, signalées) : lecture de l'organisation, même en brouillon.
  const gallery = await getGallery(await createClient(), t.publicSlug).catch(() => NO_GALLERY);
  const photos = gallery.enabled ? gallery.photos : [];
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      {t.gallery.enabled && !gallery.enabled && <p className="max-w-2xl rounded-[16px] bg-warning-surface px-4 py-3 text-sm text-warning">{tr("expiredNote")}</p>}
      <GallerySettingsForm
        tournamentId={t.id}
        endsOn={t.endsOn}
        initial={t.gallery}
        stats={{
          count: photos.length,
          pending: photos.filter((p) => p.status === "pending").length,
          reported: photos.filter((p) => !!p.reports).length,
        }}
        published={t.status === "published"}
        publicPath={`${localizedPath(locale as Locale, publicTournamentPath(t.publicSlug))}?onglet=photos`}
        canEdit={canEdit}
      />
    </div>
  );
}
