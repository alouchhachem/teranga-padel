import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  boardChampions,
  boardStandings,
  boardTeamName,
  drawKindLabel,
  formatScore,
  knockoutMatchLabel,
  matchSides,
  phaseLabel,
  poolLabel,
  qualificationRule,
  scoreFormatLabel,
  type BoardMatch,
  type CoreI18n,
  type DrawPhase,
  type TournamentBoard,
  showsSetAndGameDiff,
  signedDiff as signed,
} from "@tournois/core";
import { Badge, LoadError, ScreenHeader, SectionTitle, Skeleton, bigPrimaryButton, card } from "@/components/tournament/ui";
import { ShareLink, shareHref } from "@/components/share/share-link";
import { Link } from "@/i18n/navigation";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { loadBoard, loadDraw } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("drawMatches") };
}

/**
 * Matchs d'un tableau : rencontres et classement de chaque poule, phase finale avec ses places (remplies
 * automatiquement), consolante, vainqueur. Chaque match ouvre la saisie du score.
 */
export default function DrawMatchesPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/tableaux/[drawId]/matchs">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-72" />
        </div>
      }
    >
      <DrawMatches params={params} />
    </Suspense>
  );
}

async function DrawMatches({ params }: { params: Promise<{ id: string; drawId: string }> }) {
  const { id, drawId } = await params;
  const [{ data: d, error }, board, i18n, errorText, tr] = await Promise.all([loadDraw(drawId), loadBoard(id), getCoreI18n(), getErrorText(), getTranslations("matches")]);
  const tShare = await getTranslations("share");
  if (error || !d) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.drawNotFound")} /></div>;
  if (d.tournament.id !== id) notFound();
  const base = `/mon-espace/tournois/${id}/tableaux/${drawId}`;
  const scoreBase = `/mon-espace/tournois/${id}/matchs`;
  const retour = `${base}/matchs`;
  const shareMatch = (m: BoardMatch) => (m.status === "finished" && m.teamA && m.teamB ? shareHref(id, { match: m.id }, retour) : null);
  const kind = d.kind === "team" ? "" : ` · ${drawKindLabel(i18n, d.kind, "short")}`;
  const header = <ScreenHeader href={`${base}/poules`} label={tr("back")} kicker={`${d.name}${kind}`} title={tr("title")} />;
  if (board.error || !board.data) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-8 sm:px-8">
        {header}
        <LoadError message={errorText(board.error ?? "errors.data.matchesUnavailable")} />
      </div>
    );
  }
  const b = board.data;
  const matches = b.matches.filter((m) => m.drawId === drawId);
  const pools = b.pools.filter((p) => p.drawId === drawId).sort((x, y) => x.position - y.position);
  const standings = boardStandings(b, drawId);
  const setsAndGames = showsSetAndGameDiff(b.tournament.sport);
  const champions = boardChampions(b).get(drawId);
  const rule = qualificationRule({ teams: d.qualifiedCount, pools: Math.max(1, pools.length), qualified: d.qualifiedCount });
  const unscheduled = matches.filter((m) => !m.courtId || m.day === null).length;
  const finished = matches.filter((m) => m.status === "finished").length;
  const main = matches.filter((m) => !m.poolId && m.bracket === "main");
  const consolation = matches.filter((m) => m.bracket === "consolation");
  const format = (phase: DrawPhase, bracket: "main" | "consolation" = "main") => {
    const f = bracket === "consolation" ? d.consolationFormats[phase] : d.formats[phase];
    return f ? scoreFormatLabel(i18n, f, d.tournament.sport, false) : null;
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-[18px] px-5 py-8 sm:px-8">
      {header}
      {matches.length === 0 ? (
        <div className={`${card} flex flex-col gap-3 p-5`}>
          <p className="text-[15px] text-muted">{tr("notGenerated")}</p>
          <Link href={`${base}/poules`} className={`${bigPrimaryButton} sm:max-w-sm`}>
            {tr("generate")}
          </Link>
        </div>
      ) : (
        <>
          {champions?.champion && (
            <div className="flex flex-wrap items-center gap-3 rounded-[18px] bg-accent px-4 py-3.5 text-on-accent">
              <span aria-hidden className="text-2xl">🏆</span>
              <span className="flex flex-col">
                <span className="text-xs font-semibold tracking-[1px] uppercase">{tr("champion")}</span>
                <span className="font-display text-xl">{boardTeamName(i18n, b, champions.champion)}</span>
                {champions.consolation && <span className="text-[13px]">{tr("consolationChampion", { team: boardTeamName(i18n, b, champions.consolation) })}</span>}
              </span>
              <ShareLink variant="onAccent" className="ml-auto" href={shareHref(id, { tableau: drawId }, retour)} label={tShare("openPalmares")} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={unscheduled ? "warning" : "accent"}>{tr("toSchedule", { count: unscheduled })}</Badge>
            <Badge>{tr("played", { done: finished, total: matches.length })}</Badge>
            <span className="text-[13px] text-muted">{tr("summaryScores", { pool: matches.filter((m) => m.poolId).length, knockout: main.length + consolation.length })}</span>
          </div>

          <section className="flex flex-col gap-3">
            <SectionTitle aside={format("poules") ?? undefined}>{phaseLabel(i18n, "poules")}</SectionTitle>
            <div className="grid gap-3 lg:grid-cols-2">
              {pools.map((pool) => {
                const list = matches.filter((m) => m.poolId === pool.id);
                const s = standings.find((x) => x.pool.id === pool.id);
                return (
                  <div key={pool.id} className={`${card} flex flex-col`}>
                    <div className="flex items-baseline justify-between gap-2 border-b border-line-subtle px-4 py-3">
                      <h3 className="shrink-0 font-display text-lg">{poolLabel(i18n, pool.position)}</h3>
                      <span className="text-xs font-semibold text-muted">{s?.complete ? tr("poolDone") : tr("poolProgress", { done: list.filter((m) => m.status === "finished").length, total: list.length })}</span>
                    </div>
                    {s && (
                      <table className="w-full text-sm">
                        <caption className="sr-only">{tr("standingsOf", { pool: poolLabel(i18n, pool.position) })}</caption>
                        <thead>
                          <tr className="text-xs text-muted">
                            <th className="w-8 py-1.5 pl-4 text-left font-semibold">#</th>
                            <th className="py-1.5 text-left font-semibold">{tr("team")}</th>
                            <th className="px-1 font-semibold" title={tr("playedTitle")}>{tr("playedShort")}</th>
                            {setsAndGames ? (
                              <>
                                <th className="px-1 font-semibold" title={tr("winsTitle")}>{tr("winsShort")}</th>
                                <th className="px-1 font-semibold" title={tr("lossesTitle")}>{tr("lossesShort")}</th>
                                <th className="px-1 font-semibold" title={tr("setDiffTitle")}>{tr("setDiffShort")}</th>
                                <th className="px-1 pr-4 font-semibold" title={tr("gameDiffTitle")}>{tr("gameDiffShort")}</th>
                              </>
                            ) : (
                              <>
                                <th className="px-1 font-semibold" title={tr("diffTitle")}>{tr("diffShort")}</th>
                                <th className="px-1 pr-4 font-semibold" title={tr("pointsTitle")}>{tr("pointsShort")}</th>
                              </>
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {s.rows.map((r) => (
                            <tr key={r.teamId} className="border-t border-line-subtle">
                              <td className={`py-1.5 pl-4 font-display ${r.rank <= rule.perPool ? "text-accent" : ""}`}>{r.rank}</td>
                              <td className="max-w-0 truncate py-1.5 font-semibold">{boardTeamName(i18n, b, r.teamId)}</td>
                              <td className="px-1 text-center">{r.played}</td>
                              {setsAndGames ? (
                                <>
                                  <td className="px-1 text-center font-display">{r.wins}</td>
                                  <td className="px-1 text-center">{r.losses}</td>
                                  <td className="px-1 text-center">{signed(r.mainFor - r.mainAgainst)}</td>
                                  <td className="px-1 pr-4 text-center">{signed(r.secondFor - r.secondAgainst)}</td>
                                </>
                              ) : (
                                <>
                                  <td className="px-1 text-center">{signed(r.mainFor - r.mainAgainst)}</td>
                                  <td className="px-1 pr-4 text-center font-display">{r.points}</td>
                                </>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    <ol className="border-t border-line-subtle">
                      {list.map((m, i) => (
                        <li key={m.id} className={`flex items-center ${i < list.length - 1 ? "border-b border-line-subtle" : ""}`}>
                          <Link href={`${scoreBase}/${m.id}`} className={`flex min-w-0 grow items-center gap-3 py-2.5 pl-4 text-sm hover:bg-foreground/3 ${shareMatch(m) ? "pr-1" : "pr-4"}`}>
                            <span className="w-9 shrink-0 font-display text-xs text-muted">{tr("number", { number: m.number })}</span>
                            <PoolLine i18n={i18n} board={b} match={m} />
                          </Link>
                          {shareMatch(m) && <ShareLink variant="icon" className="mr-1" href={shareMatch(m)!} label={tShare("openResult")} />}
                        </li>
                      ))}
                    </ol>
                  </div>
                );
              })}
            </div>
          </section>

          <Bracket i18n={i18n} board={b} title={tr("knockout")} hint={tr("placesHint")} list={main} scoreBase={scoreBase} format={(p) => format(p)} share={shareMatch} shareLabel={tShare("openResult")} />
          {consolation.length > 0 && (
            <Bracket i18n={i18n} board={b} title={i18n.t("core.consolation.title")} hint={i18n.t("core.consolation.mode", { mode: d.consolation })} list={consolation} scoreBase={scoreBase} format={(p) => format(p, "consolation")} share={shareMatch} shareLabel={tShare("openResult")} />
          )}
        </>
      )}
    </div>
  );
}

function PoolLine({ i18n, board, match }: { i18n: CoreI18n; board: TournamentBoard; match: BoardMatch }) {
  const sides = matchSides(i18n, board, match);
  const done = match.status === "finished";
  const score = done ? (match.finish === "walkover" ? i18n.t("scores.status.walkover") : formatScore(i18n, match.score, board.tournament.sport)) : null;
  return (
    <span className="flex min-w-0 grow items-center gap-2">
      <span className={`min-w-0 flex-1 truncate text-right font-semibold ${done && match.winner === match.teamA ? "text-accent" : ""}`}>{sides.a.text}</span>
      <span className={`shrink-0 text-center text-xs ${score ? "font-display text-[13px]" : "text-muted"}`}>{score ?? (match.status === "in_progress" ? i18n.t("scores.status.live") : "–")}</span>
      <span className={`min-w-0 flex-1 truncate font-semibold ${done && match.winner === match.teamB ? "text-accent" : ""}`}>{sides.b.text}</span>
    </span>
  );
}

function Bracket({
  i18n,
  board,
  title,
  hint,
  list,
  scoreBase,
  format,
  share,
  shareLabel,
}: {
  i18n: CoreI18n;
  board: TournamentBoard;
  title: string;
  hint: string;
  list: BoardMatch[];
  scoreBase: string;
  format: (phase: DrawPhase) => string | null;
  share: (match: BoardMatch) => string | null;
  shareLabel: string;
}) {
  const phases = [...new Set(list.map((m) => m.phase))];
  if (!phases.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle aside={hint}>{title}</SectionTitle>
      <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
        <div className="flex flex-col gap-4 lg:grid lg:gap-3" style={{ gridTemplateColumns: `repeat(${phases.length}, minmax(200px, 1fr))` }}>
          {phases.map((phase) => (
            <div key={phase} className="flex flex-col gap-2">
              <h3 className="flex items-baseline justify-between gap-2 font-display text-base">
                {phaseLabel(i18n, phase)}
                <span className="font-sans text-[11px] font-semibold text-muted">{format(phase)}</span>
              </h3>
              <ol className="flex flex-col gap-2 lg:h-full lg:justify-around">
                {list
                  .filter((m) => m.phase === phase)
                  .sort((a, b) => a.slot - b.slot)
                  .map((m) => {
                    const sides = matchSides(i18n, board, m);
                    const done = m.status === "finished";
                    return (
                      <li key={m.id} className="relative">
                        <Link href={`${scoreBase}/${m.id}`} className={`${card} flex flex-col gap-1 px-3.5 py-2.5 hover:brightness-[0.98] ${m.status === "in_progress" ? "ring-2 ring-accent" : ""}`}>
                          <span className="flex justify-between gap-2 text-[11px] font-semibold text-muted">
                            <span className="truncate">{knockoutMatchLabel(i18n, m.phase, m.slot)}</span>
                            <span className="shrink-0">{i18n.t("matches.number", { number: m.number })}</span>
                          </span>
                          {[
                            [sides.a, m.teamA],
                            [sides.b, m.teamB],
                          ].map(([s, team], i) => {
                            const side = s as { text: string; place: boolean };
                            return (
                              <span key={i} className={`truncate text-sm ${side.place ? "text-muted" : "font-semibold"} ${done && m.winner === team ? "text-accent" : ""}`}>
                                {done && m.winner === team ? "✓ " : ""}
                                {side.text}
                              </span>
                            );
                          })}
                          {done && (
                            <span className="font-display text-[13px]">
                              {m.finish === "walkover" ? i18n.t("scores.status.walkover") : formatScore(i18n, m.score, board.tournament.sport)}
                            </span>
                          )}
                        </Link>
                        {share(m) && <ShareLink variant="icon" className="absolute right-0.5 bottom-0.5" href={share(m)!} label={shareLabel} />}
                      </li>
                    );
                  })}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
