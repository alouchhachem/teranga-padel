import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  boardChampions,
  boardTeamName,
  boardTodo,
  conflictLabel,
  courtNow,
  matchSides,
  matchStage,
  matchTimeRange,
  minutesToTime,
  nowLocal,
  drawPeriodLabel,
  formatDateLong,
  formatDateRange,
  sportLabel,
  todayIso,
  tournamentDayIndex,
  freePlaces,
  waitlistTodo,
  roleAccess,
  type DrawKind,
} from "@tournois/core";
import { PublishButton } from "@/components/tournament/publish-button";
import {
  Badge,
  LoadError,
  PlusIcon,
  ProgressBar,
  ScreenHeader,
  SectionTitle,
  Skeleton,
  StatTile,
  WarningCard,
  card,
  outlineButton,
  primaryButton,
} from "@/components/tournament/ui";
import { Link, redirect } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { loadBoard, loadMatchStats, loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("dashboard") };
}

/**
 * Tableau de bord du tournoi (maquette Tournoi-Dashboard) : terrains (match en cours, prochain match), avancement,
 * vainqueurs, et « À traiter » (conflits de planning, scores manquants ou contestés, inscriptions…).
 */
export default function TournamentDashboardPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard params={params} />
    </Suspense>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-8">
      <Skeleton className="h-11 w-72" />
      <Skeleton className="h-24" />
      <Skeleton className="h-40" />
    </div>
  );
}

async function Dashboard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, { data: t, error }, i18n, errorText, tr] = await Promise.all([
    requireUser(),
    loadTournament(id),
    getCoreI18n(),
    getErrorText(),
    getTranslations("tournament.dashboard"),
  ]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;

  const base = `/mon-espace/tournois/${t.id}`;
  // Arbitre : pas de tableau de bord, seulement Matchs & scores et le planning.
  if (!roleAccess(t.myRole).fullMenu) redirect({ href: `${base}/matchs`, locale: await getLocale() });
  const firstName = user.displayName.split(/\s+/)[0] || user.displayName;
  const canEdit = t.myRole === "organizer" || t.myRole === "co_organizer";
  const today = todayIso();
  const dayIndex = tournamentDayIndex(t.startsOn, t.endsOn, today);
  const registered = t.draws.reduce((sum, d) => sum + d.registeredTeams, 0);
  const planned = t.draws.reduce((sum, d) => sum + d.teamCount, 0);
  const emptyDraws = t.draws.filter((d) => d.registeredTeams === 0 && d.pendingTeams === 0);
  const pendingDraws = t.draws.filter((d) => d.pendingTeams > 0);
  // Liste d'attente qui ne monte pas toute seule alors que des places sont libres.
  const waitlistCounts = (d: (typeof t.draws)[number]) => ({
    teamCount: d.teamCount,
    confirmed: d.registeredTeams,
    reserved: d.reservedTeams,
    waitlisted: d.waitlistedTeams,
    generated: d.generated,
    autoAccept: d.waitlistAutoAccept,
  });
  const waitlistDraws = t.draws.filter((d) => waitlistTodo(waitlistCounts(d)) > 0);
  const wt = await getTranslations("waitlist.todo");
  const [statsResult, boardResult] = await Promise.all([loadMatchStats(t.id), loadBoard(t.id)]);
  const stats = statsResult.data ?? {};
  const board = boardResult.data;
  const now = nowLocal();
  const todoItems = board ? boardTodo(board, now) : [];
  const courts = board ? courtNow(board, now) : new Map();
  const champions = board ? boardChampions(board) : new Map();
  const otherTime = (id: string) => {
    const m = board?.matches.find((x) => x.id === id);
    if (!board || !m) return null;
    const r = matchTimeRange(board, m);
    return r ? { court: board.courts.find((c) => c.id === m.courtId)?.name ?? "", start: r.start, end: r.end, number: m.number } : null;
  };
  const scheduledDraws = t.draws.filter((d) => (stats[d.id]?.unscheduled ?? 0) > 0);
  const unscheduled = scheduledDraws.reduce((sum, d) => sum + stats[d.id].unscheduled, 0);
  const todo = emptyDraws.length + pendingDraws.length + waitlistDraws.length + (unscheduled > 0 ? 1 : 0) + (t.draws.length ? 0 : 1) + todoItems.length;
  const status = (d: (typeof t.draws)[number]) =>
    d.registeredTeams >= d.teamCount ? tr("drawFull") : d.registeredTeams ? tr("drawRegistrations") : tr("drawAddTeams");

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-[18px] px-5 py-8 sm:px-8">
      <ScreenHeader
        href="/mon-espace"
        label={tr("backToTournaments")}
        kicker={`${sportLabel(i18n, t.sport)} · ${t.city}`}
        title={t.name}
        action={t.status === "draft" ? <Badge tone="warning">{tr("draft")}</Badge> : <Badge tone="accent">{tr("published")}</Badge>}
      />

      <div className="flex flex-col gap-0.5">
        <span className="text-sm text-muted">
          {dayIndex
            ? `${formatDateLong(i18n.locale, today)} · ${i18n.t("core.dates.dayOf", { day: dayIndex.day, total: dayIndex.total })}`
            : formatDateRange(i18n, t.startsOn, t.endsOn)}
        </span>
        <h2 className="font-display text-[30px] leading-tight">
          {tr.rich("hello", { name: firstName, accent: (chunks) => <span className="text-accent">{chunks}</span> })}
        </h2>
      </div>

      {t.status === "draft" && canEdit && (
        <div className={`${card} flex flex-col gap-3 p-4`}>
          <div className="flex flex-col gap-1">
            <span className="font-semibold">{tr("draftTitle")}</span>
            <span className="text-[13px] text-muted">{tr("draftText", { visibility: t.visibility })}</span>
          </div>
          <PublishButton tournamentId={t.id} isPublic={t.visibility === "public"} />
        </div>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/tableaux/nouveau`} className={primaryButton}>
            <PlusIcon size={18} /> {tr("newDraw")}
          </Link>
          <Link href={`${base}/parametres`} className={outlineButton}>
            {tr("settings")}
          </Link>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatTile
          label={tr("statDraws")}
          value={t.draws.length}
          hint={t.draws.length ? tr("statDrawsEmpty", { count: emptyDraws.length }) : tr("statDrawsNone")}
        />
        <StatTile label={tr("statTeams")} value={registered} accent hint={planned ? tr("statTeamsPlanned", { count: planned }) : tr("statTeamsNone")} />
        <StatTile label={tr("statCourts")} value={t.courts.length} hint={t.courts.slice(0, 3).map((c) => c.name).join(", ") + (t.courts.length > 3 ? "…" : "")} />
        <StatTile label={tr("statDays")} value={t.days.length} hint={formatDateRange(i18n, t.startsOn, t.endsOn, false)} />
      </div>

      <div className="grid gap-[18px] lg:grid-cols-2 lg:items-start">
        <section className="flex flex-col gap-3">
          <SectionTitle aside={tr("courtCount", { count: t.courts.length })}>{tr("courts")}</SectionTitle>
          <ul className="grid grid-cols-2 gap-2.5">
            {t.courts.map((court) => {
              const c = courts.get(court.id);
              const current = c?.current ?? null;
              const next = c?.next ?? null;
              const sides = board && current ? matchSides(i18n, board, current) : null;
              return (
                <li key={court.id} className={`flex flex-col gap-1 rounded-2xl p-3 ${current?.status === "in_progress" ? "bg-accent text-on-accent" : "bg-card"}`}>
                  <span className="flex items-baseline justify-between gap-2 font-display">
                    {/* Nom affiché (terrain sponsorisé : « Court Teranga Sport ») */}
                    <span className="truncate">{board?.courts.find((x) => x.id === court.id)?.name ?? court.name}</span>
                    <span className="shrink-0 font-sans text-[11px] font-semibold uppercase opacity-80">
                      {current?.status === "in_progress" ? tr("courtLive") : current ? tr("courtScheduled") : tr("courtFree")}
                    </span>
                  </span>
                  {sides ? (
                    <Link href={`${base}/matchs/${current!.id}`} className="truncate text-xs font-semibold">
                      {sides.a.text} – {sides.b.text}
                    </Link>
                  ) : (
                    <span className="text-xs opacity-80">
                      {next && next.start !== null ? tr("courtNext", { time: minutesToTime(next.start), day: next.day === now.day ? "today" : "later" }) : tr("courtNoMatch")}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-xl">{tr("progress")}</h2>
            <Link href={`${base}/tableaux`} className="text-sm font-semibold text-accent hover:underline">
              {tr("manage")}
            </Link>
          </div>
          {t.draws.length === 0 ? (
            <p className={`${card} p-4 text-sm text-muted`}>{tr("noDraws")}</p>
          ) : (
            <ul className={card}>
              {t.draws.map((d, i) => {
                const pct = d.teamCount ? Math.round((d.registeredTeams / d.teamCount) * 100) : 0;
                return (
                  <li key={d.id} className={i < t.draws.length - 1 ? "border-b border-line-subtle" : ""}>
                    <Link href={`${base}/tableaux/${d.id}/equipes`} className="flex flex-col gap-1.5 px-4 py-3.5 hover:bg-foreground/3">
                      <span className="flex justify-between gap-2 font-semibold">
                        {d.name}
                        <span className={`font-display ${d.registeredTeams ? "text-accent" : "text-muted"}`}>
                          {d.registeredTeams ? i18n.t("tournament.percent", { value: pct / 100 }) : "—"}
                        </span>
                      </span>
                      <ProgressBar value={pct} label={tr("progressLabel", { draw: d.name })} />
                      <span className="flex justify-between gap-2 text-xs text-muted">
                        <span>
                          {drawPeriodLabel(i18n, d, t)} · {tr("drawLine", { kind: d.kind as DrawKind, registered: d.registeredTeams, count: d.teamCount, pools: d.poolCount })}
                        </span>
                        <span className={`shrink-0 font-semibold ${d.registeredTeams >= d.teamCount ? "text-foreground" : "text-accent"}`}>
                          {champions.get(d.id)?.champion && board ? `🏆 ${boardTeamName(i18n, board, champions.get(d.id)!.champion)}` : status(d)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">{tr("todo")}</h2>
          {todo > 0 && <Badge tone="warning">{tr("todoCount", { count: todo })}</Badge>}
        </div>
        <div className="grid gap-2.5 lg:grid-cols-2">
          {t.draws.length === 0 && (
            <WarningCard title={tr("noDrawTitle")} action={canEdit ? <Link href={`${base}/tableaux/nouveau`}>{tr("noDrawAction")} →</Link> : null}>
              {tr("noDrawText")}
            </WarningCard>
          )}
          {pendingDraws.map((d) => (
            <WarningCard
              key={`p-${d.id}`}
              title={tr("pendingTitle", { draw: d.name, count: d.pendingTeams })}
              action={<Link href={`${base}/tableaux/${d.id}/equipes#inscriptions`}>{tr("pendingAction")} →</Link>}
            >
              {tr("pendingText", { kind: d.kind as DrawKind, registered: d.registeredTeams, count: d.teamCount })}
            </WarningCard>
          ))}
          {waitlistDraws.map((d) => (
            <WarningCard
              key={`w-${d.id}`}
              title={wt("title", { draw: d.name, count: d.waitlistedTeams })}
              action={<Link href={`${base}/tableaux/${d.id}/equipes#liste-attente`}>{wt("action")} →</Link>}
            >
              {wt("text", { free: freePlaces(waitlistCounts(d)) })}
            </WarningCard>
          ))}
          {board &&
            todoItems.map((item) => {
              const m = item.match;
              const sides = matchSides(i18n, board, m);
              const draw = board.draws.find((x) => x.id === m.drawId);
              const label = `${draw?.name ?? ""} · ${matchStage(i18n, board, m)} · ${sides.a.text} – ${sides.b.text}`;
              if (item.type === "conflict")
                return (
                  <WarningCard key={`c-${m.id}`} title={tr("conflictTitle", { number: m.number })} action={canEdit ? <Link href={`${base}/planning?match=${m.id}`}>{tr("conflictAction")} →</Link> : null}>
                    {label} — {item.conflicts.map((c) => conflictLabel(i18n, c, { other: otherTime, teamName: (tid) => boardTeamName(i18n, board, tid) })).join(" ")}
                  </WarningCard>
                );
              if (item.type === "report")
                return (
                  <WarningCard key={`r-${m.id}`} title={tr(item.report.status === "disputed" ? "reportDisputedTitle" : "reportPendingTitle", { number: m.number })} action={<Link href={`${base}/matchs/${m.id}`}>{tr("reportAction")} →</Link>}>
                    {label}
                  </WarningCard>
                );
              return (
                <WarningCard key={`s-${m.id}`} title={tr("missingScoreTitle", { number: m.number })} action={<Link href={`${base}/matchs/${m.id}`}>{tr("missingScoreAction")} →</Link>}>
                  {label}
                </WarningCard>
              );
            })}
          {unscheduled > 0 && (
            <WarningCard title={tr("unscheduledTitle", { count: unscheduled })} action={canEdit ? <Link href={`${base}/planning`}>{tr("unscheduledAction")} →</Link> : null}>
              {tr("unscheduledText", { list: scheduledDraws.map((d) => tr("unscheduledItem", { draw: d.name, count: stats[d.id].unscheduled })).join(" · ") })}
            </WarningCard>
          )}
          {emptyDraws.map((d) => (
            <WarningCard
              key={d.id}
              title={tr("emptyTitle", { draw: d.name })}
              action={canEdit ? <Link href={`${base}/tableaux/${d.id}/equipes`}>{tr("emptyAction")} →</Link> : null}
            >
              {tr("emptyText", { kind: d.kind as DrawKind, count: d.teamCount, pools: d.poolCount })}
            </WarningCard>
          ))}
          {todo === 0 && <p className={`${card} p-4 text-sm text-muted`}>{tr("todoNone")}</p>}
        </div>
      </section>
    </div>
  );
}
