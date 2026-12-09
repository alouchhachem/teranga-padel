"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  DISPLAY_REFRESH_SECONDS,
  PREDICTION_DISPLAY_TOP,
  bandDurationSeconds,
  boardStandings,
  boardTeamName,
  courtsScroll,
  displayCourts,
  displayDay,
  displayScreens,
  displayableUrl,
  formatDateLong,
  formatDateRange,
  formatDateShort,
  formatScore,
  mainSponsor,
  matchSides,
  matchStage,
  minutesToTime,
  partnerGridColumns,
  poolLabel,
  qualificationRule,
  recentResults,
  resultView,
  rotationAt,
  scoreColumns,
  showsSetAndGameDiff,
  signedDiff,
  sponsorsMainFirst,
  sportLabel,
  tickerAnnouncements,
  tickerContent,
  tournamentDayIndex,
  upcomingMatches,
  zonedParts,
  type BoardMatch,
  type CoreI18n,
  type CourtCard,
  type DisplayScreen as Screen,
  type TournamentBoard,
} from "@tournois/core";
import { getDisplayBoard, type DisplayData, type DisplayResult } from "@tournois/supabase";
import { useCoreI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { useLiveScores } from "@/lib/live";
import { boardLiveState, liveDisplay, liveScoreText, withLiveStatuses } from "@tournois/core";
import type { LiveScores } from "@tournois/supabase";
import { SponsorMark } from "@/components/sponsors/sponsor-mark";
import { TournamentLogo } from "@/components/tournament-logo";
import { QrCode } from "./qr-code";

/*
 * Écran TV public (lot 7) : page sans interaction, en rotation automatique, qui se met à jour seule.
 *
 * - Taille : la page fixe la taille de base (1 rem) à 16 px pour 1920×1080 et la fait suivre la taille de
 *   l'écran (`min(0.8333vw, 1.4815vh)`) : tout est en rem, donc identique en 1280×720 et 3840×2160.
 * - Données : rechargées toutes les 20 s (get_display_board) ; en cas d'échec, l'écran garde les dernières
 *   données et l'indique discrètement. Aucun rechargement de page.
 * - Rotation et horloge suivent l'heure (du tournoi, Europe/Paris) : toutes les télés montrent le même écran.
 */

/** Largeur d'une carte de terrain + marge (rem) : sert à la durée d'un tour de bande. */
const CARD_REM = 18.75 + 0.875;

const ROOT_STYLE =
  "html{font-size:min(0.8333vw,1.4815vh);overflow:hidden;cursor:none;scrollbar-width:none}html::-webkit-scrollbar{display:none}body{overflow:hidden;min-height:0}";

export type DisplayScreenProps = {
  slug: string;
  /** Données lues par le serveur (null : lecture impossible, l'écran réessaie). */
  initial: DisplayResult | null;
  /** Instant du premier rendu (serveur), en ms : même rendu côté serveur et navigateur. */
  initialNow: number;
  /** Décalage de l'horloge (paramètre de test `maintenant`), en ms. */
  offsetMs: number;
  /** Page publique du tournoi (QR code). */
  publicUrl: string;
  /** Paramètres de test : durée de chaque écran (s) et écran figé (index). */
  secondsOverride: number | null;
  screenOverride: number | null;
};

export function DisplayScreen(props: DisplayScreenProps) {
  const { slug, initial, initialNow, offsetMs } = props;
  const [result, setResult] = useState<DisplayResult | null>(initial);
  const [offline, setOffline] = useState(false);
  const minute = useMinute(initialNow, offsetMs);

  // Rechargement périodique (une requête à la fois, minuterie unique, annulée au démontage).
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await getDisplayBoard(supabase, slug);
        if (cancelled) return;
        setResult(next);
        setOffline(false);
      } catch {
        if (!cancelled) setOffline(true);
      } finally {
        if (!cancelled) timer = setTimeout(load, DISPLAY_REFRESH_SECONDS * 1000);
      }
    };
    timer = setTimeout(load, initial ? DISPLAY_REFRESH_SECONDS * 1000 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, initial]);

  return (
    <>
      <style>{ROOT_STYLE}</style>
      {result?.status === "ok" ? (
        <Live {...props} data={result.data} minute={minute} offline={offline} />
      ) : (
        <Message kind={result?.status === "unpublished" ? "unpublished" : result ? "notFound" : "loading"} offline={offline} />
      )}
    </>
  );
}

/** Minute courante (ms arrondies), mise à jour à chaque changement de minute. */
function useMinute(initialNow: number, offsetMs: number): number {
  const [minute, setMinute] = useState(() => Math.floor(initialNow / 60_000) * 60_000);
  useEffect(() => {
    const id = setInterval(() => setMinute(Math.floor((Date.now() + offsetMs) / 60_000) * 60_000), 1000);
    return () => clearInterval(id);
  }, [offsetMs]);
  return minute;
}

/** Écran affiché, suivant l'horloge (même écran sur toutes les télés). */
function useRotation(count: number, seconds: number, initialNow: number, offsetMs: number, fixed: number | null): number {
  const [index, setIndex] = useState(() => (fixed ?? rotationAt(count, seconds, initialNow).index));
  useEffect(() => {
    if (fixed !== null) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const r = rotationAt(count, seconds, Date.now() + offsetMs);
      setIndex(r.index);
      if (r.nextInMs !== null) timer = setTimeout(tick, r.nextInMs + 25);
    };
    tick();
    return () => clearTimeout(timer);
  }, [count, seconds, offsetMs, fixed]);
  return count ? (((fixed ?? index) % count) + count) % count : 0;
}

function clockOf(ms: number): { day: string; minutes: number; text: string } {
  const p = zonedParts(new Date(ms));
  const day = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  const minutes = p.hour * 60 + p.minute;
  return { day, minutes, text: minutesToTime(minutes) };
}

/* ---------- Écran du tournoi ---------- */

function Live({
  data,
  minute,
  offline,
  initialNow,
  offsetMs,
  publicUrl,
  secondsOverride,
  screenOverride,
}: DisplayScreenProps & { data: DisplayData; minute: number; offline: boolean }) {
  const t = useTranslations("display");
  const i18n = useCoreI18n();
  const { settings } = data;
  // Score en direct (LIVE scoring, lot 5) : temps réel, et relecture toutes les 5 s (navigateurs de TV).
  const { scores } = useLiveScores(data.board.tournament.id, { pollAlways: true });
  const board = useMemo(() => withLiveStatuses(data.board, scores?.live), [data.board, scores]);
  // Top 5 des pronostiqueurs : tableaux ouverts aux pronostics qui ont des participants.
  const predictionDraws = useMemo(() => data.predictions.draws.filter((d) => d.participants > 0).map((d) => d.drawId), [data.predictions]);
  const sponsorCount = data.sponsors.length;
  const screens = useMemo(() => displayScreens(settings, board, predictionDraws, sponsorCount), [settings, board, predictionDraws, sponsorCount]);
  const index = useRotation(screens.length, secondsOverride ?? settings.screenSeconds, initialNow, offsetMs, screenOverride);
  const screen = screens[index] ?? screens[0];
  const clock = clockOf(minute);
  const day = displayDay(board, clock.day);
  const ctx: Ctx = { t, i18n, board, data, today: clock.day, day, publicUrl, live: scores };

  return (
    <div
      data-theme={settings.theme}
      className="fixed inset-0 flex select-none flex-col overflow-hidden font-sans text-foreground"
      style={{ background: "radial-gradient(circle at 50% 0%, var(--brand-glow) 0, transparent 44rem), linear-gradient(var(--brand-background), var(--brand-background-deep))" }}
    >
      {screen.kind === "poster" ? (
        <Poster ctx={ctx} clock={clock.text} dots={<Dots count={screens.length} index={index} />} />
      ) : (
        <>
          <Header ctx={ctx} screen={screen} clock={clock.text} dots={<Dots count={screens.length} index={index} />} />
          <main key={`${index}-${screen.kind}`} className="flex min-h-0 flex-1 flex-col px-12 py-6">
            {screen.kind === "courts" && <CourtsScreen ctx={ctx} />}
            {screen.kind === "standings" && <StandingsScreen ctx={ctx} drawId={screen.drawId} />}
            {screen.kind === "schedule" && <ScheduleScreen ctx={ctx} />}
            {screen.kind === "results" && <ResultsScreen ctx={ctx} />}
            {screen.kind === "predictions" && <PredictionsScreen ctx={ctx} drawId={screen.drawId} />}
            {screen.kind === "partners" && <PartnersScreen ctx={ctx} />}
          </main>
        </>
      )}
      <BottomBar ctx={ctx} screen={screen} offsetMs={offsetMs} />
      {(offline || data.preview) && (
        <span className="absolute right-4 bottom-[7rem] rounded-full bg-card/90 px-4 py-1.5 text-base font-semibold text-muted">
          {offline ? t("offline") : t("preview")}
        </span>
      )}
    </div>
  );
}

type Ctx = {
  t: ReturnType<typeof useTranslations<"display">>;
  i18n: CoreI18n;
  board: TournamentBoard;
  data: DisplayData;
  /** Jour réel (heure du tournoi) */
  today: string;
  /** Jour dont on montre les terrains */
  day: string | null;
  publicUrl: string;
  /** Direct (LIVE scoring) */
  live: LiveScores | null;
};

function Dots({ count, index }: { count: number; index: number }) {
  const t = useTranslations("display");
  if (count <= 1) return null;
  return (
    <span className="flex items-center gap-2.5" role="img" aria-label={t("screenOf", { index: index + 1, count })}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`h-2 rounded-full transition-all duration-500 ${i === index ? "w-11 bg-accent" : "w-5 bg-foreground/25"}`} />
      ))}
    </span>
  );
}


function Header({ ctx, screen, clock, dots }: { ctx: Ctx; screen: Screen; clock: string; dots: ReactNode }) {
  const { t, i18n, board, today } = ctx;
  const name = board.tournament.name;
  const dayIndex = tournamentDayIndex(board.tournament.startsOn, board.tournament.endsOn, today);
  const dateLine = [formatDateLong(i18n.locale, today), dayIndex ? t("dayOf", dayIndex) : null].filter(Boolean).join(" · ");
  let title = name;
  let subtitle = dateLine;
  if (screen.kind === "standings") {
    const draw = board.draws.find((d) => d.id === screen.drawId);
    const pools = board.pools.filter((p) => p.drawId === screen.drawId).length;
    title = t("standingsTitle", { draw: draw?.name ?? "" });
    subtitle = `${name} · ${t("poolCount", { count: pools })}`;
  } else if (screen.kind === "predictions") {
    const draw = ctx.data.predictions.draws.find((d) => d.drawId === screen.drawId);
    title = t("predictionsTitle");
    subtitle = `${name} · ${t("predictionsSubtitle", { draw: draw?.name ?? "", count: draw?.participants ?? 0 })}`;
  } else if (screen.kind === "schedule" || screen.kind === "results") {
    title = t(screen.kind === "schedule" ? "scheduleTitle" : "resultsTitle");
    subtitle = `${name} · ${dateLine}`;
  }
  return (
    <header className="flex h-28 shrink-0 items-center gap-6 border-b border-line-subtle px-12">
      <TournamentLogo name={name} logoUrl={ctx.data.media.logoUrl} className="size-[4.5rem] text-[1.375rem]" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="truncate font-display text-[2.5rem] leading-none">{title}</h1>
        <span className="truncate text-xl text-muted">{subtitle}</span>
      </div>
      {screen.kind !== "partners" && <PresentedBy ctx={ctx} />}
      {dots}
      <span className="flex shrink-0 items-center gap-3 rounded-2xl bg-[#F4F1E8] py-2 pr-4 pl-2 text-[#0B2423]">
        <QrCode value={ctx.publicUrl} label={t("qr")} className="size-16 rounded-lg" margin={1} />
        <span className="w-[9.5rem] text-base leading-tight font-semibold">{t("qr")}</span>
      </span>
      <span className="font-display text-[3.75rem] leading-none tabular-nums">{clock}</span>
    </header>
  );
}

/* ---------- Terrains (disposition B) ---------- */

function CourtsScreen({ ctx }: { ctx: Ctx }) {
  const { t, board, day } = ctx;
  const cards = displayCourts(board, day);
  const scroll = courtsScroll(cards.length);
  const upcoming = upcomingMatches(board, day).slice(0, 7);
  const results = recentResults(board).slice(0, 7);
  const speed = ctx.data.settings.scrollSpeed;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[1.375rem]">
      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-[1.875rem]">{t("onCourts")}</h2>
          <span className="text-lg text-muted">
            {t("courtCount", { count: cards.length })}
            {scroll ? ` · ${t("scrolling")}` : ""}
          </span>
        </div>
        {cards.length === 0 ? (
          <p className="text-2xl text-muted">{t("noCourts")}</p>
        ) : scroll ? (
          <div
            className="-mx-12 overflow-hidden"
            style={{
              maskImage: "linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent)",
              WebkitMaskImage: "linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent)",
            }}
          >
            <div className="display-band flex w-max pl-12" style={{ "--band-duration": `${bandDurationSeconds(cards.length, CARD_REM, speed)}s` } as CSSProperties}>
              {[...cards, ...cards].map((card, i) => (
                <CourtCardView key={`${card.courtId}-${i < cards.length ? "a" : "b"}`} ctx={ctx} card={card} hidden={i >= cards.length} className="mr-3.5 h-[14.75rem] w-[18.75rem] shrink-0" />
              ))}
            </div>
          </div>
        ) : (
          <div className="grid gap-3.5" style={{ gridTemplateColumns: `repeat(${Math.max(cards.length, 3)}, minmax(0, 1fr))` }}>
            {cards.map((card) => (
              <CourtCardView key={card.courtId} ctx={ctx} card={card} className="h-[14.75rem]" large />
            ))}
          </div>
        )}
      </section>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-7">
        <ListPanel title={t("upcoming")} empty={t("noUpcoming")}>
          {upcoming.map((m) => (
            <UpcomingRow key={m.id} ctx={ctx} match={m} />
          ))}
        </ListPanel>
        <ListPanel title={t("results")} empty={t("noResults")}>
          {results.map((m) => (
            <ResultRow key={m.id} ctx={ctx} match={m} />
          ))}
        </ListPanel>
      </div>
    </div>
  );
}

function CourtCardView({ ctx, card, className, hidden, large }: { ctx: Ctx; card: CourtCard; className: string; hidden?: boolean; large?: boolean }) {
  const { t, i18n, board, today } = ctx;
  const m = card.match;
  const live = card.state === "live";
  const sides = m ? matchSides(i18n, board, m) : null;
  // Score en direct (LIVE scoring) : jeux de chaque set et points du jeu, ou buts / points.
  const state = live && m ? boardLiveState(board, m, ctx.live?.live, ctx.live?.goldenPoint[m.drawId]) : null;
  const display = state?.started ? liveDisplay(state, i18n.t("live.adv")) : null;
  const cols = live && m ? scoreColumns(display?.score ?? m.score, display?.points ?? null) : { a: [], b: [] };
  let meta: string;
  if (live && m) meta = `${drawName(board, m)} · ${matchStage(i18n, board, m)}`;
  else if (m && m.start !== null)
    meta = m.day === today ? t("nextAt", { time: minutesToTime(m.start) }) : t("nextOn", { date: formatDateShort(i18n.locale, m.day!, false), time: minutesToTime(m.start) });
  else meta = ctx.day === today ? t("noMoreToday") : t("noMatchThatDay");
  return (
    <div
      aria-hidden={hidden || undefined}
      className={`flex flex-col gap-1.5 rounded-[1.375rem] bg-card px-[1.125rem] py-4 ${live ? "border-[0.1875rem] border-accent" : ""} ${className}`}
    >
      <span className={`truncate font-display ${large ? "text-[2rem]" : "text-[1.625rem]"}`}>{card.name}</span>
      <span className={`self-start rounded-xl px-2.5 py-1 text-sm font-semibold uppercase ${live ? "bg-live text-white" : "bg-foreground/15"}`}>
        {live ? `● ${t("live")}` : t("free")}
      </span>
      <span className="truncate text-[0.9375rem] text-muted">{meta}</span>
      {sides && (
        <span className="mt-auto flex flex-col gap-1">
          <TeamLine text={sides.a.text} place={sides.a.place} scores={cols.a} strong large={large} />
          <TeamLine text={sides.b.text} place={sides.b.place} scores={cols.b} large={large} />
        </span>
      )}
    </div>
  );
}

function TeamLine({ text, place, scores, strong, large }: { text: string; place: boolean; scores: string[]; strong?: boolean; large?: boolean }) {
  return (
    <span className={`flex items-center justify-between gap-3 ${large ? "text-[1.375rem]" : "text-lg"} ${strong ? "font-semibold" : ""}`}>
      <span className={`min-w-0 truncate ${place ? "text-muted" : ""}`}>{text}</span>
      {/* Emplacement du score en direct (jeux de chaque set, ou buts / points). */}
      <span className="flex shrink-0 gap-2 font-display tabular-nums">
        {scores.map((s, i) => (
          <span key={i} className={i === scores.length - 1 ? "text-accent" : ""}>
            {s}
          </span>
        ))}
      </span>
    </span>
  );
}

function ListPanel({ title, empty, children, columns = 1 }: { title: string; empty: string; children: ReactNode[]; columns?: 1 | 2 }) {
  return (
    <section className="flex min-h-0 flex-col gap-3">
      <h2 className="font-display text-[1.875rem]">{title}</h2>
      <div className="min-h-0 flex-1 overflow-hidden rounded-3xl bg-card px-6 py-1">
        {children.length ? (
          <ul
            className={columns === 2 ? "grid grid-flow-col grid-cols-2 gap-x-12" : "flex flex-col"}
            style={columns === 2 ? { gridTemplateRows: `repeat(${Math.ceil(children.length / 2)}, auto)` } : undefined}
          >
            {children}
          </ul>
        ) : (
          <p className="py-4 text-xl text-muted">{empty}</p>
        )}
      </div>
    </section>
  );
}

const drawName = (board: TournamentBoard, m: BoardMatch) => board.draws.find((d) => d.id === m.drawId)?.name ?? "";
const courtName = (board: TournamentBoard, m: BoardMatch) => board.courts.find((c) => c.id === m.courtId)?.name ?? "";

function UpcomingRow({ ctx, match: m }: { ctx: Ctx; match: BoardMatch }) {
  const { i18n, board, day } = ctx;
  const sides = matchSides(i18n, board, m);
  const meta = [m.day !== day && m.day ? formatDateShort(i18n.locale, m.day, false) : null, courtName(board, m), drawName(board, m)].filter(Boolean).join(" · ");
  return (
    <li className="flex items-center gap-[1.125rem] border-b border-line-subtle py-3 last:border-b-0">
      <span className="w-[5.75rem] shrink-0 font-display text-[1.75rem] text-accent tabular-nums">{m.start !== null ? minutesToTime(m.start) : ""}</span>
      <span className="min-w-0 flex-1 truncate text-xl">
        <strong className={sides.a.place ? "font-normal text-muted" : ""}>{sides.a.text}</strong> – <span className={sides.b.place ? "text-muted" : ""}>{sides.b.text}</span>
      </span>
      <span className="max-w-[40%] shrink-0 truncate text-right text-base text-muted">{meta}</span>
    </li>
  );
}

function ResultRow({ ctx, match: m }: { ctx: Ctx; match: BoardMatch }) {
  const { t, i18n, board } = ctx;
  const r = resultView(i18n, board, m, (id) => boardTeamName(i18n, board, id));
  const score = r.finish === "walkover" ? i18n.t("scores.status.walkover") : r.finish === "retired" ? `${r.score} · ${i18n.t("scores.status.retired")}` : r.score;
  const meta = [drawName(board, m), m.start !== null ? minutesToTime(m.start) : null].filter(Boolean).join(" · ");
  const w = (chunks: ReactNode) => <strong className="text-foreground">{chunks}</strong>;
  return (
    <li className="flex items-center gap-[1.125rem] border-b border-line-subtle py-3 last:border-b-0">
      <span className="min-w-0 flex-1 truncate text-xl text-muted">
        {r.drawn ? t.rich("drew", { a: r.winner, b: r.loser, w }) : t.rich("beat", { winner: r.winner, loser: r.loser, w })}
      </span>
      <span className="shrink-0 font-display text-2xl text-accent tabular-nums">{score}</span>
      <span className="w-[12rem] shrink-0 truncate text-right text-base text-muted">{meta}</span>
    </li>
  );
}

/* ---------- Programme et résultats en plein écran ---------- */

function ScheduleScreen({ ctx }: { ctx: Ctx }) {
  const list = upcomingMatches(ctx.board, ctx.day).slice(0, 16);
  return (
    <ListPanel title={ctx.t("upcoming")} empty={ctx.t("noUpcoming")} columns={2}>
      {list.map((m) => (
        <UpcomingRow key={m.id} ctx={ctx} match={m} />
      ))}
    </ListPanel>
  );
}

function ResultsScreen({ ctx }: { ctx: Ctx }) {
  const list = recentResults(ctx.board).slice(0, 16);
  return (
    <ListPanel title={ctx.t("results")} empty={ctx.t("noResults")} columns={2}>
      {list.map((m) => (
        <ResultRow key={m.id} ctx={ctx} match={m} />
      ))}
    </ListPanel>
  );
}

/* ---------- Top 5 des pronostiqueurs ---------- */

function PredictionsScreen({ ctx, drawId }: { ctx: Ctx; drawId: string }) {
  const { t } = ctx;
  const tp = useTranslations("predictions");
  const draw = ctx.data.predictions.draws.find((d) => d.drawId === drawId);
  const rows = (draw?.leaderboard ?? []).slice(0, PREDICTION_DISPLAY_TOP);
  const prize = ctx.data.predictions.prize;
  return (
    <div className="flex min-h-0 flex-1 gap-10">
      <ol className="flex min-h-0 flex-1 flex-col gap-3">
        {rows.length === 0 && <p className="text-3xl text-muted">{t("predictionsEmpty")}</p>}
        {rows.map((r) => (
          <li key={r.rank} className={`flex items-center gap-8 rounded-3xl px-8 py-5 ${r.rank === 1 ? "bg-accent text-on-accent" : "bg-card"}`}>
            <span className={`w-16 font-display text-[3.5rem] leading-none tabular-nums ${r.rank === 1 ? "" : "text-accent"}`}>{r.rank}</span>
            <span className="min-w-0 flex-1 truncate text-[2.75rem] font-semibold">{r.name}</span>
            <span className="font-display text-[3rem] tabular-nums">{tp("points", { points: r.points })}</span>
          </li>
        ))}
      </ol>
      <aside className="flex w-[28rem] shrink-0 flex-col justify-center gap-6 rounded-3xl bg-card p-8">
        <span aria-hidden className="text-[5rem] leading-none">
          🏆
        </span>
        {prize && <span className="font-display text-[2.25rem] leading-tight">{t("predictionsPrize", { prize })}</span>}
        <span className="text-[1.75rem] text-muted">{t("predictionsCall")}</span>
        <QrCode value={`${ctx.publicUrl}?onglet=pronostics`} label={t("qr")} className="size-48 rounded-2xl bg-[#F4F1E8] p-2" margin={1} />
      </aside>
    </div>
  );
}

/* ---------- Classements d'un tableau ---------- */

function StandingsScreen({ ctx, drawId }: { ctx: Ctx; drawId: string }) {
  const { t, i18n, board } = ctx;
  const tm = useTranslations("matches");
  const draw = board.draws.find((d) => d.id === drawId);
  const standings = boardStandings(board, drawId);
  if (!draw || !standings.length) return <p className="text-3xl text-muted">{t("noPools")}</p>;
  const rule = qualificationRule({ teams: draw.qualifiedCount, pools: Math.max(1, standings.length), qualified: draw.qualifiedCount });
  const setsAndGames = showsSetAndGameDiff(board.tournament.sport);
  const n = standings.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const maxTeams = Math.max(...standings.map((s) => s.rows.length));
  // Taille du texte selon la place : environ 53 rem de haut pour les poules ; une poule occupe
  // ~8,5 rem (titre, en-têtes, marges) + 3,2 rem par équipe. Plus grand s'il y a de la place, plus petit sinon.
  const perRow = (53 - (rows - 1) * 1.5) / rows;
  const scale = Math.max(0.5, Math.min(cols >= 3 ? 1 : 1.5, perRow / (8.5 + 3.2 * maxTeams)));
  const headers = setsAndGames
    ? [tm("playedShort"), tm("winsShort"), tm("lossesShort"), tm("setDiffShort"), tm("gameDiffShort")]
    : [tm("playedShort"), tm("diffShort"), tm("pointsShort")];
  return (
    <div className="grid min-h-0 flex-1 gap-6" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, alignContent: "start", fontSize: `${scale}rem` }}>
      {standings.map((s) => {
        const played = board.matches.filter((m) => m.poolId === s.pool.id);
        const done = played.filter((m) => m.status === "finished").length;
        return (
          <section key={s.pool.id} className="flex min-h-0 flex-col gap-[0.6em] overflow-hidden rounded-[1.75em] bg-card px-[1.5em] py-[1.25em]">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-[1.875em]">{poolLabel(i18n, s.pool.position)}</h2>
              <span className="text-[1.125em] text-muted">{s.complete ? tm("poolDone") : tm("poolProgress", { done, total: played.length })}</span>
            </div>
            <table className="w-full text-[1.375em]">
              <thead>
                <tr className="text-right text-[0.75em] text-muted">
                  <th className="py-1 text-left font-semibold">{tm("team")}</th>
                  {headers.map((h) => (
                    <th key={h} className="w-[3.6em] py-1 pl-[0.6em] font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => {
                  const q = r.rank <= rule.perPool;
                  const values = setsAndGames
                    ? [r.played, r.wins, r.losses, signedDiff(r.mainFor - r.mainAgainst), signedDiff(r.secondFor - r.secondAgainst)]
                    : [r.played, signedDiff(r.mainFor - r.mainAgainst), r.points];
                  const strongCol = setsAndGames ? 1 : 2;
                  return (
                    <tr key={r.teamId} className={`border-t border-line-subtle text-right ${q ? "" : "text-muted"}`}>
                      <td className="max-w-0 truncate py-[0.4em] text-left font-semibold">
                        <span className={`inline-block w-[1.4em] font-display ${q ? "text-accent" : "text-foreground/40"}`}>{r.rank}</span>
                        {boardTeamName(i18n, board, r.teamId)}
                      </td>
                      {values.map((v, i) => (
                        <td key={i} className={`pl-[0.6em] tabular-nums ${i === strongCol ? `font-display ${q ? "text-accent" : ""}` : ""}`}>
                          {v}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}

/* ---------- Affiche ---------- */

function Poster({ ctx, clock, dots }: { ctx: Ctx; clock: string; dots: ReactNode }) {
  const { t, i18n, board, data } = ctx;
  const tr = board.tournament;
  const tm = useTranslations("tournamentMedia");
  const poster = data.media.poster;
  if (poster) {
    // Affiche de l'organisateur à gauche ; logo, QR code et adresse à droite (maquette Logo-Affiche).
    return (
      <div className="relative flex min-h-0 flex-1 items-stretch gap-12 py-10 pr-16 pl-12">
        <span className="absolute top-8 right-12 flex items-center gap-8">
          {dots}
          <span className="font-display text-[3.75rem] leading-none tabular-nums">{clock}</span>
        </span>
        <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- image publique du bucket, déjà réduite (2000 px) */}
          <img src={poster.url} alt={tm("posterAlt", { tournament: tr.name })} className="max-h-full max-w-full rounded-[1.5rem] object-contain" />
        </div>
        <div className="flex w-[30rem] shrink-0 flex-col justify-center gap-7 pt-16">
          <TournamentLogo name={tr.name} logoUrl={data.media.logoUrl} className="size-[9rem] text-[2.75rem]" />
          <span className="font-display text-[2.75rem] leading-[1.05]">{t("qr")}</span>
          <span className="w-fit rounded-[1.5rem] bg-[#F4F1E8] p-4">
            <QrCode value={ctx.publicUrl} label={t("qr")} className="size-[15rem]" margin={1} />
          </span>
          <span className="text-[1.375rem] font-semibold break-all text-muted">{displayableUrl(ctx.publicUrl)}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex min-h-0 flex-1 items-center gap-20 px-24">
      <span className="absolute top-8 right-12 flex items-center gap-8">
        {dots}
        <span className="font-display text-[3.75rem] leading-none tabular-nums">{clock}</span>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <TournamentLogo name={tr.name} logoUrl={data.media.logoUrl} className="size-[8rem] text-[2.5rem]" />
        <span className="text-[1.75rem] font-semibold tracking-[0.1em] text-accent uppercase">{sportLabel(i18n, tr.sport)}</span>
        <h1 className="font-display text-[6.5rem] leading-[0.95] break-words">{tr.name}</h1>
        <p className="text-[2.5rem] font-semibold">{formatDateRange(i18n, tr.startsOn, tr.endsOn)}</p>
        <p className="text-[2rem] text-muted">
          {data.venue} · {data.city}
        </p>
      </div>
      <div className="flex w-[26rem] shrink-0 flex-col items-center gap-5 rounded-[2rem] bg-[#F4F1E8] p-8 text-center text-[#0B2423]">
        <QrCode value={ctx.publicUrl} label={t("qr")} className="size-[22rem]" />
        <span className="font-display text-[1.75rem] leading-tight">{t("qr")}</span>
        <span className="text-xl font-semibold break-all">{displayableUrl(ctx.publicUrl)}</span>
      </div>
    </div>
  );
}

/* ---------- Bandeau ---------- */

function Ticker({ ctx, tall = false }: { ctx: Ctx; tall?: boolean }) {
  const { t, i18n, board, data } = ctx;
  const content = tickerContent(board, data.settings);
  // Annonce des réglages de l'écran, puis annonces envoyées aux participants (appels et annonces).
  const announcements = tickerAnnouncements(data.settings.announcement, data.announcements ?? []);
  const outer = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const signature = [...content.live.map((m) => m.id + JSON.stringify(m.score) + (ctx.live?.live[m.id]?.revision ?? 0)), ...content.results.map((m) => m.id), ...announcements].join("|");

  // Défilement seulement si le texte dépasse la largeur de l'écran ; vitesse constante (6 rem/s).
  useEffect(() => {
    const o = outer.current;
    const f = first.current;
    if (!o || !f) return;
    const measure = () => {
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setDuration(f.scrollWidth > o.clientWidth ? Math.max(15, Math.round(f.scrollWidth / root / 6)) : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(o);
    return () => ro.disconnect();
  }, [signature]);

  if (!content.live.length && !content.results.length && !announcements.length) return null;
  const w = (chunks: ReactNode) => <strong>{chunks}</strong>;
  const segments: { label: string; items: ReactNode[] }[] = [];
  if (content.live.length)
    segments.push({
      label: t("liveTicker"),
      items: content.live.map((m) => {
        const sides = matchSides(i18n, board, m);
        const state = boardLiveState(board, m, ctx.live?.live, ctx.live?.goldenPoint[m.drawId]);
        const score = state?.started ? ` ${liveScoreText(i18n, state, board.tournament.sport)}` : m.score ? ` ${formatScore(i18n, m.score, board.tournament.sport)}` : "";
        return `${courtName(board, m)} · ${sides.a.text} – ${sides.b.text}${score}`;
      }),
    });
  if (content.results.length)
    segments.push({
      label: t("resultsTicker"),
      items: content.results.map((m) => {
        const r = resultView(i18n, board, m, (id) => boardTeamName(i18n, board, id));
        const score = r.finish === "walkover" ? i18n.t("scores.status.walkover") : r.score;
        return (
          <>
            {r.drawn ? t.rich("drew", { a: r.winner, b: r.loser, w }) : t.rich("beat", { winner: r.winner, loser: r.loser, w })} {score}
          </>
        );
      }),
    });
  if (announcements.length) segments.push({ label: t("announcement"), items: announcements });

  const group = (hidden: boolean) => (
    <div ref={hidden ? undefined : first} aria-hidden={hidden || undefined} className="flex h-full shrink-0 items-stretch">
      {segments.map((s) => (
        <span key={s.label} className="flex items-stretch">
          <span className="flex items-center bg-on-accent px-7 font-display tracking-[0.06em] text-accent uppercase">{s.label}</span>
          <span className="flex items-center gap-8 px-7 font-semibold">
            {s.items.map((item, i) => (
              <span key={i} className="flex items-center gap-8">
                {i > 0 && <span aria-hidden>·</span>}
                <span>{item}</span>
              </span>
            ))}
          </span>
        </span>
      ))}
    </div>
  );
  return (
    <div ref={outer} className={`flex shrink-0 overflow-hidden bg-accent whitespace-nowrap text-on-accent ${tall ? "h-[6.5rem] text-[1.625rem]" : "h-[4.5rem] text-[1.375rem]"}`}>
      <div className={`flex h-full ${duration ? "display-ticker w-max" : ""}`} style={duration ? ({ "--ticker-duration": `${duration}s` } as CSSProperties) : undefined}>
        {group(false)}
        {duration ? group(true) : null}
      </div>
    </div>
  );
}

/* ---------- Sponsors ---------- */

/** Bas de l'écran avec des sponsors : bandeau (scores, annonce) 30 s, puis « Nos partenaires » 15 s, selon l'horloge. */
const BAND_PHASES = { ticker: 30, partners: 15 } as const;
/** Vitesse de défilement des logos (rem par seconde). */
const PARTNERS_SPEED_REM = 5;

/** Préférence « réduire les animations » du navigateur (aucun défilement ni fondu). */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** Phase du bas de l'écran (même phase sur toutes les télés) : true = « Nos partenaires ». */
function usePartnersPhase(alternate: boolean, offsetMs: number): boolean {
  const cycle = BAND_PHASES.ticker + BAND_PHASES.partners;
  const phase = (ms: number) => Math.floor(ms / 1000) % cycle >= BAND_PHASES.ticker;
  const [partners, setPartners] = useState(false);
  useEffect(() => {
    if (!alternate) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = Date.now() + offsetMs;
      setPartners(phase(now));
      const second = Math.floor(now / 1000) % cycle;
      const next = second >= BAND_PHASES.ticker ? cycle - second : BAND_PHASES.ticker - second;
      timer = setTimeout(tick, next * 1000 - (now % 1000) + 25);
    };
    tick();
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `phase` ne dépend que de constantes
  }, [alternate, offsetMs, cycle]);
  return alternate && partners;
}

/**
 * Bas de l'écran : le bandeau existant (scores en direct, derniers résultats, annonce) et le bandeau « Nos
 * partenaires » (option « bandeau » et au moins un sponsor) se partagent la même place, en alternance (30 s / 15 s,
 * fondu ; sans fondu si les animations sont réduites). Un seul des deux a du contenu : il reste affiché. Sur
 * l'écran « Partenaires », le bandeau des logos serait en double : seul le bandeau des scores reste.
 */
function BottomBar({ ctx, screen, offsetMs }: { ctx: Ctx; screen: Screen; offsetMs: number }) {
  const { board, data } = ctx;
  const content = tickerContent(board, data.settings);
  const hasTicker = content.live.length > 0 || content.results.length > 0 || tickerAnnouncements(data.settings.announcement, data.announcements ?? []).length > 0;
  const hasPartners = data.sponsorDisplay.band && data.sponsors.length > 0 && screen.kind !== "partners";
  const reduced = useReducedMotion();
  const partnersPhase = usePartnersPhase(hasTicker && hasPartners, offsetMs);
  if (!hasPartners) return <Ticker ctx={ctx} />;
  if (!hasTicker) return <PartnersBand ctx={ctx} reduced={reduced} />;
  const fade = reduced ? "" : "transition-opacity duration-700";
  return (
    <div data-phase={partnersPhase ? "partners" : "ticker"} className="relative h-[6.5rem] shrink-0">
      <div aria-hidden={partnersPhase || undefined} className={`absolute inset-0 ${fade} ${partnersPhase ? "opacity-0" : "opacity-100"}`}>
        <Ticker ctx={ctx} tall />
      </div>
      <div aria-hidden={!partnersPhase || undefined} className={`absolute inset-0 ${fade} ${partnersPhase ? "opacity-100" : "opacity-0"}`}>
        <PartnersBand ctx={ctx} reduced={reduced} />
      </div>
    </div>
  );
}

/** « NOS PARTENAIRES » + logos (principal en tête) qui défilent s'ils dépassent la largeur (maquette Ecran-Sponsors). */
function PartnersBand({ ctx, reduced }: { ctx: Ctx; reduced: boolean }) {
  const { t, data } = ctx;
  const list = sponsorsMainFirst(data.sponsors);
  const outer = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const signature = list.map((s) => s.id + (s.logoUrl ?? "")).join("|");
  useEffect(() => {
    const o = outer.current;
    const f = first.current;
    if (!o || !f || reduced) {
      setDuration(null);
      return;
    }
    const measure = () => {
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setDuration(f.scrollWidth > o.clientWidth ? Math.max(12, Math.round(f.scrollWidth / root / PARTNERS_SPEED_REM)) : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(o);
    return () => ro.disconnect();
  }, [signature, reduced]);
  // Sans animation : tous les logos tiennent dans la largeur (vignettes réduites).
  const tile = reduced ? "h-16 min-w-0 max-w-[12rem] flex-1 rounded-2xl px-3 py-2" : "h-16 w-[12rem] shrink-0 rounded-2xl px-3 py-2";
  const group = (hidden: boolean) => (
    <div ref={hidden ? undefined : first} aria-hidden={hidden || undefined} className={`flex items-center gap-7 ${reduced ? "w-full min-w-0" : "shrink-0 pr-7"}`}>
      {list.map((s) => (
        <SponsorMark key={s.id} sponsor={s} decorative={hidden} className={tile} textClassName="text-[1.375rem]" />
      ))}
    </div>
  );
  return (
    <div className="flex h-[6.5rem] shrink-0 items-center gap-7 overflow-hidden bg-[#F4F1E8] pl-12 text-[#0B2423]">
      <span className="shrink-0 font-display text-[1.375rem] tracking-[0.06em] text-[#0F6B3A] uppercase">{t("partnersBand")}</span>
      <span aria-hidden className="h-12 w-0.5 shrink-0 bg-[#0B2423]/15" />
      <div ref={outer} className={`flex min-w-0 flex-1 overflow-hidden ${reduced ? "pr-12" : ""}`}>
        <div className={`flex ${duration ? "display-ticker w-max" : "min-w-0 flex-1"}`} style={duration ? ({ "--ticker-duration": `${duration}s` } as CSSProperties) : undefined}>
          {group(false)}
          {duration ? group(true) : null}
        </div>
      </div>
    </div>
  );
}

/** « Présenté par » + logo du sponsor principal, dans l'en-tête (option « en-tête »). */
function PresentedBy({ ctx }: { ctx: Ctx }) {
  const main = ctx.data.sponsorDisplay.header ? mainSponsor(ctx.data.sponsors) : null;
  if (!main) return null;
  return (
    <span className="flex shrink-0 items-center gap-4 rounded-[1.375rem] bg-foreground/8 py-2.5 pr-3 pl-5">
      <span className="max-w-[6rem] text-right text-lg leading-tight text-muted">{ctx.t("presentedBy")}</span>
      <SponsorMark sponsor={main} className="h-16 w-[13rem] rounded-2xl px-3 py-2" textClassName="text-[1.5rem]" />
    </span>
  );
}

/** Écran « Partenaires » : « Merci à nos partenaires », le principal en grand, puis la grille (maquette Ecran-Partenaires). */
function PartnersScreen({ ctx }: { ctx: Ctx }) {
  const { t, data } = ctx;
  const main = mainSponsor(data.sponsors);
  const others = data.sponsors.filter((s) => s !== main);
  const columns = partnerGridColumns(others.length);
  const rows = Math.max(1, Math.ceil(others.length / columns));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-7 pt-3">
      <h2 className="text-center font-display text-[3.25rem] leading-none">{t("partnersTitle")}</h2>
      {main && (
        <div className={`flex shrink-0 flex-col items-center justify-center gap-4 rounded-[2.25rem] bg-[#F4F1E8] text-[#0B2423] ${others.length ? "h-[15.5rem]" : "min-h-0 flex-1"}`}>
          <span className="text-[1.375rem] font-semibold tracking-[0.12em] text-[#3E504D] uppercase">{t("mainPartner")}</span>
          <SponsorMark sponsor={main} plain className={`${others.length ? "h-[9rem]" : "h-[20rem]"} w-[44rem] max-w-[90%] rounded-[1.75rem] px-6 py-3`} textClassName="text-[3.5rem]" />
        </div>
      )}
      {others.length > 0 && (
        <div className="grid min-h-0 flex-1 gap-6" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {others.map((s) => (
            <div key={s.id} className="flex min-h-0 items-center justify-center rounded-[2rem] bg-[#F4F1E8] p-5">
              <SponsorMark sponsor={s} plain className="h-full max-h-[9rem] w-full max-w-[26rem] rounded-[1.5rem] px-4 py-3" textClassName="text-[2.25rem]" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Messages ---------- */

function Message({ kind, offline }: { kind: "unpublished" | "notFound" | "loading"; offline: boolean }) {
  const t = useTranslations("display");
  const locale = useLocale();
  return (
    <div
      data-theme="stade"
      lang={locale}
      className="fixed inset-0 grid place-items-center px-16 text-center text-foreground"
      style={{ background: "radial-gradient(circle at 50% 0%, var(--brand-glow) 0, transparent 44rem), linear-gradient(var(--brand-background), var(--brand-background-deep))" }}
    >
      {kind !== "loading" && (
        <div className="flex max-w-[64rem] flex-col items-center gap-6">
          <h1 className="font-display text-[4.5rem] leading-none">{t(kind === "unpublished" ? "unpublishedTitle" : "notFoundTitle")}</h1>
          <p className="text-[2rem] text-muted">{t(kind === "unpublished" ? "unpublishedText" : "notFoundText")}</p>
        </div>
      )}
      {offline && <span className="absolute right-6 bottom-6 text-xl text-muted">{t("offline")}</span>}
    </div>
  );
}
