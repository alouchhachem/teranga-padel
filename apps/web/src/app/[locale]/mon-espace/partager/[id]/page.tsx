import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { boardTeamName, safeNextPath, shareKinds, shareStage, viewerTeam, type ShareTarget } from "@tournois/core";
import { getShareSource, toDataError } from "@tournois/supabase";
import { ShareStudio } from "@/components/share/share-studio";
import { LoadError, ScreenHeader, Skeleton } from "@/components/tournament/ui";
import { requireUser } from "@/lib/auth";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("share");
  return { title: t("title") };
}

/**
 * « Partager un visuel » : `?match=<id>` (résultat d'un match terminé, et palmarès de son tableau s'il est joué)
 * ou `?tableau=<id>` (palmarès). Hors du back-office du tournoi : ouverte aussi aux joueurs dont l'équipe est
 * rattachée à leur compte (leur match, leur tableau), en plus de l'équipe d'organisation.
 */
export default function SharePage({ params, searchParams }: PageProps<"/[locale]/mon-espace/partager/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-[360px]" />
        </div>
      }
    >
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const [t, i18n, errorText, supabase] = await Promise.all([getTranslations("share"), getCoreI18n(), getErrorText(), createClient()]);
  const target: ShareTarget = {
    matchId: typeof query.match === "string" ? query.match : null,
    drawId: typeof query.tableau === "string" ? query.tableau : null,
  };
  let source: Awaited<ReturnType<typeof getShareSource>> = null;
  let error: string | null = null;
  try {
    source = await getShareSource(supabase, id);
  } catch (e) {
    error = toDataError(e).message;
  }
  // Retour : back-office, Mes matchs ou page publique du tournoi (chemins internes seulement).
  const retour = safeNextPath(query.retour);
  const back = retour && (retour.startsWith("/mon-espace") || retour.startsWith("/t/")) ? retour : "/mon-espace";
  const wrap = (children: React.ReactNode, kicker?: string) => (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader href={back} icon="close" kicker={kicker} title={t("title")} />
      {children}
    </div>
  );
  if (error) return wrap(<LoadError message={errorText(error)} />);
  if (!source) return wrap(<LoadError message={errorText("errors.data.tournamentNotFound")} />);
  const { board } = source;
  const viewer = { role: board.myRole, userId: board.userId };
  const kinds = shareKinds(board, target, viewer);
  if (!kinds.length) return wrap(<p className="rounded-[18px] bg-card p-4 text-sm text-muted">{t("unavailable")}</p>);
  const match = target.matchId ? board.matches.find((m) => m.id === target.matchId) : null;
  const draw = board.draws.find((d) => d.id === (match?.drawId ?? target.drawId));
  const kicker = [draw?.name, match ? shareStage(i18n, board, match) : null].filter(Boolean).join(" · ");
  return wrap(
    <>
      {match && match.teamA && match.teamB && (
        <p className="-mt-2 text-sm text-muted">
          {boardTeamName(i18n, board, match.teamA)} – {boardTeamName(i18n, board, match.teamB)}
        </p>
      )}
      <ShareStudio board={board} tournament={source.tournament} target={target} kinds={kinds} defaultTheme={source.theme} focusTeamId={viewerTeam(board, target, viewer.userId)} />
    </>,
    kicker,
  );
}
