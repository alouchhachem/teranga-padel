"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  liveFinalScore,
  liveGoalWord,
  liveHistoryLines,
  livePeriodLabel,
  liveScoreButtons,
  liveState,
  liveStatusText,
  scoreFormatLabel,
  type LiveConfig,
  type LiveEventInput,
  type LiveSetsState,
  type LiveTimedState,
  type Side,
  type SportId,
} from "@tournois/core";
import { Link, useRouter } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { useLiveScorer, useNow } from "@/lib/live";
import { saveMatchResultAction } from "@/lib/match-actions";
import { RefereeBoard, TimedBoard, type Names } from "./scoreboard";

/*
 * LIVE scoring de l'arbitre (maquettes Live-Scoring, Live-Scoring-Web, Live-Foot-Mobile) : gros boutons
 * « +1 », annuler, choix du service, chrono et périodes, file hors connexion, puis « Valider le résultat »
 * (score final enregistré par save_match_result, classements et phase finale à jour).
 * Raccourcis clavier : ← / → point (ou but) de l'équipe de gauche / de droite, Z annuler.
 */

export type LiveScoringProps = {
  tournamentId: string;
  matchId: string;
  sport: SportId;
  config: LiveConfig;
  names: Names;
  kicker: string;
  backHref: string;
  finalHref: string;
  publicHref: string | null;
};

const SIDES = ["a", "b"] as const;
const bigButton =
  "flex flex-col items-center justify-center gap-2 rounded-[24px] bg-accent text-on-accent transition active:scale-[0.98] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40";
const pillOutline = "flex min-h-12 items-center justify-center gap-1.5 rounded-full border border-field bg-card px-4 text-center font-semibold transition hover:bg-foreground/5 disabled:opacity-40";
const infoPill = "flex min-h-12 flex-col items-center justify-center rounded-full bg-glow px-4 text-center text-[13px] leading-tight font-semibold";

export function LiveScoring(props: LiveScoringProps) {
  const { tournamentId, matchId, sport, config, names } = props;
  const t = useTranslations("live");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const { state: sync, scorer } = useLiveScorer(tournamentId, matchId);
  const now = useNow(500);
  const live = useMemo(() => liveState(config, sync.events), [config, sync.events]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const format = config.format;
  const status = liveStatusText(i18n, live, names, format, sport);
  const formatText = scoreFormatLabel(i18n, format, sport, config.knockout);
  const finished = live.finished || sync.status === "finished";
  const blocked = !!sync.error || sync.status === "finished" || saving;
  const needsServe = live.kind === "sets" && !live.started && !live.server;

  const add = useCallback((input: LiveEventInput) => {
    if (blocked) return;
    scorer?.add(input);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(15);
  }, [blocked, scorer]);

  const score = useCallback((side: Side) => {
    if (live.finished || blocked) return;
    if (live.kind === "sets") {
      if (needsServe) return;
      add({ type: "point", side });
    } else if (live.phase !== "shootout") {
      // Flèches : valeur du premier bouton (1 point ; essai au rugby).
      const first = liveScoreButtons(sport, config.format)[0];
      add(first.points === 1 && !first.try ? { type: "goal", side } : { type: "goal", side, points: first.points, try: first.try });
    }
  }, [add, blocked, live, needsServe, sport, config.format]);

  const undo = useCallback(() => {
    if (!blocked) scorer?.undo();
  }, [blocked, scorer]);

  // Raccourcis clavier (← → Z), sauf dans un champ ou une fenêtre de confirmation.
  const keys = useRef({ score, undo, confirmEnd });
  useEffect(() => {
    keys.current = { score, undo, confirmEnd };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (keys.current.confirmEnd || e.metaKey || e.ctrlKey || e.altKey || target?.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowLeft") keys.current.score("a");
      else if (e.key === "ArrowRight") keys.current.score("b");
      else if (e.key === "z" || e.key === "Z") keys.current.undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const validate = async () => {
    const final = liveFinalScore(live);
    if (!final || (live.kind === "timed" && live.needsChoice)) {
      router.push(props.finalHref);
      return;
    }
    setSaving(true);
    setMessage(null);
    const result = await saveMatchResultAction(matchId, { score: final, finish: "played", winner: null });
    if (result.ok) {
      await scorer?.clear();
      setMessage({ ok: true, text: t("saved") });
      router.push(props.backHref);
    } else {
      setSaving(false);
      setMessage({ ok: false, text: errorText(result.error) });
    }
  };

  const network = !sync.online ? (
    <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-warning-surface px-3 py-1 text-[13px] font-semibold text-warning">
      <span aria-hidden className="size-2 rounded-full bg-warning" />
      {t("offline", { count: sync.pending })}
    </span>
  ) : sync.pending > 0 ? (
    <span role="status" className="text-[13px] text-muted">
      {t("sending")}
    </span>
  ) : null;

  const endButton = finished ? (
    <button type="button" onClick={validate} disabled={saving || sync.pending > 0 || !!sync.error || sync.status === "finished"} className="flex h-14 w-full items-center justify-center rounded-full bg-accent font-display text-[15px] tracking-[1px] text-on-accent uppercase disabled:opacity-50">
      {saving ? t("validating") : t("validate")}
    </button>
  ) : (
    <button type="button" onClick={() => setConfirmEnd(true)} disabled={blocked} className="flex h-14 w-full items-center justify-center rounded-full border border-line bg-card font-display text-[15px] tracking-[1px] uppercase disabled:opacity-50">
      {t("end")}
    </button>
  );

  const header = (
    <div className="flex items-center gap-2.5">
      <Link href={props.backHref} aria-label={t("quit")} className="grid size-11 shrink-0 place-items-center rounded-full border border-field lg:flex lg:h-11 lg:w-auto lg:gap-1.5 lg:px-4 lg:font-semibold">
        <span aria-hidden>✕</span>
        <span className="hidden lg:inline">{t("quit")}</span>
      </Link>
      <div className="flex min-w-0 grow flex-col">
        <span className="truncate text-xs font-semibold tracking-[1px] text-muted uppercase lg:text-[13px]">{props.kicker}</span>
        <span className="flex items-center gap-1.5 font-display text-xl lg:text-[26px]">
          <span aria-hidden className="size-2.5 rounded-full bg-[#D92D20] lg:size-3" />
          <span className="lg:hidden">{t("title")}</span>
          <span className="hidden lg:inline">{t("scoringTitle")}</span>
        </span>
      </div>
      {props.publicHref && (
        <a href={props.publicHref} target="_blank" rel="noreferrer" className="flex min-h-10 shrink-0 items-center rounded-full border border-field bg-card px-3 text-[13px] font-semibold lg:min-h-11 lg:px-4 lg:text-[15px]">
          <span className="lg:hidden">{t("publicPage")}</span>
          <span className="hidden lg:inline">{t("publicPageOpen")} ↗</span>
        </a>
      )}
    </div>
  );

  const banners = (
    <>
      {sync.conflict && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[16px] border border-warning-line bg-warning-surface px-4 py-3 text-sm text-warning">
          <span className="grow">{t("conflict")}</span>
          <button type="button" onClick={() => scorer?.dismissConflict()} className="min-h-10 rounded-full border border-warning-line px-3 font-semibold">
            {t("conflictOk")}
          </button>
        </div>
      )}
      {sync.error && (
        <p role="alert" className="rounded-[16px] border border-warning-line bg-warning-surface px-4 py-3 text-sm text-warning">
          {errorText(sync.error)}
        </p>
      )}
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm font-semibold ${message.ok ? "text-accent" : "text-danger"}`}>
          {message.text}
        </p>
      )}
    </>
  );

  if (!sync.loaded) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-5 py-6">
        {header}
        <p className="text-muted">{t("loading")}</p>
      </div>
    );
  }

  const info =
    live.kind === "sets" && format.type === "sets_games" ? (
      <span className={infoPill}>
        {t("golden", { value: config.goldenPoint ? "yes" : "no" })}
        <span className="text-[11px] font-normal text-muted">{t("goldenHint")}</span>
      </span>
    ) : (
      <span className={infoPill}>{formatText}</span>
    );

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3.5 px-5 pt-6 pb-36 lg:max-w-none lg:gap-[18px] lg:px-10 lg:pt-7 lg:pb-8">
      {header}
      {banners}
      {network && <div className="-my-1">{network}</div>}
      {live.kind === "sets" ? (
        <SetsScoring
          live={live}
          names={names}
          status={status}
          needsServe={needsServe}
          disabled={blocked}
          onServe={(side) => add({ type: "serve", side })}
          onPoint={score}
          onUndo={undo}
          canUndo={sync.events.length > 0 && !blocked}
          info={info}
          webInfo={[config.goldenPoint && format.type === "sets_games" ? t("goldenShort") : null, formatText].filter(Boolean).join(" · ")}
          log={liveHistoryLines(i18n, live, names, format, sport, 6)}
          end={endButton}
        />
      ) : (
        <TimedScoring
          live={live}
          names={names}
          sport={sport}
          config={config}
          now={now + sync.clockOffset}
          disabled={blocked}
          onEvent={add}
          onGoal={score}
          onUndo={undo}
          canUndo={sync.events.some((e) => e.type !== "clock") && !blocked}
          info={info}
          end={endButton}
        />
      )}
      {confirmEnd && (
        <div className="fixed inset-0 z-40 flex items-end justify-center lg:items-center" role="presentation">
          <button type="button" aria-label={t("keepPlaying")} onClick={() => setConfirmEnd(false)} className="absolute inset-0 bg-background-deep/80" />
          <div role="dialog" aria-modal="true" aria-label={t("end")} className="relative flex w-full max-w-md flex-col gap-3 rounded-t-[28px] bg-background px-5 pt-5 pb-8 lg:rounded-[28px]">
            <p className="text-[15px]">{t("endConfirm")}</p>
            <Link href={props.finalHref} className="flex h-14 items-center justify-center rounded-full bg-accent font-display tracking-[1px] text-on-accent uppercase">
              {t("endConfirmYes")}
            </Link>
            <button type="button" onClick={() => setConfirmEnd(false)} className={pillOutline}>
              {t("keepPlaying")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Sets (tennis, padel, volley) ---------- */

function SetsScoring({
  live,
  names,
  status,
  needsServe,
  disabled,
  onServe,
  onPoint,
  onUndo,
  canUndo,
  info,
  webInfo,
  log,
  end,
}: {
  live: LiveSetsState;
  names: Names;
  status: string;
  needsServe: boolean;
  disabled: boolean;
  onServe: (side: Side) => void;
  onPoint: (side: Side) => void;
  onUndo: () => void;
  canUndo: boolean;
  info: ReactNode;
  webInfo: string;
  log: { id: string; text: string; score: string; strong: boolean }[];
  end: ReactNode;
}) {
  const t = useTranslations("live");
  const volley = live.rows[0]?.kind === "points";
  const dim = live.finished || disabled;

  const serveChooser = (
    <div className="flex flex-col gap-2.5 rounded-[24px] bg-card p-4 lg:p-6">
      <span className="font-display text-xl lg:text-2xl">{t("serveTitle")}</span>
      <span className="text-sm text-muted">
        {t("serveHint")} {volley ? t("serveHintVolley") : ""}
      </span>
      <div className="grid grid-cols-2 gap-2.5">
        {SIDES.map((side) => (
          <button key={side} type="button" disabled={disabled} onClick={() => onServe(side)} className={`${bigButton} min-h-28 px-3 py-4 text-base font-semibold lg:min-h-36 lg:text-xl`}>
            <span aria-hidden className="size-3 rounded-full bg-on-accent" />
            {t("serveChoose", { team: names[side] })}
          </button>
        ))}
      </div>
    </div>
  );

  const plus = (side: Side, web: boolean) => (
    <button
      type="button"
      disabled={dim}
      onClick={() => onPoint(side)}
      aria-label={t("pointFor", { team: names[side] })}
      aria-keyshortcuts={side === "a" ? "ArrowLeft" : "ArrowRight"}
      className={`${bigButton} ${web ? "min-h-[520px] gap-2.5 rounded-[32px]" : "h-[200px]"}`}
    >
      <span className={`font-display leading-none ${web ? "text-7xl" : "text-[34px]"}`}>{t("plusOne")}</span>
      <span className={`font-display tracking-[1px] ${web ? "text-lg tracking-[2px]" : "text-sm"}`}>{t("pointButton")}</span>
      <span className={`px-2 ${web ? "text-xl font-semibold" : "text-sm"}`}>{names[side]}</span>
      {web && <span className="mt-2 text-[13px] opacity-70">{t(side === "a" ? "keyLeft" : "keyRight")}</span>}
    </button>
  );

  const undoButton = (web: boolean) => (
    <button type="button" onClick={onUndo} disabled={!canUndo} className={`${pillOutline} grow basis-0`}>
      ↶ {web ? t("undoPointKey") : t("undoPoint")}
    </button>
  );

  return (
    <>
      {/* Téléphone et tablette (maquette Live-Scoring) */}
      <div className="flex flex-col gap-3.5 lg:hidden">
        <RefereeBoard state={live} names={names} status={status} />
        {needsServe ? (
          serveChooser
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {plus("a", false)}
            {plus("b", false)}
          </div>
        )}
        <div className="flex gap-2">
          {undoButton(false)}
          <div className="grow basis-0">{info}</div>
        </div>
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line-subtle bg-background px-5 pt-3 pb-8">{end}</div>
      </div>

      {/* Ordinateur (maquette Live-Scoring-Web) */}
      <div className="hidden grid-cols-[1fr_1.25fr_1fr] items-stretch gap-[18px] lg:grid">
        {needsServe ? <div /> : plus("a", true)}
        <div className="flex min-h-0 flex-col gap-3.5">
          <RefereeBoard state={live} names={names} status={status} header large />
          {needsServe && serveChooser}
          <div className="flex gap-2.5">
            {undoButton(true)}
            <span className="flex min-h-[52px] grow basis-0 items-center justify-center rounded-full bg-glow px-4 text-center text-sm font-semibold">{webInfo}</span>
          </div>
          <div className="flex min-h-0 grow flex-col gap-1.5 overflow-hidden rounded-[22px] bg-card px-[18px] py-3.5">
            <span className="font-display text-[17px]">{t("lastPoints")}</span>
            {log.length === 0 ? (
              <span className="text-sm text-muted">{t("lastPointsEmpty")}</span>
            ) : (
              log.map((l) => (
                <span key={l.id} className="flex justify-between gap-3 border-b border-line-subtle py-1 text-sm">
                  <span className={l.strong ? "font-semibold" : ""}>{l.text}</span>
                  <span className="shrink-0 text-muted">{l.score}</span>
                </span>
              ))
            )}
          </div>
          {end}
        </div>
        {needsServe ? <div /> : plus("b", true)}
      </div>
    </>
  );
}

/* ---------- Sports chronométrés ---------- */

function TimedScoring({
  live,
  names,
  sport,
  config,
  now,
  disabled,
  onEvent,
  onGoal,
  onUndo,
  canUndo,
  info,
  end,
}: {
  live: LiveTimedState;
  names: Names;
  sport: SportId;
  config: LiveConfig;
  now: number;
  disabled: boolean;
  onEvent: (input: LiveEventInput) => void;
  onGoal: (side: Side) => void;
  onUndo: () => void;
  canUndo: boolean;
  info: ReactNode;
  end: ReactNode;
}) {
  const t = useTranslations("live");
  const i18n = useCoreI18n();
  const word = liveGoalWord(sport);
  // Valeurs des points : +1 / +2 / +3 au basket, essai / transformation / pénalité au rugby.
  const buttons = liveScoreButtons(sport, config.format);
  const [main, ...extra] = buttons;
  const target = config.format.type === "timed" ? config.format.targetPoints : undefined;
  const segIndex = live.segments.length - 1;
  const segment = live.segments[segIndex];
  const periodName = livePeriodLabel(i18n, segment, config.format, sport);
  const period = live.finished ? t("finished") : live.phase === "before" ? t("beforeStart") : live.phase === "break" ? `${t("halfTime")} · ${periodName}` : periodName;
  const isLastRegular = segment.kind === "regular" && config.format.type === "timed" && segment.number === config.format.periods;
  const feed = liveHistoryLines(i18n, live, names, config.format, sport, 8);
  const dim = live.finished || disabled;

  const controls =
    live.finished || live.phase === "shootout" ? null : (
      <div className="flex flex-wrap justify-center gap-2">
        {live.phase === "break" || live.phase === "before" ? (
          <button type="button" disabled={dim} onClick={() => onEvent({ type: "clock", run: true })} className="h-10 rounded-full bg-accent px-[18px] font-semibold text-on-accent disabled:opacity-40">
            {live.phase === "before" ? t("clockStart") : t("startPeriod", { period: periodName })}
          </button>
        ) : (
          <>
            <button type="button" disabled={dim} onClick={() => onEvent({ type: "clock", run: live.phase !== "running" })} className="h-10 rounded-full bg-accent px-[18px] font-semibold text-on-accent disabled:opacity-40">
              {live.phase === "running" ? t("clockPause") : t("clockResume")}
            </button>
            <button type="button" disabled={dim} onClick={() => onEvent({ type: "period", end: segIndex })} className="h-10 rounded-full border border-foreground/40 px-[18px] font-semibold disabled:opacity-40">
              {isLastRegular ? t("endMatch") : t("endPeriod", { period: periodName })}
            </button>
          </>
        )}
      </div>
    );

  return (
    <div className="flex flex-col gap-3.5 lg:mx-auto lg:w-full lg:max-w-4xl">
      <TimedBoard state={live} names={names} period={period} now={now} controls={controls} />
      {live.phase === "shootout" ? (
        <div className="grid grid-cols-2 gap-2.5">
          {SIDES.map((side) => (
            <div key={side} className="flex flex-col gap-2 rounded-[24px] bg-card p-3">
              <span className="text-center font-semibold">{t("kickFor", { team: names[side] })}</span>
              <button type="button" disabled={dim} onClick={() => onEvent({ type: "kick", side, scored: true })} className={`${bigButton} h-20 font-display text-xl`}>
                {t("kickScored")}
              </button>
              <button type="button" disabled={dim} onClick={() => onEvent({ type: "kick", side, scored: false })} className={`${pillOutline} h-14`}>
                {t("kickMissed")}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {SIDES.map((side) => (
            <div key={side} className="flex flex-col gap-2">
              <button
                type="button"
                disabled={dim}
                onClick={() => (extra.length ? onEvent({ type: "goal", side, points: main.points, try: main.try }) : onGoal(side))}
                aria-label={extra.length ? t("valueFor", { kind: main.kind, points: main.points, team: names[side] }) : t("goalFor", { word, team: names[side] })}
                aria-keyshortcuts={side === "a" ? "ArrowLeft" : "ArrowRight"}
                className={`${bigButton} h-[150px] gap-1.5 lg:h-[220px]`}
              >
                <span className="font-display text-[30px] lg:text-5xl">
                  {extra.length ? t("valueButton", { kind: main.kind, points: main.points }) : `${t("plusOne")} ${t("goalButton", { word })}`}
                </span>
                <span className="px-2 text-sm lg:text-lg">{names[side]}</span>
                <span className="hidden text-[13px] opacity-70 lg:block">{t(side === "a" ? "keyLeft" : "keyRight")}</span>
              </button>
              {extra.length > 0 && (
                <div className="flex gap-2">
                  {extra.map((b) => (
                    <button
                      key={b.points}
                      type="button"
                      disabled={dim}
                      onClick={() => onEvent({ type: "goal", side, points: b.points, try: b.try })}
                      aria-label={t("valueFor", { kind: b.kind, points: b.points, team: names[side] })}
                      className={`${pillOutline} grow basis-0 px-2 text-sm`}
                    >
                      {t("valueButton", { kind: b.kind, points: b.points })}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {target && !live.finished && <p className="text-center text-sm font-semibold text-muted">{t("targetInfo", { points: target })}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onUndo} disabled={!canUndo} className={`${pillOutline} grow basis-0`}>
          ↶ {t("undo")}
        </button>
        <div className="grow basis-0">{info}</div>
      </div>
      <div className="flex flex-col gap-1.5 rounded-[18px] bg-card px-4 py-3">
        <span className="font-display">{t("feed")}</span>
        {feed.length === 0 ? (
          <span className="text-sm text-muted">{t("feedEmpty")}</span>
        ) : (
          feed.map((l) => (
            <span key={l.id} className="flex gap-2.5 text-sm">
              <span className="w-12 shrink-0 font-semibold text-muted">{l.minute}</span>
              <span className={`grow ${l.strong ? "font-semibold" : ""}`}>{l.text}</span>
              <span className="shrink-0 text-muted">{l.score}</span>
            </span>
          ))
        )}
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line-subtle bg-background px-5 pt-3 pb-8 lg:static lg:border-0 lg:bg-transparent lg:p-0">{end}</div>
    </div>
  );
}
