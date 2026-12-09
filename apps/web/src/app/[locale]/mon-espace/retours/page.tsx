import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { safeNextPath } from "@tournois/core";
import { listMyFeedback } from "@tournois/supabase";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { MyRequests } from "@/components/feedback/my-requests";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { requireUser } from "@/lib/auth";
import { getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("feedback");
  return { title: t("entry") };
}

/**
 * « Suggestions et problèmes » (maquette Retours-App) : formulaire et « Mes demandes ». Personnes connectées
 * seulement (le proxy renvoie vers la connexion, puis ici). `?depuis=/…&tournoi=<id>` : écran et tournoi
 * d'où l'on vient (contexte technique joint).
 */
export default function FeedbackPage({ searchParams }: PageProps<"/[locale]/mon-espace/retours">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, params, t, errorText] = await Promise.all([requireUser(), searchParams, getTranslations("feedback"), getErrorText()]);
  const supabase = await createClient();
  const from = safeNextPath(typeof params.depuis === "string" ? params.depuis : null);
  const tournamentId = typeof params.tournoi === "string" && /^[0-9a-f-]{36}$/.test(params.tournoi) ? params.tournoi : null;
  let tournamentName: string | null = null;
  if (tournamentId) {
    const { data } = await supabase.from("tournaments").select("name").eq("id", tournamentId).maybeSingle();
    tournamentName = data?.name ?? null;
  }
  let mine: Awaited<ReturnType<typeof listMyFeedback>> | null = null;
  let error: string | null = null;
  try {
    mine = await listMyFeedback(supabase, user.id);
  } catch (e) {
    error = e instanceof Error ? e.message : "errors.data.loadFailed";
  }
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-8 sm:px-8">
      <ScreenHeader href={from ?? "/mon-espace"} label={t("back")} kicker={t("entry")} title={t("title")} />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <FeedbackForm
          userId={user.id}
          email={user.email}
          route={from ?? "/mon-espace/retours"}
          tournament={tournamentId && tournamentName ? { id: tournamentId, name: tournamentName } : null}
        />
        <section id="mes-demandes" className="flex scroll-mt-6 flex-col gap-3">
          <h2 className="font-display text-xl">{t("mine.title")}</h2>
          {error || !mine ? <LoadError message={errorText(error)} /> : <MyRequests items={mine} />}
        </section>
      </div>
    </div>
  );
}
