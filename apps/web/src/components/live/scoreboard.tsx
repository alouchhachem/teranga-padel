"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { liveClock, livePointLabels, type LiveSetsState, type LiveState, type LiveTimedState, type ScoreRow, type Side } from "@tournois/core";

/*
 * Tableaux des scores du LIVE (maquettes Live-Scoring, Live-Scoring-Web, Live-Public, Live-Public-Web,
 * Live-Foot-Mobile) : tableau vert foncé (thème « Vert stade » imposé au bloc), point vert = service,
 * points du jeu dans une pastille de l'accent.
 */

export type Names = Record<Side, string>;
const SIDES = ["a", "b"] as const;

/** Points de l'unité en cours (pastille) : jeu, tie-break ou set en points ; ✓ pour le vainqueur. */
function pill(state: LiveSetsState, side: Side, adv: string): string {
  if (state.finished) return state.winner === side ? "✓" : "";
  const labels = livePointLabels(state, adv);
  return labels[side === "a" ? 0 : 1];
}

/** L'équipe mène dans l'unité en cours (pastille en couleur). */
function leads(state: LiveSetsState, side: Side): boolean {
  if (state.finished) return state.winner === side;
  const [a, b] = state.points;
  return side === "a" ? a > b : b > a;
}

function Dot({ on, size = "size-2" }: { on: boolean; size?: string }) {
  const t = useTranslations("live");
  return <span aria-label={on ? t("servingDot") : undefined} role={on ? "img" : undefined} className={`${size} shrink-0 rounded-full ${on ? "bg-accent" : "bg-transparent"}`} />;
}

/**
 * Tableau de l'arbitre : équipe, sets terminés, jeux du set en cours, points (pastille).
 * `header` : ligne ÉQUIPES / SETS / JEUX / POINTS (grand écran).
 */
export function RefereeBoard({ state, names, status, header = false, large = false }: { state: LiveSetsState; names: Names; status: string; header?: boolean; large?: boolean }) {
  const t = useTranslations("live");
  const adv = t("adv");
  const cols = large ? "grid-cols-[minmax(0,1fr)_90px_56px_76px]" : "grid-cols-[minmax(0,1fr)_auto_28px_52px]";
  return (
    <div data-theme="stade" className={`flex flex-col overflow-hidden bg-background text-foreground ring-1 ring-foreground/10 ${large ? "gap-2.5 rounded-[28px] px-6 py-[22px]" : "rounded-[20px]"}`}>
      {header && (
        <div className={`grid ${cols} gap-2 text-center text-xs font-semibold tracking-[1px] text-foreground/60`}>
          <span className="text-left">{t("colTeams")}</span>
          <span>{t("colSets")}</span>
          <span>{t("colGames")}</span>
          <span>{t("colPoints")}</span>
        </div>
      )}
      {SIDES.map((side) => {
        const i = side === "a" ? 0 : 1;
        const sets = state.sets.map((s) => s.games[i]).join(" ");
        const games = state.finished || state.mode === "points" ? "" : String(state.games[i]);
        return (
          <div key={side} className={`grid ${cols} items-center gap-2 text-center ${large ? "" : "border-b border-foreground/10 px-3.5 py-3"}`}>
            <span className={`flex min-w-0 items-center gap-2 text-left font-semibold ${large ? "gap-2.5 text-xl" : "text-[15px]"}`}>
              <Dot on={!state.finished && state.server === side} size={large ? "size-2.5" : "size-2"} />
              <span className={large ? "min-w-0 break-words" : "truncate"}>{names[side]}</span>
            </span>
            <span className={`font-display text-foreground/70 ${large ? "text-2xl tracking-[6px]" : "text-base tracking-[4px]"}`}>{sets}</span>
            <span className={`font-display ${large ? "text-[34px]" : "text-xl"}`}>{games}</span>
            <span
              className={`flex items-center justify-center rounded-[10px] font-display ${large ? "h-[60px] rounded-[14px] text-[32px]" : "h-10 text-xl"} ${
                leads(state, side) || !state.finished ? "bg-accent text-on-accent" : "bg-foreground/10"
              }`}
            >
              {pill(state, side, adv)}
            </span>
          </div>
        );
      })}
      <span role="status" className={large ? "text-sm font-semibold text-accent" : "px-3.5 py-2 text-xs text-foreground/70"}>
        {status}
      </span>
    </div>
  );
}

/** Nombre de colonnes de sets à montrer (sets du format, ou au moins ceux joués). */
function setColumns(state: LiveSetsState): ScoreRow[] {
  return state.rows.slice(0, Math.max(state.rows.length, state.sets.length + 1));
}

/**
 * Tableau public à colonnes de sets (maquettes Live-Public / Live-Public-Web) : SET 1, SET 2… puis POINTS.
 * `size` : carte de l'app / page du match (md) ou tableau plein écran du site (xl).
 */
export function SetsColumnsBoard({ state, names, kicker, aside, footer, size = "md" }: { state: LiveSetsState; names: Names; kicker: ReactNode; aside?: ReactNode; footer?: ReactNode; size?: "md" | "xl" }) {
  const t = useTranslations("live");
  const adv = t("adv");
  const columns = setColumns(state);
  const xl = size === "xl";
  const grid = { gridTemplateColumns: `minmax(0,1fr) repeat(${columns.length}, ${xl ? "minmax(0,8.125rem)" : "40px"}) ${xl ? "minmax(0,12.5rem)" : "56px"}` };
  const current = state.finished ? -1 : state.sets.length;
  return (
    <div data-theme="stade" className={`flex flex-col bg-background text-foreground ring-1 ring-foreground/10 ${xl ? "justify-center gap-[1.625rem] rounded-[2.25rem] px-14 py-10" : "gap-3.5 rounded-[24px] p-5"}`}>
      {xl && (
        <div className="flex items-baseline justify-between gap-6 text-[1.375rem] font-semibold">
          <span className="min-w-0 truncate text-foreground/70">{kicker}</span>
          {aside && <span className="shrink-0 text-accent">{aside}</span>}
        </div>
      )}
      <div className={`grid items-center text-center font-semibold text-foreground/60 ${xl ? "gap-4 text-lg tracking-[2px]" : "gap-1.5 text-[11px] tracking-[1px]"}`} style={grid}>
        <span className="truncate text-left">{xl ? t("colTeams") : kicker}</span>
        {columns.map((_, k) => (
          <span key={k}>{t("colSet", { number: k + 1 })}</span>
        ))}
        <span>{t("colPoints")}</span>
      </div>
      {SIDES.map((side) => {
        const i = side === "a" ? 0 : 1;
        return (
          <div key={side} className={`grid items-center text-center ${xl ? "gap-4 border-t border-foreground/10 py-2.5" : "gap-1.5"}`} style={grid}>
            <span className={`flex min-w-0 items-center text-left font-semibold ${xl ? "gap-[1.125rem] text-[clamp(1.75rem,3.6vw,3.25rem)] leading-[1.1]" : "gap-2 text-base"}`}>
              <Dot on={!state.finished && state.server === side} size={xl ? "size-[1.125rem]" : "size-2"} />
              <span className="min-w-0 break-words">{names[side]}</span>
            </span>
            {columns.map((_, k) => {
              const done = state.sets[k];
              const value = done ? String(done.games[i]) : k === current && state.mode !== "points" ? String(state.games[i]) : "–";
              const tone = done ? (k === state.sets.length - 1 && state.finished ? "text-foreground" : "text-foreground/70") : k === current ? "text-foreground" : "text-foreground/20";
              return (
                <span key={k} className={`font-display ${tone} ${xl ? "text-[clamp(2.5rem,5vw,4.5rem)]" : k === current ? "text-[26px]" : "text-[22px]"}`}>
                  {value}
                  {done?.tiebreak && done.games[i] < done.games[1 - i] && <sup className={`ml-0.5 font-sans font-semibold text-foreground/60 ${xl ? "text-xl" : "text-[10px]"}`}>{done.tiebreak[i]}</sup>}
                </span>
              );
            })}
            <span
              className={`flex items-center justify-center font-display ${xl ? "h-[8.75rem] rounded-[1.625rem] text-[clamp(3rem,5.5vw,5rem)]" : "h-11 rounded-xl text-[22px]"} ${
                leads(state, side) ? "bg-accent text-on-accent" : "bg-foreground/12"
              }`}
            >
              {pill(state, side, adv)}
            </span>
          </div>
        );
      })}
      {footer && <span className={xl ? "text-lg text-foreground/60" : "text-xs text-foreground/60"}>{footer}</span>}
    </div>
  );
}

/** Tableau d'un sport chronométré : période, équipes et score, chrono, tirs au but. */
export function TimedBoard({
  state,
  names,
  period,
  now,
  controls,
  footer,
  size = "md",
}: {
  state: LiveTimedState;
  names: Names;
  period: string;
  now: number;
  controls?: ReactNode;
  footer?: ReactNode;
  size?: "md" | "xl";
}) {
  const clock = liveClock(state, now);
  const xl = size === "xl";
  return (
    <div data-theme="stade" className={`flex flex-col items-center bg-background text-foreground ring-1 ring-foreground/10 ${xl ? "justify-center gap-6 rounded-[2.25rem] px-14 py-10" : "gap-2 rounded-[22px] p-[18px]"}`}>
      <span className={`font-semibold tracking-[1px] text-accent uppercase ${xl ? "text-2xl" : "text-[13px]"}`}>{period}</span>
      <div className={`grid w-full grid-cols-[1fr_auto_1fr] items-center text-center ${xl ? "gap-10" : "gap-2"}`}>
        <span className={`min-w-0 break-words font-semibold ${xl ? "text-[clamp(1.75rem,3.6vw,3.25rem)] leading-[1.1]" : "text-base"}`}>{names.a}</span>
        <span className={`font-display leading-none whitespace-nowrap ${xl ? "text-[clamp(5rem,11vw,10rem)]" : "text-[56px]"}`}>
          {state.goals[0]} – {state.goals[1]}
        </span>
        <span className={`min-w-0 break-words font-semibold ${xl ? "text-[clamp(1.75rem,3.6vw,3.25rem)] leading-[1.1]" : "text-base"}`}>{names.b}</span>
      </div>
      {state.shootout && (
        <span className={`font-display text-accent ${xl ? "text-5xl" : "text-2xl"}`}>
          ({state.shootout[0]} – {state.shootout[1]})
        </span>
      )}
      {state.phase !== "shootout" && state.phase !== "finished" && (
        <span className={`font-display tabular-nums ${clock.running ? "text-foreground" : "text-foreground/50"} ${xl ? "text-6xl" : "text-[30px]"} ${clock.over ? "text-accent" : ""}`}>{clock.text}</span>
      )}
      {controls}
      {footer && <span className={xl ? "text-lg text-foreground/60" : "text-xs text-foreground/60"}>{footer}</span>}
    </div>
  );
}

/** Tableau selon le type de score (pages publiques). */
export function PublicBoard({
  state,
  names,
  kicker,
  aside,
  period,
  now,
  footer,
  size = "md",
}: {
  state: LiveState;
  names: Names;
  kicker: ReactNode;
  aside?: ReactNode;
  period: string;
  now: number;
  footer?: ReactNode;
  size?: "md" | "xl";
}) {
  if (state.kind === "timed") return <TimedBoard state={state} names={names} period={period} now={now} footer={footer} size={size} />;
  return <SetsColumnsBoard state={state} names={names} kicker={kicker} aside={aside} footer={footer} size={size} />;
}
