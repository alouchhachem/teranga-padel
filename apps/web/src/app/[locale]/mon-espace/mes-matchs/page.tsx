import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { PlayerMatches } from "@/components/scores/player-matches";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { getErrorText } from "@/lib/i18n-server";
import { loadMyPlayerMatches } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("playerMatches");
  return { title: t("title") };
}

/** Matchs des équipes inscrites par le compte, à valider (option « score saisi par les joueurs »). */
export default function MyMatchesPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-40" />
        </div>
      }
    >
      <Content />
    </Suspense>
  );
}

async function Content() {
  const [result, errorText, t] = await Promise.all([loadMyPlayerMatches(), getErrorText(), getTranslations("playerMatches")]);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8 sm:px-8">
      <ScreenHeader href="/mon-espace" label={t("back")} title={t("title")} />
      <p className="-mt-1 text-sm text-muted">{t("intro")}</p>
      {result.error || !result.data ? <LoadError message={errorText(result.error ?? "errors.data.unknown")} /> : <PlayerMatches matches={result.data} />}
    </div>
  );
}
