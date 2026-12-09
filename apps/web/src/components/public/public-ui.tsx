"use client";

import { useTranslations } from "next-intl";
import {
  boardLiveState,
  formatScore,
  liveDisplay,
  intlTag,
  matchSides,
  matchStage,
  minutesToTime,
  parseIsoDate,
  scoreColumns,
  type BoardMatch,
  type CoreI18n,
  type TournamentBoard,
} from "@tournois/core";
import { useLiveContext } from "@/components/live/live-context";
import { ShareLink } from "@/components/share/share-link";
import { Link } from "@/i18n/navigation";

/*
 * Briques de la page publique (lot 6) : cartes « En direct », lignes de match, dates courtes.
 * Couleurs uniquement via les classes du thème (le thème peut être imposé par l'organisateur).
 */

/** « sam. 14 » (choix du jour). */
export function shortDay(locale: string, iso: string): string {
  return new Intl.DateTimeFormat(intlTag(locale), { weekday: "short", day: "numeric", timeZone: "UTC" }).format(parseIsoDate(iso));
}

/** « samedi 14 novembre » (titre du programme). */
export function longDay(locale: string, iso: string): string {
  return new Intl.DateTimeFormat(intlTag(locale), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(parseIsoDate(iso));
}

/** Tableau et phase du match : « P500 Hommes · Quart de finale 2 ». */
export function stageLine(i18n: CoreI18n, board: TournamentBoard, match: BoardMatch): string {
  const draw = board.draws.find((d) => d.id === match.drawId)?.name;
  return [draw, matchStage(i18n, board, match)].filter(Boolean).join(" · ");
}

export function courtName(board: TournamentBoard, match: Pick<BoardMatch, "courtId">): string {
  return board.courts.find((c) => c.id === match.courtId)?.name ?? "";
}

/** Score d'un match terminé (« 6-2 7-6 », « Forfait »). */
export function resultText(i18n: CoreI18n, board: TournamentBoard, match: BoardMatch): string {
  if (match.finish === "walkover") return i18n.t("scores.status.walkover");
  return formatScore(i18n, match.score, board.tournament.sport);
}

/**
 * Carte « En direct » (maquette Public-Web) : terrain, tableau et phase, les deux équipes et les colonnes du
 * score en direct (LIVE scoring, lot 5 : sets, jeux et points, ou buts), point vert = service. Mène à la page
 * du match en direct.
 */
export function LiveCard({ i18n, board, match }: { i18n: CoreI18n; board: TournamentBoard; match: BoardMatch }) {
  const t = useTranslations("publicPage");
  const tl = useTranslations("live");
  const { scores, slug } = useLiveContext();
  const sides = matchSides(i18n, board, match);
  const state = boardLiveState(board, match, scores?.live, scores?.goldenPoint[match.drawId]);
  const display = state && state.started ? liveDisplay(state, tl("adv")) : null;
  const columns = scoreColumns(display?.score ?? match.score, display?.points ?? null);
  const empty = columns.a.length === 0;
  const body = (
    <>
      <span className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-[13px] font-semibold">
        <span className="text-live">● {t("liveOn", { court: courtName(board, match) || "—" })}</span>
        <span className="min-w-0 truncate opacity-75">{stageLine(i18n, board, match)}</span>
      </span>
      {(["a", "b"] as const).map((side) => (
        <span key={side} className="flex items-center justify-between gap-3 text-[17px]">
          <span className={`flex min-w-0 items-center gap-2 ${sides[side].place ? "opacity-70" : ""}`}>
            {display && <span aria-hidden className={`size-2 shrink-0 rounded-full ${display.server === side ? "bg-live" : "bg-transparent"}`} />}
            <span className="truncate">{sides[side].text}</span>
          </span>
          <span className="flex shrink-0 gap-2 font-display">
            {empty ? (
              <span className="opacity-60">–</span>
            ) : (
              columns[side].map((value, i) => (
                <span key={i} className={display?.points && i === columns[side].length - 1 ? "min-w-8 rounded-md bg-background/15 px-1.5 text-center" : ""}>
                  {value}
                </span>
              ))
            )}
          </span>
        </span>
      ))}
      {empty && <span className="text-xs opacity-60">{t("liveScoreSoon")}</span>}
      {slug && <span className="self-end text-[13px] font-semibold opacity-80">{tl("watch")} ›</span>}
    </>
  );
  const className = "flex min-w-0 flex-col gap-2.5 rounded-[20px] bg-foreground p-4 text-background sm:p-[18px]";
  if (!slug) return <div className={className}>{body}</div>;
  return (
    <Link href={`/t/${slug}/direct?match=${match.id}`} className={`${className} transition hover:brightness-110`}>
      {body}
    </Link>
  );
}

/** Ligne compacte d'un match (listes « À venir », « Résultats du jour », téléphone). */
export function MatchLine({
  i18n,
  board,
  match,
  showScore,
  share,
}: {
  i18n: CoreI18n;
  board: TournamentBoard;
  match: BoardMatch;
  showScore: boolean;
  share?: { href: string; label: string } | null;
}) {
  const sides = matchSides(i18n, board, match);
  const done = match.status === "finished";
  const time = match.start !== null ? minutesToTime(match.start) : "—";
  const meta = [courtName(board, match), stageLine(i18n, board, match)].filter(Boolean).join(" · ");
  return (
    <div className="flex items-center gap-3 px-3.5 py-3">
      {!done && <span className="w-[52px] shrink-0 font-display text-[17px]">{time}</span>}
      <span className="flex min-w-0 grow flex-col text-sm">
        <strong className={`truncate ${done && match.winner === match.teamA ? "text-accent" : ""} ${sides.a.place ? "font-normal text-muted" : ""}`}>{sides.a.text}</strong>
        <span className={`truncate ${done ? (match.winner === match.teamB ? "font-semibold text-accent" : "text-muted") : sides.b.place ? "text-muted" : ""}`}>{sides.b.text}</span>
        <span className="truncate text-xs text-muted">{meta}</span>
      </span>
      {match.status === "in_progress" && <LiveBadgeLink match={match} className="shrink-0 text-[13px]" />}
      {done && showScore && <span className="shrink-0 text-right font-display text-accent">{resultText(i18n, board, match)}</span>}
      {share && <ShareLink variant="icon" href={share.href} label={share.label} className="-mr-2" />}
    </div>
  );
}

/** « ● En direct » : lien vers la page du match en direct (lot 5). */
export function LiveBadgeLink({ match, className = "" }: { match: Pick<BoardMatch, "id">; className?: string }) {
  const t = useTranslations("publicPage");
  const { slug } = useLiveContext();
  const label = <>● {t("statusLive")}</>;
  if (!slug) return <span className={`font-semibold text-live ${className}`}>{label}</span>;
  return (
    <Link href={`/t/${slug}/direct?match=${match.id}`} className={`font-semibold text-live underline-offset-2 hover:underline ${className}`}>
      {label}
    </Link>
  );
}
