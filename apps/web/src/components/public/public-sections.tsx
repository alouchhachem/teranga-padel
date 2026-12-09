"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  entryFeeLabel,
  boardChampions,
  boardStandings,
  boardTeamName,
  contactLink,
  dayProgramme,
  defaultProgrammeDay,
  directionsUrl,
  drawProgress,
  drawStage,
  formatDateArrow,
  formatDateRange,
  formatNumber,
  knockoutMatchLabel,
  matchSides,
  minutesToTime,
  phaseLabel,
  poolLabel,
  programmeDays,
  qualificationRule,
  qualificationText,
  scoreFormatLabel,
  showsSetAndGameDiff,
  signedDiff,
  teamWeight,
  type BoardMatch,
  type CoreI18n,
  type DrawOverview,
  type TournamentBoard,
} from "@tournois/core";
import type { PublicEntryFees, PublicTournamentData } from "@tournois/supabase";
import { ShareLink } from "@/components/share/share-link";
import { PublicPartners } from "@/components/sponsors/public-partners";
import { ProgressBar } from "@/components/tournament/ui";
import { useCoreI18n } from "@/lib/i18n";
import type { ShareTargets } from "./public-tournament";
import { LiveBadgeLink, LiveCard, MatchLine, courtName, longDay, resultText, shortDay, stageLine } from "./public-ui";

const pill = "flex h-11 shrink-0 items-center rounded-full px-3.5 text-sm transition";

/* ---------- Programme ---------- */

/**
 * Programme : choix du jour, « En direct » en tête, puis le programme du jour (tableau sur grand écran ;
 * « À venir » et « Résultats du jour » sur téléphone). Les sections Programme et Résultats peuvent être
 * masquées séparément par l'organisateur.
 */
export function ProgrammeTab({ data, today, share }: { data: PublicTournamentData; today: string; share: ShareTargets }) {
  const t = useTranslations("publicPage");
  const i18n = useCoreI18n();
  const { board, page } = data;
  const days = programmeDays(board);
  const fallback = defaultProgrammeDay(days, today);
  const [chosen, setChosen] = useState<string | null>(null);
  const day = chosen && days.includes(chosen) ? chosen : fallback;
  const index = day ? days.indexOf(day) : -1;
  const p = dayProgramme(board, day, { allLive: day === fallback });
  const showProgramme = page.sections.programme;
  const showResults = page.sections.results;

  if (!day) {
    return <p className="rounded-[18px] bg-card p-5 text-[15px] text-muted">{t("noProgramme")}</p>;
  }
  const rows = p.all.filter((m) => showResults || m.status !== "finished");
  return (
    <>
      <div className="flex items-center gap-1.5" role="group" aria-label={t("dayChoice")}>
        {index > 0 ? (
          <button type="button" onClick={() => setChosen(days[index - 1])} aria-label={t("previousDay")} className={`${pill} bg-card hover:bg-foreground/5`}>
            ‹ {shortDay(i18n.locale, days[index - 1])}
          </button>
        ) : (
          <span className={`${pill} bg-card opacity-40`} aria-hidden>
            ‹
          </span>
        )}
        <span aria-current="date" className={`${pill} grow justify-center bg-accent font-semibold text-on-accent sm:grow-0`}>
          {shortDay(i18n.locale, day)}
        </span>
        {index < days.length - 1 ? (
          <button type="button" onClick={() => setChosen(days[index + 1])} aria-label={t("nextDay")} className={`${pill} bg-card hover:bg-foreground/5`}>
            {shortDay(i18n.locale, days[index + 1])} ›
          </button>
        ) : (
          <span className={`${pill} bg-card opacity-40`} aria-hidden>
            ›
          </span>
        )}
      </div>

      {showResults && p.live.length > 0 && (
        <>
          <h2 className="font-display text-2xl">{t("live")}</h2>
          <div className="grid gap-3.5 md:grid-cols-2">
            {p.live.map((m) => (
              <LiveCard key={m.id} i18n={i18n} board={board} match={m} />
            ))}
          </div>
        </>
      )}

      {(showProgramme || showResults) && (
        <>
          {/* Grand écran : tout le jour dans un tableau (maquette Public-Web). */}
          <div className="hidden flex-col gap-3 md:flex">
            <h2 className="font-display text-2xl">{t("scheduleOf", { date: longDay(i18n.locale, day) })}</h2>
            {rows.length === 0 ? (
              <p className="rounded-[18px] bg-card p-5 text-[15px] text-muted">{t("noMatchThatDay")}</p>
            ) : (
              <div className="overflow-hidden rounded-[18px] bg-card">
                <table className="w-full table-fixed text-[15px]">
                  <thead>
                    <tr className="text-left text-[13px] text-muted">
                      <th className="w-[84px] px-[18px] py-3 font-semibold">{t("columns.time")}</th>
                      <th className="w-[110px] px-2 py-3 font-semibold">{t("columns.court")}</th>
                      <th className="px-2 py-3 font-semibold">{t("columns.match")}</th>
                      <th className="w-[26%] px-2 py-3 font-semibold">{t("columns.draw")}</th>
                      <th className="w-[124px] px-[18px] py-3 text-right font-semibold">{showResults ? t("columns.score") : ""}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((m) => (
                      <ProgrammeRow key={m.id} i18n={i18n} board={board} match={m} showResults={showResults} share={share.match(m)} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Téléphone : « À venir » puis « Résultats du jour » (maquette Public-Mobile). */}
          <div className="flex flex-col gap-3.5 md:hidden">
            {showProgramme && (
              <>
                <h2 className="font-display text-xl">{t("upcoming")}</h2>
                {p.upcoming.length ? (
                  <div className="divide-y divide-line-subtle rounded-[18px] bg-card">
                    {p.upcoming.map((m) => (
                      <MatchLine key={m.id} i18n={i18n} board={board} match={m} showScore={false} />
                    ))}
                  </div>
                ) : (
                  <p className="rounded-[18px] bg-card p-4 text-sm text-muted">{t("noMatchThatDay")}</p>
                )}
              </>
            )}
            {showResults && p.results.length > 0 && (
              <>
                <h2 className="font-display text-xl">{t("results")}</h2>
                <div className="divide-y divide-line-subtle rounded-[18px] bg-card">
                  {p.results.map((m) => (
                    <MatchLine key={m.id} i18n={i18n} board={board} match={m} showScore share={share.match(m)} />
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}

function ProgrammeRow({
  i18n,
  board,
  match,
  showResults,
  share,
}: {
  i18n: CoreI18n;
  board: TournamentBoard;
  match: BoardMatch;
  showResults: boolean;
  share: { href: string; label: string } | null;
}) {
  const t = useTranslations("publicPage");
  const sides = matchSides(i18n, board, match);
  const live = match.status === "in_progress";
  const done = match.status === "finished";
  return (
    <tr className={`border-t border-line-subtle ${live && showResults ? "bg-live/8" : ""}`}>
      <td className="px-[18px] py-3 font-display">{match.start !== null ? minutesToTime(match.start) : "—"}</td>
      <td className="truncate px-2 py-3">{courtName(board, match)}</td>
      <td className="px-2 py-3">
        <span className="line-clamp-2">
          <span className={done && match.winner === match.teamA ? "font-semibold" : sides.a.place ? "text-muted" : ""}>{sides.a.text}</span>
          {" – "}
          <span className={done && match.winner === match.teamB ? "font-semibold" : sides.b.place ? "text-muted" : ""}>{sides.b.text}</span>
        </span>
      </td>
      <td className="truncate px-2 py-3 text-muted">{stageLine(i18n, board, match)}</td>
      <td className="px-[18px] py-3 text-right">
        {!showResults ? null : done ? (
          <span className="inline-flex items-center justify-end gap-1">
            <span className="font-display text-accent">{resultText(i18n, board, match)}</span>
            {share && <ShareLink variant="icon" href={share.href} label={share.label} className="-my-2 -mr-3" />}
          </span>
        ) : live ? (
          <LiveBadgeLink match={match} />
        ) : (
          <span className="text-muted">{t("statusUpcoming")}</span>
        )}
      </td>
    </tr>
  );
}

/* ---------- Tableaux ---------- */

/** Colonne « Tableaux » (grand écran) : étape et avancement de chaque tableau. */
export function DrawsAside({ data, onOpen }: { data: PublicTournamentData; onOpen: (drawId: string) => void }) {
  const t = useTranslations("publicPage");
  const i18n = useCoreI18n();
  if (!data.drawList.length) return null;
  return (
    <div className="flex flex-col gap-3.5 rounded-[20px] bg-card p-5">
      <span className="font-display text-lg">{t("drawsTitle")}</span>
      {data.drawList.map((d) => {
        const stage = drawStage(d);
        return (
          <button key={d.id} type="button" onClick={() => onOpen(d.id)} className="flex flex-col gap-1.5 rounded-xl text-left hover:bg-foreground/3">
            <span className="flex justify-between gap-2 font-semibold">
              <span className="min-w-0 truncate">{d.name}</span>
              <span className={`shrink-0 ${stage === "upcoming" ? "text-muted" : "text-accent"}`}>{t(`stage.${stage}`)}</span>
            </span>
            <ProgressBar value={drawProgress(d) * 100} label={d.name} />
            <span className="text-xs text-muted">{drawSummary(t, i18n, d)}</span>
          </button>
        );
      })}
    </div>
  );
}

function drawSummary(t: ReturnType<typeof useTranslations<"publicPage">>, i18n: CoreI18n, d: DrawOverview): string {
  return [
    formatDateArrow(i18n.locale, d.startsOn, d.endsOn),
    t("teamCount", { count: d.confirmedTeams }),
    d.poolCount > 0 ? t("poolCount", { count: d.poolCount }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Onglet Tableaux : classements des poules et phase finale du tableau choisi, vainqueur mis en avant. */
export function DrawsTab({
  data,
  drawId,
  onDraw,
  share,
}: {
  data: PublicTournamentData;
  drawId: string | null;
  onDraw: (id: string) => void;
  share: ShareTargets;
}) {
  const t = useTranslations("publicPage");
  const tm = useTranslations("matches");
  const i18n = useCoreI18n();
  const { board, drawList } = data;
  if (!drawList.length) return <p className="rounded-[18px] bg-card p-5 text-[15px] text-muted">{t("noDraws")}</p>;
  const current = drawList.find((d) => d.id === drawId) ?? drawList.find((d) => d.teamsPublic) ?? drawList[0];
  const draw = board.draws.find((d) => d.id === current.id);
  const matches = board.matches.filter((m) => m.drawId === current.id);
  const standings = draw ? boardStandings(board, draw.id) : [];
  const setsAndGames = showsSetAndGameDiff(board.tournament.sport);
  const rule = qualificationRule({ teams: current.qualifiedCount, pools: Math.max(1, current.poolCount), qualified: current.qualifiedCount });
  const champions = draw ? boardChampions(board).get(draw.id) : undefined;
  const main = matches.filter((m) => !m.poolId && m.bracket === "main");
  const consolation = matches.filter((m) => m.bracket === "consolation");
  const poolFormat = draw?.formats.poules ? scoreFormatLabel(i18n, draw.formats.poules, board.tournament.sport, false) : null;
  const summary = [
    t("teamCount", { count: current.confirmedTeams }),
    current.poolCount > 0 ? t("poolCount", { count: current.poolCount }) : null,
    current.poolCount > 0 ? qualificationText(i18n, { teams: current.teamCount, pools: current.poolCount, qualified: current.qualifiedCount }) : null,
    poolFormat,
  ]
    .filter(Boolean)
    .join(" · ");
  const palmares = draw ? share.palmares(draw.id) : null;

  return (
    <>
      <DrawChips list={drawList} current={current.id} onDraw={onDraw} />
      <span className="text-[13px] text-muted">{summary}</span>
      {!current.teamsPublic || !draw ? (
        <p className="rounded-[18px] bg-card p-5 text-[15px] text-muted">{t("teamsHidden")}</p>
      ) : (
        <>
          {champions?.champion && (
            <div className="flex flex-wrap items-center gap-3 rounded-[18px] bg-accent px-4 py-3.5 text-on-accent">
              <span aria-hidden className="text-2xl">
                🏆
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-xs font-semibold tracking-[1px] uppercase">{t("champion")}</span>
                <span className="font-display text-xl break-words">{boardTeamName(i18n, board, champions.champion)}</span>
                {champions.consolation && <span className="text-[13px]">{t("consolationChampion", { team: boardTeamName(i18n, board, champions.consolation) })}</span>}
              </span>
              {palmares && <ShareLink variant="onAccent" className="ml-auto" href={palmares.href} label={palmares.label} />}
            </div>
          )}
          {current.poolCount > 0 &&
            (standings.length === 0 ? (
              <p className="rounded-[18px] bg-card p-5 text-[15px] text-muted">{t("poolsPending")}</p>
            ) : (
              <div className="grid gap-3 xl:grid-cols-2">
                {standings.map((s) => (
                  <div key={s.pool.id} className="overflow-hidden rounded-[18px] bg-card">
                    <div className="px-3.5 pt-3 pb-1 font-display">{poolLabel(i18n, s.pool.position)}</div>
                    <table className="w-full table-fixed text-[13px]">
                      <caption className="sr-only">{tm("standingsOf", { pool: poolLabel(i18n, s.pool.position) })}</caption>
                      <thead>
                        <tr className="text-right text-muted">
                          <th className="px-3.5 py-1.5 text-left font-semibold">{tm("team")}</th>
                          <th className="w-8 px-1 py-1.5 font-semibold" title={tm("playedTitle")}>{tm("playedShort")}</th>
                          {setsAndGames ? (
                            <>
                              <th className="w-8 px-1 py-1.5 font-semibold" title={tm("winsTitle")}>{tm("winsShort")}</th>
                              <th className="w-8 px-1 py-1.5 font-semibold" title={tm("lossesTitle")}>{tm("lossesShort")}</th>
                              <th className="w-11 px-1 py-1.5 font-semibold" title={tm("setDiffTitle")}>{tm("setDiffShort")}</th>
                              <th className="w-14 py-1.5 pr-3.5 pl-1 font-semibold" title={tm("gameDiffTitle")}>{tm("gameDiffShort")}</th>
                            </>
                          ) : (
                            <>
                              <th className="w-12 px-1 py-1.5 font-semibold" title={tm("diffTitle")}>{tm("diffShort")}</th>
                              <th className="w-14 py-1.5 pr-3.5 pl-1 font-semibold" title={tm("pointsTitle")}>{tm("pointsShort")}</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {s.rows.map((r) => {
                          const qualified = s.complete && r.rank <= rule.perPool;
                          return (
                            <tr key={r.teamId} className={`border-t border-line-subtle text-right ${qualified ? "bg-glow/60" : ""}`}>
                              <td className="max-w-0 truncate px-3.5 py-2 text-left">
                                <strong className={r.rank <= rule.perPool ? "text-accent" : ""}>{r.rank}</strong> {boardTeamName(i18n, board, r.teamId)}
                              </td>
                              <td className="px-1">{r.played}</td>
                              {setsAndGames ? (
                                <>
                                  <td className="px-1">{r.wins}</td>
                                  <td className="px-1">{r.losses}</td>
                                  <td className="px-1">{signedDiff(r.mainFor - r.mainAgainst)}</td>
                                  <td className="pr-3.5 pl-1">{signedDiff(r.secondFor - r.secondAgainst)}</td>
                                </>
                              ) : (
                                <>
                                  <td className="px-1">{signedDiff(r.mainFor - r.mainAgainst)}</td>
                                  <td className="pr-3.5 pl-1">
                                    <strong>{r.points}</strong>
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            ))}
          <Bracket i18n={i18n} board={board} title={tm("knockout")} list={main} share={share} pending={t("knockoutPending")} />
          {consolation.length > 0 && <Bracket i18n={i18n} board={board} title={i18n.t("core.consolation.title")} list={consolation} share={share} />}
        </>
      )}
    </>
  );
}

function DrawChips({ list, current, onDraw, counts }: { list: DrawOverview[]; current: string; onDraw: (id: string) => void; counts?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {list.map((d) => {
        const on = d.id === current;
        return (
          <button
            key={d.id}
            type="button"
            aria-pressed={on}
            onClick={() => onDraw(d.id)}
            className={`min-h-11 rounded-full px-4 text-[13px] font-semibold transition ${on ? "bg-accent text-on-accent" : "bg-card hover:bg-foreground/5"}`}
          >
            {d.name}
            {counts ? ` · ${d.confirmedTeams}` : ""}
          </button>
        );
      })}
    </div>
  );
}

/** Phase finale : un bloc par tour, vainqueurs cochés, places à venir (« 1er poule A ») en gris. */
function Bracket({
  i18n,
  board,
  title,
  list,
  share,
  pending,
}: {
  i18n: CoreI18n;
  board: TournamentBoard;
  title: string;
  list: BoardMatch[];
  share: ShareTargets;
  pending?: string;
}) {
  const phases = [...new Set(list.map((m) => m.phase))];
  if (!phases.length) return null;
  const waiting = list.every((m) => !m.teamA && !m.teamB);
  return (
    <section className="flex flex-col gap-2.5 rounded-[18px] bg-card p-3.5">
      <h3 className="font-display">{title}</h3>
      {waiting && pending && <p className="text-[13px] text-muted">{pending}</p>}
      <div className="flex flex-col gap-3">
        {phases.map((phase) => (
          <div key={phase} className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted">{phaseLabel(i18n, phase)}</span>
            <ol className="grid gap-1.5 sm:grid-cols-2">
              {list
                .filter((m) => m.phase === phase)
                .sort((a, b) => a.slot - b.slot)
                .map((m) => {
                  const sides = matchSides(i18n, board, m);
                  const done = m.status === "finished";
                  const shared = share.match(m);
                  return (
                    <li key={m.id} className={`relative flex flex-col gap-0.5 rounded-[10px] bg-background px-3 py-2 text-[13px] ${m.status === "in_progress" ? "ring-2 ring-live" : ""}`}>
                      <span className="text-[11px] font-semibold text-muted">{knockoutMatchLabel(i18n, m.phase, m.slot, m.bracket)}</span>
                      {([
                        [sides.a, m.teamA],
                        [sides.b, m.teamB],
                      ] as const).map(([side, team], i) => (
                        <span key={i} className={`truncate ${side.place ? "text-muted" : "font-semibold"} ${done && m.winner === team ? "text-accent" : ""} ${shared ? "pr-9" : ""}`}>
                          {done && m.winner === team ? "✓ " : ""}
                          {side.text}
                        </span>
                      ))}
                      {done && <span className="font-display">{resultText(i18n, board, m)}</span>}
                      {shared && <ShareLink variant="icon" href={shared.href} label={shared.label} className="absolute right-0.5 bottom-0.5" />}
                    </li>
                  );
                })}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------- Équipes ---------- */

/** Onglet Équipes : seulement les tableaux dont les équipes sont publiques (réglage de chaque tableau). */
export function TeamsTab({ data }: { data: PublicTournamentData }) {
  const t = useTranslations("publicPage");
  const i18n = useCoreI18n();
  const { board, drawList } = data;
  const visible = drawList.filter((d) => d.teamsPublic && board.draws.some((x) => x.id === d.id));
  const hidden = drawList.filter((d) => !d.teamsPublic);
  const [drawId, setDrawId] = useState<string | null>(null);
  const current = visible.find((d) => d.id === drawId) ?? visible[0];
  const draw = current ? board.draws.find((d) => d.id === current.id) : undefined;
  const teams = current ? board.teams.filter((x) => x.drawId === current.id).sort((a, b) => a.ts - b.ts) : [];
  return (
    <>
      {visible.length > 0 && <DrawChips list={visible} current={current?.id ?? ""} onDraw={setDrawId} counts />}
      {hidden.length > 0 && <span className="text-[13px] text-muted">{t("hiddenDraws", { draws: hidden.map((d) => d.name).join(", ") })}</span>}
      {!current || teams.length === 0 ? (
        <p className="rounded-[18px] bg-card p-5 text-[15px] text-muted">{t("noTeams")}</p>
      ) : (
        <ul className="divide-y divide-line-subtle rounded-[18px] bg-card">
          {teams.map((team) => {
            const seeds = data.seeds[team.id];
            const weight = draw ? teamWeight(draw.kind, { seed: seeds?.team, playerSeeds: seeds?.players }) : null;
            const playerSeeds = draw?.kind !== "team" ? (seeds?.players ?? []).filter((s): s is number => typeof s === "number") : [];
            const named = !!team.name?.trim();
            return (
              <li key={team.id} className="flex items-center gap-3 px-3.5 py-3">
                <span className="min-w-11 shrink-0 rounded-[10px] bg-accent py-0.5 text-center font-display text-[13px] text-on-accent">
                  {i18n.t("core.seedBadge", { rank: team.ts })}
                </span>
                <span className="flex min-w-0 grow flex-col text-sm">
                  <strong className="break-words">{named ? team.name : team.players.map((p) => p.fullName).join(" / ")}</strong>
                  {named && team.players.length > 0 && <span className="text-muted">{team.players.map((p) => p.fullName).join(", ")}</span>}
                  {playerSeeds.length > 1 && <span className="text-muted">{playerSeeds.map((s) => formatNumber(i18n.locale, s)).join(" · ")}</span>}
                </span>
                {weight !== null && <span className="shrink-0 font-display text-accent">{formatNumber(i18n.locale, weight)}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {!!current?.waitlisted && <WaitlistCount count={current.waitlisted} />}
    </>
  );
}

/** « 3 équipes en liste d'attente » (tableaux aux équipes publiques ; jamais les noms). */
function WaitlistCount({ count }: { count: number }) {
  const t = useTranslations("waitlist.public");
  return <p className="text-[13px] font-semibold text-muted">{t("count", { count })}</p>;
}

/* ---------- Infos ---------- */

/** Onglet Infos (et colonne « À propos » en version compacte) : présentation, lieu, dates, terrains, contact. */
export function InfosTab({ data, compact = false, fees }: { data: PublicTournamentData; compact?: boolean; fees?: PublicEntryFees | null }) {
  const t = useTranslations("publicPage");
  const tp = useTranslations("payments");
  const tm = useTranslations("tournamentMedia");
  const i18n = useCoreI18n();
  const { board, page } = data;
  const directions = directionsUrl([data.venue, page.address, data.city]);
  const contact = contactLink(page.contact);
  const contactHref = contact?.href ?? null;
  const firsts = board.days.map((d) => d.first);
  const lasts = board.days.map((d) => d.last);
  const sameHours = firsts.every((f) => f === firsts[0]) && lasts.every((l) => l === lasts[0]);
  const hours = board.days.length
    ? t(sameHours ? "hours" : "hoursRange", { from: minutesToTime(Math.min(...firsts)), to: minutesToTime(Math.max(...lasts)) })
    : null;
  const link = "font-semibold text-accent hover:underline";

  if (compact) {
    return (
      <>
        <span className="text-sm">
          <strong>{data.venue}</strong>
          <br />
          {[page.address, data.city].filter(Boolean).join(", ")}
        </span>
        <a href={directions} target="_blank" rel="noreferrer" className={`text-sm ${link}`}>
          {t("directions")} →
        </a>
        {contact &&
          (contactHref ? (
            <a href={contactHref} className={`text-sm ${link}`} target={contact.kind === "url" ? "_blank" : undefined} rel="noreferrer">
              {t("contact")} →
            </a>
          ) : (
            <span className="text-sm">{contact.label}</span>
          ))}
      </>
    );
  }

  const rows = [
    {
      key: "place",
      label: t("place"),
      body: (
        <>
          <strong>{data.venue}</strong>
          <span className="text-sm">{[page.address, data.city].filter(Boolean).join(", ")}</span>
          <a href={directions} target="_blank" rel="noreferrer" className={`mt-1.5 text-sm ${link}`}>
            {t("directions")} →
          </a>
        </>
      ),
    },
    {
      key: "dates",
      label: t("datesTitle"),
      body: (
        <>
          <strong>{formatDateRange(i18n, board.tournament.startsOn, board.tournament.endsOn, true)}</strong>
          {hours && <span className="text-sm">{hours}</span>}
        </>
      ),
    },
    board.courts.length > 0 && {
      key: "courts",
      label: t("courts"),
      body: <strong>{board.courts.map((c) => c.name).join(" · ")}</strong>,
    },
    fees &&
      Object.keys(fees.fees).length > 0 && {
        key: "fees",
        label: tp("publicFees"),
        body: board.draws
          .filter((d) => fees.fees[d.id])
          .map((d) => (
            <span key={d.id} className="text-sm">
              <strong>{d.name}</strong> · {entryFeeLabel(i18n, fees.fees[d.id], fees.currency)}
            </span>
          )),
      },
    (data.organizerName || contact) && {
      key: "organizer",
      label: t("organizer"),
      body: (
        <>
          {data.organizerName && <strong>{data.organizerName}</strong>}
          {contact &&
            (contactHref ? (
              <a href={contactHref} className={`mt-1.5 text-sm ${link}`} target={contact.kind === "url" ? "_blank" : undefined} rel="noreferrer">
                {t("contact")} →<span className="block font-normal text-muted">{contact.label}</span>
              </a>
            ) : (
              <span className="text-sm">{contact.label}</span>
            ))}
        </>
      ),
    },
  ].filter(Boolean) as { key: string; label: string; body: React.ReactNode }[];

  const poster = data.media.poster;
  return (
    <>
      {poster && (
        <a href={poster.url} target="_blank" rel="noreferrer" className={`block self-center overflow-hidden rounded-[18px] bg-card ${poster.orientation === "landscape" ? "w-full" : "w-full max-w-[420px]"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- image publique du bucket, déjà réduite (2000 px) */}
          <img
            src={poster.url}
            alt={tm("posterAlt", { tournament: board.tournament.name })}
            width={poster.width}
            height={poster.height}
            className="h-auto w-full"
          />
        </a>
      )}
      {page.description && <p className="text-[15px] leading-normal whitespace-pre-line">{page.description}</p>}
      {page.sections.infos && (
        <div className="divide-y divide-line-subtle rounded-[18px] bg-card">
          {rows.map((row) => (
            <div key={row.key} className="flex flex-col px-3.5 py-3">
              <span className="text-xs text-muted">{row.label}</span>
              {row.body}
            </div>
          ))}
        </div>
      )}
      {data.sponsorDisplay.page && <PublicPartners sponsors={data.sponsors} />}
    </>
  );
}
