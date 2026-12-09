import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  boardChampions,
  boardTeamName,
  drawKindLabel,
  drawPeriodLabel,
  estimateMatches,
  formatDateArrow,
  participantNoun,
  qualificationText,
  scoreFormatLabel,
} from "@tournois/core";
import {
  Badge,
  LoadError,
  PlusIcon,
  ProgressBar,
  ScreenHeader,
  Skeleton,
  bigPrimaryButton,
  outlineButton,
  primaryPill,
} from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { loadBoard, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("draws") };
}

/** Liste des tableaux du tournoi (maquette Tournoi-Tableaux). */
export default function DrawsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/tableaux">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-14" />
          <Skeleton className="h-64" />
        </div>
      }
    >
      <Draws params={params} />
    </Suspense>
  );
}

async function Draws({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, i18n, errorText, tr] = await Promise.all([
    loadTournament(id),
    getCoreI18n(),
    getErrorText(),
    getTranslations("draws.list"),
  ]);
  const board = (await loadBoard(id)).data;
  const champions = board ? boardChampions(board) : new Map<string, { champion: string | null; consolation: string | null }>();
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  const base = `/mon-espace/tournois/${t.id}`;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-8 sm:px-8">
      <ScreenHeader href={base} label={tr("back")} kicker={t.name} title={tr("title")} />
      {canEdit && (
        <Link href={`${base}/tableaux/nouveau`} className={`${bigPrimaryButton} gap-2.5 sm:max-w-sm`}>
          <PlusIcon /> {tr("new")}
        </Link>
      )}
      {t.draws.length === 0 && <p className="rounded-[20px] border-2 border-dashed border-field p-5 text-sm text-muted">{tr("empty")}</p>}
      <ul className="grid gap-4 lg:grid-cols-2">
        {t.draws.map((d) => {
          const empty = d.registeredTeams === 0;
          const shape = { teams: d.teamCount, pools: d.poolCount, qualified: d.qualifiedCount };
          const matches = estimateMatches(shape);
          const kind = d.kind === "team" ? "" : ` · ${drawKindLabel(i18n, d.kind, "short")}`;
          const pct = d.teamCount ? (d.registeredTeams / d.teamCount) * 100 : 0;
          return (
            <li
              key={d.id}
              className={`flex flex-col gap-3 rounded-[24px] p-[18px] ${empty ? "border-2 border-dashed border-field" : "bg-card"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h2 className={`font-display text-[26px] leading-tight break-words ${empty ? "" : "text-accent"}`}>{d.name}</h2>
                  <span className="text-[13px] text-muted">
                    {drawPeriodLabel(i18n, d, t)} · {formatDateArrow(i18n.locale, d.startsOn, d.endsOn)}
                    {kind}
                  </span>
                </div>
                {empty ? <Badge tone="warning">{tr("noTeam")}</Badge> : <Badge>{tr("pointsPerWin", { count: d.pointsPerWin })}</Badge>}
              </div>

              {board && champions.get(d.id)?.champion && (
                <p className="rounded-[14px] bg-accent px-3.5 py-2.5 text-sm font-semibold text-on-accent">
                  🏆 {tr("champion", { team: boardTeamName(i18n, board, champions.get(d.id)!.champion) })}
                </p>
              )}
              {empty ? (
                <p className="text-sm">{tr("emptyText", { kind: d.kind, count: d.teamCount, pools: d.poolCount })}</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { key: "teams", value: `${d.registeredTeams}/${d.teamCount}`, label: participantNoun(i18n, d.kind, d.teamCount) },
                      { key: "pools", value: d.poolCount, label: tr("pools", { count: d.poolCount }) },
                      { key: "matches", value: matches.total, label: tr("matches", { count: matches.total }) },
                    ].map((s) => (
                      <div key={s.key} className="flex min-w-0 flex-col items-center rounded-[14px] bg-background px-1 py-3 text-center">
                        <span className="font-display text-xl">{s.value}</span>
                        <span className="max-w-full truncate text-xs text-muted">{s.label}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="flex justify-between text-sm">
                      <span>{tr("registrations")}</span>
                      <span>
                        {d.registeredTeams} / {d.teamCount}
                      </span>
                    </span>
                    <ProgressBar value={pct} label={tr("registrationsLabel", { draw: d.name })} />
                    <span className="text-xs text-muted">
                      {qualificationText(i18n, shape)} ·{" "}
                      {tr("poolFormat", { format: d.formats.poules ? scoreFormatLabel(i18n, d.formats.poules, t.sport, false) : tr("formatToChoose") })}
                    </span>
                  </div>
                </>
              )}

              <div className="mt-auto flex flex-wrap gap-2">
                <Link href={`${base}/tableaux/${d.id}/equipes`} className={`${primaryPill} grow`}>
                  {empty ? tr("addTeams", { kind: d.kind }) : tr("manageTeams")}
                </Link>
                {canEdit &&
                  (empty ? (
                    <Link
                      href={d.registrationLink ? `${base}/tableaux/${d.id}/equipes#inscriptions` : `${base}/tableaux/${d.id}#inscriptions`}
                      className={`${outlineButton} grow`}
                    >
                      {tr("registrationLink")}
                    </Link>
                  ) : (
                    <Link href={`${base}/tableaux/${d.id}`} className={outlineButton}>
                      {tr("edit")}
                    </Link>
                  ))}
                {!empty && (
                  <Link href={`${base}/tableaux/${d.id}/poules`} className={outlineButton}>
                    {tr("poolsAndMatches")}
                  </Link>
                )}
              </div>
              {d.pendingTeams > 0 && (
                <Link href={`${base}/tableaux/${d.id}/equipes#inscriptions`} className="self-start text-sm font-semibold text-warning hover:underline">
                  {tr("pending", { count: d.pendingTeams })} →
                </Link>
              )}
              {canEdit && empty && (
                <Link href={`${base}/tableaux/${d.id}`} className="self-start text-sm font-semibold text-accent hover:underline">
                  {tr("editDraw")}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
