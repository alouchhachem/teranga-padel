"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  boardLiveState,
  callTime,
  canScore,
  dayMatches,
  dayProgress,
  drawColor,
  formatDateLong,
  formatScore,
  matchFilterOf,
  matchMatchesQuery,
  matchSides,
  matchStage,
  minutesToTime,
  liveScoreText,
  unscheduledMatches,
  withLiveStatuses,
  type BoardMatch,
  type LiveEntry,
  type MatchFilter,
  type TournamentBoard,
} from "@tournois/core";
import { Link } from "@/i18n/navigation";
import { useCoreI18n } from "@/lib/i18n";
import { useLiveScores } from "@/lib/live";
import { ShareLink, shareHref } from "@/components/share/share-link";
import { StartMatchButton } from "./start-match-button";
import { CloseIcon, card } from "@/components/tournament/ui";
import { createClient } from "@/lib/supabase/client";
import { getCallMarks } from "@tournois/supabase";
import { CallTeamsButton } from "@/components/calls/call-teams-button";

type Authors = Record<string, { scoreBy: string | null; liveBy: string | null }>;

/** Abréviation d'un terrain pour la pastille (« Court 4 » → « C4 », « Central » → « Cen »). */
export function courtShort(name: string): string {
  const digits = name.match(/\d+/)?.[0];
  if (digits) return `${name.trim().charAt(0).toUpperCase()}${digits}`;
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? words.map((w) => w.charAt(0).toUpperCase()).join("").slice(0, 3) : name.trim().slice(0, 3);
}

const DAY_FMT = new Map<string, Intl.DateTimeFormat>();
function dayChip(locale: string, iso: string): { weekday: string; day: string } {
  let f = DAY_FMT.get(locale);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", timeZone: "UTC" });
    DAY_FMT.set(locale, f);
  }
  const d = new Date(`${iso}T12:00:00Z`);
  const parts = f.formatToParts(d);
  return {
    weekday: (parts.find((p) => p.type === "weekday")?.value ?? "").replace(".", "").slice(0, 2).toLocaleUpperCase(locale),
    day: parts.find((p) => p.type === "day")?.value ?? "",
  };
}

/**
 * Page « Matchs & scores » (maquette Matchs-Liste) : matchs du jour, en cours en tête, filtres avec compteurs,
 * recherche d'un joueur, non planifiés en bas ; toucher un match ouvre le choix Score final / LIVE (Match-Choix).
 */
export function MatchesDay({
  board: loaded,
  initialDay,
  base,
  canEnterScores,
  canPlan,
  authors = {},
}: {
  board: TournamentBoard;
  initialDay: string | null;
  base: string;
  canEnterScores: boolean;
  canPlan: boolean;
  /** « Score saisi par Marc » (équipe d'organisation) */
  authors?: Authors;
}) {
  const t = useTranslations("scores.list");
  const i18n = useCoreI18n();
  // Direct (lot 5) : statut et score en direct des matchs, en temps réel.
  const { scores } = useLiveScores(loaded.tournament.id);
  const board = useMemo(() => withLiveStatuses(loaded, scores?.live), [loaded, scores]);
  const days = useMemo(() => board.days.map((d) => d.day), [board.days]);
  const [day, setDay] = useState(initialDay ?? days[0] ?? null);
  const [filter, setFilter] = useState<MatchFilter>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpen] = useState<string | null>(null);
  const open = openId ? (board.matches.find((m) => m.id === openId) ?? null) : null;
  // Matchs déjà appelés (« 📣 13:42 ») : équipe d'organisation.
  const [marks, setMarks] = useState<Record<string, { count: number; lastAt: string }>>({});
  const tournamentId = loaded.tournament.id;
  const loadMarks = useCallback(() => {
    if (!canEnterScores) return;
    getCallMarks(createClient(), tournamentId)
      .then(setMarks)
      .catch(() => undefined);
  }, [canEnterScores, tournamentId]);
  useEffect(() => loadMarks(), [loadMarks]);

  // Jour mémorisé dans l'adresse (retour depuis la saisie d'un score).
  useEffect(() => {
    if (!day) return;
    const url = new URL(window.location.href);
    url.searchParams.set("jour", day);
    window.history.replaceState(window.history.state, "", url);
  }, [day]);

  const { matches, counts } = useMemo(() => (day ? dayMatches(board, day) : { matches: [], counts: { all: 0, live: 0, upcoming: 0, finished: 0 } }), [board, day]);
  const visible = matches.filter((m) => (filter === "all" || matchFilterOf(m) === filter) && matchMatchesQuery(board, m, query));
  const unscheduled = unscheduledMatches(board).filter((m) => matchMatchesQuery(board, m, query));
  const index = day ? days.indexOf(day) : -1;
  const courtName = (id: string | null) => board.courts.find((c) => c.id === id)?.name ?? "";

  // Regroupe par heure ; les matchs en cours forment le premier groupe.
  const groups: { key: string; label: string | null; items: BoardMatch[] }[] = [];
  for (const m of visible) {
    const key = m.status === "in_progress" ? "live" : String(m.start ?? -1);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(m);
    else groups.push({ key, label: m.status === "in_progress" ? null : m.start !== null ? minutesToTime(m.start) : null, items: [m] });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={t("previousDay")}
          disabled={index <= 0}
          onClick={() => setDay(days[index - 1])}
          className="grid size-11 shrink-0 place-items-center rounded-full border border-field bg-card disabled:opacity-40"
        >
          ←
        </button>
        <div className="-my-1 flex min-w-0 grow gap-2 overflow-x-auto py-1" role="tablist" aria-label={t("days")}>
          {days.map((d) => {
            const p = dayProgress(board, d);
            const chip = dayChip(i18n.locale, d);
            const selected = d === day;
            return (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={`${formatDateLong(i18n.locale, d)} · ${t("progress", { done: p.done, total: p.total })}`}
                onClick={() => setDay(d)}
                ref={selected ? (el) => el?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined}
                className={`flex min-w-14 shrink-0 flex-col items-center rounded-[14px] px-2.5 py-1.5 text-xs ${selected ? "bg-accent text-on-accent" : "border border-field bg-card"}`}
              >
                <strong className="font-semibold">
                  {chip.weekday} {chip.day}
                </strong>
                <span className={selected ? "" : "text-muted"}>
                  {p.done}/{p.total}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label={t("nextDay")}
          disabled={index < 0 || index >= days.length - 1}
          onClick={() => setDay(days[index + 1])}
          className="grid size-11 shrink-0 place-items-center rounded-full border border-field bg-card disabled:opacity-40"
        >
          →
        </button>
      </div>
      {day && <h2 className="font-display text-xl">{formatDateLong(i18n.locale, day)}</h2>}

      <label className="flex h-12 items-center gap-2 rounded-full border border-field bg-card px-4">
        <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className="text-muted">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t("search")}
          placeholder={t("searchPlaceholder")}
          className="min-w-0 grow bg-transparent outline-none placeholder:text-placeholder"
        />
      </label>

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("filter")}>
        {(["all", "live", "upcoming", "finished"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={filter === f}
            onClick={() => setFilter(f)}
            className={`min-h-10 rounded-full px-3.5 text-sm font-semibold ${filter === f ? "bg-accent text-on-accent" : "border border-field bg-card"}`}
          >
            {t(`filters.${f}`, { count: counts[f] })}
          </button>
        ))}
      </div>

      {visible.length === 0 && <p className={`${card} p-4 text-sm text-muted`}>{matches.length ? t("noneFiltered") : t("noneToday")}</p>}
      {groups.map((g) => (
        <div key={g.key} className="flex flex-col gap-2.5">
          {g.label && <span className="font-display text-lg text-accent">{g.label}</span>}
          {g.items.map((m) => (
            <MatchRow key={m.id} board={board} match={m} court={courtName(m.courtId)} live={scores?.live} called={marks[m.id]?.lastAt} onOpen={() => setOpen(m.id)} />
          ))}
        </div>
      ))}

      {unscheduled.length > 0 && (
        <section className="mt-2 flex flex-col gap-2.5">
          <h2 className="flex items-baseline justify-between font-display text-xl">
            {t("unscheduled")}
            <span className="font-sans text-[13px] text-muted">{t("unscheduledCount", { count: unscheduled.length })}</span>
          </h2>
          {unscheduled.map((m) => (
            <MatchRow key={m.id} board={board} match={m} court="" live={scores?.live} called={marks[m.id]?.lastAt} onOpen={() => setOpen(m.id)} />
          ))}
        </section>
      )}

      {open && (
        <MatchChoice
          board={board}
          match={open}
          base={base}
          canEnterScores={canEnterScores}
          canPlan={canPlan}
          author={authors[open.id]}
          onCalled={loadMarks}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function MatchRow({
  board,
  match,
  court,
  live: liveScores,
  called,
  onOpen,
}: {
  board: TournamentBoard;
  match: BoardMatch;
  court: string;
  live: Record<string, LiveEntry> | undefined;
  /** Heure du dernier appel des équipes */
  called?: string;
  onOpen: () => void;
}) {
  const t = useTranslations("scores.list");
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const live = match.status === "in_progress";
  const finished = match.status === "finished";
  const winnerA = finished && match.winner && match.winner === match.teamA;
  const winnerB = finished && match.winner && match.winner === match.teamB;
  const liveState = live ? boardLiveState(board, match, liveScores) : null;
  const liveText = liveState && liveState.started ? liveScoreText(i18n, liveState, board.tournament.sport) : "";
  const meta = [
    // Nom complet du terrain (la pastille n'en montre que l'abréviation ; terrain sponsorisé : « Court Teranga Sport »).
    court || null,
    draw?.name,
    matchStage(i18n, board, match),
    live && match.startedAt ? t("since", { time: minutesToTime(sinceMinutes(match.startedAt)) }) : null,
    called && match.status === "scheduled" ? `📣 ${callTime(called)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-center gap-3 rounded-[18px] bg-card p-3.5 text-left transition hover:brightness-[0.98] ${live ? "ring-2 ring-accent" : ""}`}
    >
      <span
        title={court}
        className="grid size-12 shrink-0 place-items-center rounded-[12px] font-display text-sm text-on-accent"
        style={{ background: court ? drawColor(board, match.drawId) : "transparent", color: court ? undefined : "inherit", border: court ? undefined : "1px dashed currentColor" }}
      >
        {court ? courtShort(court) : "—"}
      </span>
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span className={`truncate ${sides.a.place ? "text-muted" : "font-semibold"} ${winnerA ? "text-accent" : ""}`}>{sides.a.text}</span>
        <span className={`truncate ${sides.b.place ? "text-muted" : "font-semibold"} ${winnerB ? "text-accent" : ""}`}>{sides.b.text}</span>
        <span className="truncate text-xs text-muted">{meta}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 text-right">
        <StatusBadge match={match} />
        {finished ? (
          <span className="font-display text-[15px] text-accent">{match.finish === "walkover" ? t("walkover") : formatScore(i18n, match.score, board.tournament.sport)}</span>
        ) : live ? (
          liveText ? (
            <span className="font-display text-[15px] text-accent">{liveText}</span>
          ) : (
            <span className="text-xs text-muted">{t("noScoreYet")}</span>
          )
        ) : match.report ? (
          <span className="text-xs font-semibold text-warning">{t(match.report.status === "disputed" ? "reportDisputed" : "reportPending")}</span>
        ) : null}
      </span>
    </button>
  );
}

/** Minutes locales d'un instant ISO (« depuis 14:05 »). */
function sinceMinutes(iso: string): number {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  return Number(parts.find((p) => p.type === "hour")?.value ?? 0) * 60 + Number(parts.find((p) => p.type === "minute")?.value ?? 0);
}

export function StatusBadge({ match }: { match: Pick<BoardMatch, "status" | "finish"> }) {
  const t = useTranslations("scores.status");
  if (match.status === "in_progress")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-semibold text-danger uppercase">
        <span aria-hidden className="size-1.5 rounded-full bg-danger" />
        {t("live")}
      </span>
    );
  if (match.status === "finished") return <span className="rounded-full bg-foreground/8 px-2 py-0.5 text-[11px] font-semibold uppercase">{t(match.finish === "walkover" ? "walkover" : match.finish === "retired" ? "retired" : "finished")}</span>;
  return <span className="rounded-full bg-foreground/8 px-2 py-0.5 text-[11px] font-semibold uppercase text-muted">{t("upcoming")}</span>;
}

/** Feuille « Score final » / « LIVE scoring » (maquette Match-Choix). */
function MatchChoice({
  board,
  match,
  base,
  canEnterScores,
  canPlan,
  author: initialAuthor,
  onCalled,
  onClose,
}: {
  board: TournamentBoard;
  match: BoardMatch;
  base: string;
  canEnterScores: boolean;
  canPlan: boolean;
  author?: Authors[string];
  onCalled?: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("scores.choice");
  const ta = useTranslations("staff.author");
  // Auteur relu à l'ouverture (le direct peut avoir avancé depuis le chargement de la page).
  const [author, setAuthor] = useState(initialAuthor);
  useEffect(() => {
    if (!canEnterScores) return;
    let cancelled = false;
    createClient()
      .from("match_authors")
      .select("score_by, live_by")
      .eq("match_id", match.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data) setAuthor({ scoreBy: data.score_by, liveBy: data.live_by });
      });
    return () => {
      cancelled = true;
    };
  }, [match.id, match.status, canEnterScores]);
  const authorText =
    match.status === "finished" && author?.scoreBy
      ? ta("score", { name: author.scoreBy })
      : match.status === "in_progress" && author?.liveBy
        ? ta("live", { name: author.liveBy })
        : null;
  const status = useTranslations("scores.status");
  const tShare = useTranslations("share");
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  const ready = canScore(match);
  const kicker = [court, draw?.name, matchStage(i18n, board, match), status(match.status === "in_progress" ? "live" : match.status === "finished" ? "finished" : "upcoming")]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);


  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center lg:items-center" role="presentation">
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-background-deep/80" />
      <div role="dialog" aria-modal="true" aria-label={t("title")} className="relative flex max-h-[90dvh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-[28px] bg-background px-5 pt-3 pb-8 lg:rounded-[28px]">
        <span aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-foreground/20 lg:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{kicker}</span>
            <span className={`font-display text-xl ${sides.a.place ? "text-muted" : ""}`}>{sides.a.text}</span>
            <span className="text-[13px] text-muted">{t("versus")}</span>
            <span className={`font-display text-xl ${sides.b.place ? "text-muted" : ""}`}>{sides.b.text}</span>
          </div>
          <button type="button" aria-label={t("close")} onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-full border border-field">
            <CloseIcon />
          </button>
        </div>
        {match.status === "finished" && (
          <p className="rounded-[14px] bg-glow px-3.5 py-2.5 font-display text-lg">
            {match.finish === "walkover" ? t("walkoverDone") : formatScore(i18n, match.score, board.tournament.sport)}
          </p>
        )}
        {authorText && <p data-testid="match-author" className="-mt-1 text-[13px] text-muted">✍️ {authorText}</p>}
        {match.status === "finished" && ready && (
          <ShareLink href={shareHref(board.tournament.id, { match: match.id }, `${base}/matchs${match.day ? `?jour=${match.day}` : ""}`)} label={tShare("openResult")} />
        )}
        {!ready && <p className="rounded-[14px] border border-warning-line bg-warning-surface px-3.5 py-2.5 text-sm text-warning">{t("teamsUnknown")}</p>}
        {canEnterScores && ready ? (
          <>
            <CallTeamsButton matchId={match.id} court={court ?? null} status={match.status} onCalled={onCalled} />
            <StartMatchButton matchId={match.id} status={match.status} onDone={onClose} />
            <Link href={`${base}/matchs/${match.id}`} onClick={onClose} className="flex items-center gap-3 rounded-[18px] border border-field bg-card p-4 hover:bg-foreground/3">
              <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-glow text-accent">
                <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 11l3 3 8-8" />
                  <path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />
                </svg>
              </span>
              <span className="flex grow flex-col">
                <span className="font-semibold">{match.status === "finished" ? t("correct") : t("final")}</span>
                <span className="text-[13px] text-muted">{t("finalHint")}</span>
              </span>
              <span aria-hidden>›</span>
            </Link>
            {match.status !== "finished" && (
              <Link href={`${base}/matchs/${match.id}/live`} onClick={onClose} className="flex items-center gap-3 rounded-[18px] bg-foreground p-4 text-left text-background transition hover:brightness-110">
                <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-background/15">
                  <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                    <circle cx="12" cy="12" r="2.5" />
                    <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" />
                  </svg>
                </span>
                <span className="flex grow flex-col">
                  <span className="font-display tracking-[1px] uppercase">{match.status === "in_progress" ? t("liveResume") : t("live")}</span>
                  <span className="text-[13px] opacity-80">{t("liveHint")}</span>
                </span>
                <span aria-hidden>›</span>
              </Link>
            )}
            <div className="grid grid-cols-2 gap-2">
              {match.status !== "finished" && (
                <Link href={`${base}/matchs/${match.id}?fin=walkover`} className="flex min-h-11 items-center justify-center rounded-full border border-field bg-card px-3 text-center text-sm font-semibold">
                  {t("walkover")}
                </Link>
              )}
              {canPlan && (
                <Link href={`${base}/planning?match=${match.id}`} className="flex min-h-11 items-center justify-center rounded-full border border-field bg-card px-3 text-center text-sm font-semibold">
                  {match.courtId ? t("changeCourt") : t("schedule")}
                </Link>
              )}
            </div>
          </>
        ) : (
          canPlan && (
            <Link href={`${base}/planning?match=${match.id}`} className="flex min-h-11 items-center justify-center rounded-full border border-field bg-card px-3 text-sm font-semibold">
              {match.courtId ? t("changeCourt") : t("schedule")}
            </Link>
          )
        )}
        <button type="button" onClick={onClose} className="min-h-11 font-semibold">
          {t("cancel")}
        </button>
      </div>
    </div>
  );
}
