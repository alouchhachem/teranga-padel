"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import {
  PUBLIC_REFRESH_SECONDS,
  boardLiveState,
  liveMatches,
  livePeriodLabel,
  liveStatusText,
  matchFormat,
  matchSides,
  matchStage,
  withLiveStatuses,
  type BoardMatch,
  type LiveState,
  type TournamentBoard,
} from "@tournois/core";
import { getPublicTournament, type PublicTournamentData } from "@tournois/supabase";
import { Logo } from "@/components/landing/logo";
import { Link } from "@/i18n/navigation";
import { useCoreI18n } from "@/lib/i18n";
import { useLiveScores, useNow } from "@/lib/live";
import { createClient } from "@/lib/supabase/client";
import { Reactions } from "./reactions";
import { PublicBoard, type Names } from "./scoreboard";

/*
 * Page publique du match en direct sur le site (maquette Live-Public-Web) : le tableau des scores en grand
 * sur toute la largeur, et le choix du match affiché parmi les matchs en direct. Mise à jour en temps réel
 * (Supabase Realtime, relecture toutes les 5 s sinon), sans rechargement. Réactions sous le tableau.
 */

function courtOf(board: TournamentBoard, match: BoardMatch): string {
  return board.courts.find((c) => c.id === match.courtId)?.name ?? "";
}

/** Libellé court d'un match pour le sélecteur : « T4 · Sy / Diop – Zaiat / Saint-Martin ». */
function choiceLabel(i18n: ReturnType<typeof useCoreI18n>, board: TournamentBoard, match: BoardMatch): string {
  const sides = matchSides(i18n, board, match);
  return [courtOf(board, match), `${sides.a.text} – ${sides.b.text}`].filter(Boolean).join(" · ");
}

export function LiveMatchPage({ slug, initial, initialMatchId }: { slug: string; initial: PublicTournamentData; initialMatchId: string | null }) {
  const t = useTranslations("live");
  const i18n = useCoreI18n();
  const [data, setData] = useState(initial);
  const [selected, setSelected] = useState<string | null>(initialMatchId);
  const { scores, ok, receivedAt } = useLiveScores(data.board.tournament.id, { matchId: selected, pollAlways: data.visibility !== "public" });
  const now = useNow(1000);
  const board = useMemo(() => withLiveStatuses(data.board, scores?.live), [data.board, scores]);
  const live = liveMatches(board);
  const match = board.matches.find((m) => m.id === selected) ?? live[0] ?? null;

  // Données du tournoi (nouveaux matchs en direct, résultats) relues toutes les 30 s.
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    const id = setInterval(async () => {
      try {
        const next = await getPublicTournament(supabase, slug);
        if (!cancelled && next.status === "ok") setData(next.data);
      } catch {
        // la page garde ses données
      }
    }, PUBLIC_REFRESH_SECONDS * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [slug]);

  const choose = (id: string) => {
    setSelected(id);
    const url = new URL(window.location.href);
    url.searchParams.set("match", id);
    window.history.replaceState(window.history.state, "", url);
  };

  const golden = match ? scores?.goldenPoint[match.drawId] : undefined;
  const state: LiveState | null = match ? boardLiveState(board, match, scores?.live, golden) : null;
  const format = match ? matchFormat(board, match) : null;
  const names: Names | null = match ? (({ a, b }) => ({ a: a.text, b: b.text }))(matchSides(i18n, board, match)) : null;
  const draw = match ? board.draws.find((d) => d.id === match.drawId) : null;
  const kicker = match ? [courtOf(board, match), draw?.name, matchStage(i18n, board, match)].filter(Boolean).join(" · ") : "";
  const status = state && names && format ? liveStatusText(i18n, state, names, format, board.tournament.sport) : "";
  const period =
    state?.kind === "timed" && format
      ? state.finished
        ? t("finished")
        : state.phase === "before"
          ? t("beforeStart")
          : state.phase === "break"
            ? `${t("halfTime")} · ${livePeriodLabel(i18n, state.segments[state.segments.length - 1], format, board.tournament.sport)}`
            : livePeriodLabel(i18n, state.segments[state.segments.length - 1], format, board.tournament.sport)
      : "";
  const seconds = receivedAt && now ? Math.max(0, Math.round((now - receivedAt) / 1000)) : 0;
  const footer = [t("updated", { seconds }), t("autoRefresh"), state?.kind === "sets" ? t("serveLegend") : null].filter(Boolean).join(" · ");
  const choices = match && !live.some((m) => m.id === match.id) ? [match, ...live] : live;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-x-[18px] gap-y-2 border-b border-line-subtle px-4 py-3 sm:px-10 lg:min-h-[76px]">
        <Logo />
        <span aria-hidden className="hidden h-7 w-px bg-foreground/15 sm:block" />
        <Link href={`/t/${slug}`} className="min-w-0 truncate font-semibold hover:underline">
          {board.tournament.name}
        </Link>
        {live.length > 0 && (
          <span className="flex items-center gap-1.5 rounded-full bg-danger/10 px-3 py-1.5 text-[13px] font-semibold text-danger">
            <span aria-hidden className="size-2 rounded-full bg-[#D92D20]" />
            {t("onAir")}
          </span>
        )}
        <span className="grow" />
        {choices.length > 0 && (
          <div className="flex w-full min-w-0 items-center gap-2.5 lg:w-auto">
            <span className="hidden shrink-0 text-sm font-semibold text-muted sm:inline">{t("shownMatch")}</span>
            <div role="radiogroup" aria-label={t("chooseMatch")} className="flex min-w-0 gap-1.5 overflow-x-auto rounded-full border border-line-subtle bg-card p-1">
              {choices.map((m) => {
                const on = m.id === match?.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => choose(m.id)}
                    className={`h-[38px] shrink-0 rounded-full px-3.5 text-sm font-semibold whitespace-nowrap ${on ? "bg-accent text-on-accent" : "hover:bg-foreground/5"}`}
                  >
                    {choiceLabel(i18n, board, m)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      <main className="flex grow flex-col gap-4 px-4 pt-5 pb-6 sm:px-10 sm:pt-7 sm:pb-8">
        {!ok && <p role="status" className="text-sm text-warning">{t("offlineViewer")}</p>}
        {!match || !names || !format ? (
          <div className="flex grow flex-col items-center justify-center gap-3 text-center">
            <p className="font-display text-2xl">{t("noneLive")}</p>
            <Link href={`/t/${slug}`} className="font-semibold text-accent hover:underline">
              {t("backToTournament")}
            </Link>
          </div>
        ) : !state ? (
          <div className="flex grow flex-col items-center justify-center gap-3 text-center">
            <p className="font-display text-2xl">{kicker}</p>
            <p className="text-muted">{match.status === "finished" ? t("matchFinished") : t("matchUpcoming")}</p>
          </div>
        ) : (
          <>
            <div className="hidden grow flex-col md:flex [&>div]:grow">
              <PublicBoard state={state} names={names} kicker={kicker} aside={status} period={period} now={now + (scores?.clockOffset ?? 0)} footer={footer} size="xl" />
            </div>
            <div className="flex flex-col gap-2 md:hidden">
              <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{kicker}</span>
              <PublicBoard state={state} names={names} kicker={status} period={period} now={now + (scores?.clockOffset ?? 0)} footer={footer} />
            </div>
            <Reactions key={match.id} matchId={match.id} counts={scores?.reactions[match.id]} />
          </>
        )}
      </main>
    </div>
  );
}
