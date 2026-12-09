"use client";

import { useTranslations } from "next-intl";
import { StartMatchButton } from "@/components/scores/start-match-button";
import { CallTeamsButton } from "@/components/calls/call-teams-button";
import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import {
  PLANNING_ROW_MINUTES,
  autoSchedule,
  boardPlanning,
  canScore as teamsKnown,
  conflictLabel,
  delayPlan,
  drawColor,
  formatDateLong,
  layoutLanes,
  matchDuration,
  matchSides,
  matchStage,
  minutesToTime,
  nowLocal,
  phaseLabel,
  phasesOf,
  placementConflicts,
  planningConflicts,
  planningRows,
  planningScale,
  roundUp,
  timeToMinutes,
  unscheduledMatches,
  type BoardMatch,
  type Conflict,
  type DrawPhase,
  type Placement,
  type TournamentBoard,
} from "@tournois/core";
import { boardLiveState, liveScoreText, withLiveStatuses, type LiveEntry } from "@tournois/core";
import { useRouter } from "@/i18n/navigation";
import { useLiveScores } from "@/lib/live";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { scheduleMatchesAction, setDayHoursAction, setStandardDurationAction } from "@/lib/match-actions";
import { CloseIcon, outlineButton, primaryButton, selectClass } from "@/components/tournament/ui";
import { TimeField } from "./time-field";


type Dialog =
  | { kind: "place"; matchId: string; courtId: string; start: number; duration: number | null }
  | { kind: "auto" }
  | { kind: "delay" }
  | null;

/**
 * Planning (maquette Planning-Web) : frise d'un jour en lignes de 30 min, une colonne par terrain, un bloc par
 * match dont la hauteur suit la durée ; matchs à placer à droite (filtrables), glisser-déposer ou clic puis
 * choix de l'heure exacte ; conflits en rouge ; placement automatique ; retard en un clic.
 */
export function PlanningBoard({
  board: loaded,
  initialDay,
  canEdit,
  canStart,
  focusMatch,
}: {
  board: TournamentBoard;
  initialDay: string | null;
  canEdit: boolean;
  /** Peut démarrer un match (organisateur, co-organisateur, arbitre). */
  canStart: boolean;
  focusMatch: string | null;
}) {
  const t = useTranslations("planning");
  const tScores = useTranslations("scores");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const router = useRouter();
  // Direct (lot 5) : badge « En cours » et score en direct, en temps réel.
  const { scores } = useLiveScores(loaded.tournament.id);
  const board = useMemo(() => withLiveStatuses(loaded, scores?.live), [loaded, scores]);
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const conflicts = useMemo(() => planningConflicts(ctx), [ctx]);
  const days = board.days;
  const [day, setDay] = useState(initialDay ?? days[0]?.day ?? null);
  const [drawFilter, setDrawFilter] = useState<string>("");
  const [phaseFilter, setPhaseFilter] = useState<string>("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [startFor, setStartFor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const dayInfo = days.find((d) => d.day === day) ?? null;
  const dayIndex = days.findIndex((d) => d.day === day);
  const byId = useMemo(() => new Map(board.matches.map((m) => [m.id, m])), [board.matches]);
  const courtName = (id: string | null) => board.courts.find((c) => c.id === id)?.name ?? "";

  const describe = useMemo(
    () => ({
      other: (id: string) => {
        const m = byId.get(id);
        if (!m || m.start === null) return null;
        return { court: courtName(m.courtId), start: minutesToTime(m.start), end: minutesToTime(m.start + matchDuration(ctx, m)), number: m.number };
      },
      teamName: (id: string) => matchSides(i18n, board, { teamA: id, teamB: null, sourceA: null, sourceB: null }).a.text,
      day: dayInfo ? { first: minutesToTime(dayInfo.first), last: minutesToTime(dayInfo.last) } : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [byId, ctx, board, dayInfo, i18n],
  );
  const conflictText = (c: Conflict) => conflictLabel(i18n, c, describe);

  // Ouverture directe d'un match (« Changer de terrain » depuis la liste des matchs).
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || !focusMatch || !canEdit) return;
    focused.current = true;
    const m = byId.get(focusMatch);
    if (m) openPlace(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMatch]);

  const dayMatches = board.matches.filter((m) => m.day === day && m.courtId && m.start !== null && m.status !== "cancelled");
  const maxDuration = Math.max(60, ...board.draws.map((d) => d.matchMinutes), ...dayMatches.map((m) => matchDuration(ctx, m)));
  const rows = dayInfo ? planningRows(dayInfo, maxDuration) : [];
  // La frise couvre aussi les matchs placés hors plage.
  const gridStart = Math.min(rows[0] ?? 0, ...dayMatches.map((m) => Math.floor(m.start! / 30) * 30));
  const gridEnd = Math.max((rows[rows.length - 1] ?? 0) + PLANNING_ROW_MINUTES, ...dayMatches.map((m) => m.start! + matchDuration(ctx, m)));
  const lines: number[] = [];
  for (let x = gridStart; x < gridEnd; x += PLANNING_ROW_MINUTES) lines.push(x);
  // Échelle : assez haute pour lire le match le plus court du jour.
  const PX_PER_MIN = planningScale(Math.min(...board.draws.map((d) => d.matchMinutes), ...dayMatches.map((m) => matchDuration(ctx, m))));
  const ROW_PX = PLANNING_ROW_MINUTES * PX_PER_MIN;
  const gridHeight = lines.length * ROW_PX;
  const lanes = new Map(
    board.courts.flatMap((c) => [
      ...layoutLanes(dayMatches.filter((m) => m.courtId === c.id).map((m) => ({ id: m.id, start: m.start!, end: m.start! + matchDuration(ctx, m) }))),
    ]),
  );

  const toPlace = unscheduledMatches(board).filter((m) => (!drawFilter || m.drawId === drawFilter) && (!phaseFilter || m.phase === phaseFilter));
  const allUnscheduled = unscheduledMatches(board);
  const phaseOptions = phasesOf(allUnscheduled.filter((m) => !drawFilter || m.drawId === drawFilter));
  const filteredDraws = drawFilter ? board.draws.filter((d) => d.id === drawFilter) : board.draws;
  const std = filteredDraws.length ? filteredDraws[0].matchMinutes : 60;
  const stdMixed = filteredDraws.some((d) => d.matchMinutes !== std);
  const dayConflicts = [...conflicts.entries()].filter(([id]) => byId.get(id)?.day === day && byId.get(id)?.status !== "finished");

  const save = (items: Parameters<typeof scheduleMatchesAction>[1], success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await scheduleMatchesAction(board.tournament.id, items);
      if (result.ok) {
        setMessage({ ok: true, text: success });
        after?.();
        router.refresh();
      } else setMessage({ ok: false, text: errorText(result.error) });
    });

  /** Première heure libre du jour affiché pour un match (proposition du dialogue). */
  function suggestion(m: BoardMatch): { courtId: string; start: number } {
    if (m.courtId && m.start !== null && m.day === day) return { courtId: m.courtId, start: m.start };
    if (dayInfo) {
      const single = { ...ctx, days: [dayInfo], matches: ctx.matches.map((x) => (x.id === m.id ? { ...x, placement: null } : x)).filter((x) => x.placement || x.id === m.id) };
      const res = autoSchedule(single, { scope: { drawId: m.drawId, phase: m.phase } });
      const p = res.placements.find((x) => x.matchId === m.id);
      if (p) return { courtId: p.placement.courtId, start: p.placement.start };
    }
    return { courtId: board.courts[0]?.id ?? "", start: dayInfo?.first ?? 540 };
  }

  function openPlace(m: BoardMatch, at?: { courtId: string; start: number }) {
    if (!canEdit) return;
    if (m.day && m.day !== day && !at) setDay(m.day);
    const s = at ?? suggestion(m);
    setSelected(null);
    setDialog({ kind: "place", matchId: m.id, courtId: s.courtId, start: s.start, duration: m.customDuration });
  }

  const minuteAt = (e: { clientY: number }, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return roundUp(gridStart + (e.clientY - rect.top) / PX_PER_MIN - 2);
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" aria-label={t("previousDay")} disabled={dayIndex <= 0} onClick={() => setDay(days[dayIndex - 1].day)} className="grid size-11 place-items-center rounded-full border border-field bg-card disabled:opacity-40">
            ←
          </button>
          <span className="min-w-44 px-1 text-center font-semibold">{day ? formatDateLong(i18n.locale, day) : "—"}</span>
          <button
            type="button"
            aria-label={t("nextDay")}
            disabled={dayIndex < 0 || dayIndex >= days.length - 1}
            onClick={() => setDay(days[dayIndex + 1].day)}
            className="grid size-11 place-items-center rounded-full border border-field bg-card disabled:opacity-40"
          >
            →
          </button>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryButton} onClick={() => setDialog({ kind: "auto" })}>
              {t("auto.open")}
            </button>
            <button type="button" className={outlineButton} disabled={!dayMatches.length} onClick={() => setDialog({ kind: "delay" })}>
              {t("delay.open")}
            </button>
          </div>
        )}
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <StandardDuration
            key={`${drawFilter}-${std}`}
            value={std}
            mixed={stdMixed}
            label={drawFilter ? t("standardOne", { draw: filteredDraws[0]?.name ?? "" }) : t("standardAll")}
            onSave={(minutes) =>
              startTransition(async () => {
                const result = await setStandardDurationAction(filteredDraws.map((d) => d.id), minutes);
                setMessage(result.ok ? { ok: true, text: t("standardSaved") } : { ok: false, text: errorText(result.error) });
                if (result.ok) router.refresh();
              })
            }
          />
          {dayInfo && (
            <DayHours
              key={`${dayInfo.day}-${dayInfo.first}-${dayInfo.last}`}
              first={minutesToTime(dayInfo.first)}
              last={minutesToTime(dayInfo.last)}
              onSave={(first, last) =>
                startTransition(async () => {
                  const result = await setDayHoursAction(board.tournament.id, dayInfo.day, first, last);
                  setMessage(result.ok ? { ok: true, text: t("hours.saved") } : { ok: false, text: errorText(result.error) });
                  if (result.ok) router.refresh();
                })
              }
            />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-muted">
        {board.draws.map((d) => (
          <span key={d.id} className="flex items-center gap-1.5">
            <span aria-hidden className="size-3 rounded-[3px]" style={{ background: drawColor(board, d.id) }} />
            {d.name}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-3 rounded-[3px] border-2 border-[#AEF006] bg-foreground" />
          {t("legend.custom")}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-3 rounded-[3px] border-2 border-danger" />
          {t("legend.conflict")}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-3 rounded-[3px] border-2 border-[#D92D20] bg-[#D92D20]/15" />
          {t("live")}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-3 rounded-[3px] bg-[#6E7673]" />
          {tScores("status.finished")}
        </span>
      </div>

      {message && (
        <p role={message.ok ? "status" : "alert"} className={`rounded-[14px] px-3.5 py-2.5 text-sm font-semibold ${message.ok ? "bg-glow text-foreground" : "bg-danger/10 text-danger"}`}>
          {message.text}
        </p>
      )}
      {selected && (
        <p className="rounded-[14px] bg-glow px-3.5 py-2.5 text-sm font-semibold">
          {t("pickLine")}{" "}
          <button type="button" className="underline" onClick={() => setSelected(null)}>
            {t("cancel")}
          </button>
        </p>
      )}

      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <div className="min-w-0 grow overflow-x-auto rounded-[18px] bg-card">
          {!dayInfo || !board.courts.length ? (
            <p className="p-4 text-sm text-muted">{t("noDay")}</p>
          ) : (
            <div style={{ minWidth: 56 + board.courts.length * 120 }}>
              <div className="sticky top-0 z-10 grid bg-foreground text-[13px] font-semibold text-background" style={{ gridTemplateColumns: `56px repeat(${board.courts.length}, minmax(120px, 1fr))` }}>
                <span />
                {board.courts.map((c) => (
                  <span key={c.id} className="truncate border-l border-background/15 px-2.5 py-3">
                    {c.name}
                  </span>
                ))}
              </div>
              <div className="grid" style={{ gridTemplateColumns: `56px repeat(${board.courts.length}, minmax(120px, 1fr))` }}>
                <div className="relative" style={{ height: gridHeight }}>
                  {lines.map((x, i) => (
                    <span key={x} className={`absolute inset-x-0 px-1.5 pt-0.5 text-xs ${x % 60 === 0 ? "font-semibold" : "text-muted"}`} style={{ top: i * ROW_PX }}>
                      {minutesToTime(x)}
                    </span>
                  ))}
                </div>
                {board.courts.map((c) => (
                  <div
                    key={c.id}
                    className={`relative border-l border-line-subtle ${selected ? "cursor-crosshair bg-glow/30" : ""}`}
                    style={{ height: gridHeight }}
                    onClick={(e) => {
                      if (!selected || e.target !== e.currentTarget) return;
                      const m = byId.get(selected);
                      if (m) openPlace(m, { courtId: c.id, start: minuteAt(e, e.currentTarget) });
                    }}
                    onDragOver={(e) => canEdit && e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const m = byId.get(e.dataTransfer.getData("text/plain"));
                      if (m) openPlace(m, { courtId: c.id, start: minuteAt(e, e.currentTarget) });
                    }}
                  >
                    {lines.map((x, i) => (
                      <span
                        key={x}
                        aria-hidden
                        className={`pointer-events-none absolute inset-x-0 border-t ${x % 60 === 0 ? "border-line-subtle" : "border-dashed border-line-subtle/50"}`}
                        style={{ top: i * ROW_PX }}
                      />
                    ))}
                    {!!dayInfo && gridStart < dayInfo.first && (
                      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 bg-foreground/5" style={{ height: (dayInfo.first - gridStart) * PX_PER_MIN }} />
                    )}
                    {dayMatches
                      .filter((m) => m.courtId === c.id)
                      .map((m) => (
                        <Block
                          key={m.id}
                          board={board}
                          match={m}
                          top={(m.start! - gridStart) * PX_PER_MIN}
                          height={matchDuration(ctx, m) * PX_PER_MIN}
                          duration={matchDuration(ctx, m)}
                          lane={lanes.get(m.id) ?? { lane: 0, lanes: 1 }}
                          conflicts={conflicts.get(m.id) ?? []}
                          conflictText={conflictText}
                          canEdit={canEdit}
                          live={scores?.live}
                          onOpen={() => (canEdit ? openPlace(m) : canStart ? setStartFor(m.id) : undefined)}
                        />
                      ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="flex w-full shrink-0 flex-col gap-2.5 xl:w-[300px]">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-[22px]">
              {t("toPlace")} <span className="text-accent">({toPlace.length})</span>
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-1">
            <select aria-label={t("filterDraw")} value={drawFilter} onChange={(e) => (setDrawFilter(e.target.value), setPhaseFilter(""))} className={selectClass}>
              <option value="">{t("allDraws")}</option>
              {board.draws.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select aria-label={t("filterPhase")} value={phaseFilter} onChange={(e) => setPhaseFilter(e.target.value)} className={selectClass}>
              <option value="">{t("allPhases")}</option>
              {phaseOptions.map((p) => (
                <option key={p} value={p}>
                  {phaseLabel(i18n, p)}
                </option>
              ))}
            </select>
          </div>
          {toPlace.length === 0 && <p className="rounded-[14px] bg-card p-3.5 text-sm text-muted">{allUnscheduled.length ? t("noneFiltered") : t("allPlaced")}</p>}
          <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto">
            {toPlace.map((m) => {
              const sides = matchSides(i18n, board, m);
              const draw = board.draws.find((d) => d.id === m.drawId);
              const color = drawColor(board, m.drawId);
              return (
                <button
                  key={m.id}
                  type="button"
                  draggable={canEdit}
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", m.id)}
                  onClick={() => (canEdit ? setSelected(selected === m.id ? null : m.id) : undefined)}
                  aria-pressed={selected === m.id}
                  className={`flex flex-col gap-0.5 rounded-[14px] border-l-4 bg-card px-3 py-2.5 text-left ${canEdit ? "cursor-grab" : ""} ${selected === m.id ? "ring-2 ring-accent" : ""}`}
                  style={{ borderLeftColor: color }}
                >
                  <span className="text-xs font-semibold" style={{ color }}>
                    {draw?.name} · {matchStage(i18n, board, m)} · {t("minutes", { minutes: matchDuration(ctx, m) })}
                  </span>
                  <span className="text-sm font-semibold">
                    <span className={sides.a.place ? "text-muted" : ""}>{sides.a.text}</span> – <span className={sides.b.place ? "text-muted" : ""}>{sides.b.text}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {selected && canEdit && (
            <button type="button" className={outlineButton} onClick={() => openPlace(byId.get(selected)!)}>
              {t("chooseTime")}
            </button>
          )}

          {dayConflicts.length > 0 && (
            <section className="mt-2 flex flex-col gap-2 rounded-[18px] border border-danger/40 bg-danger/5 p-3.5">
              <h3 className="font-display text-lg text-danger">{t("conflictsTitle", { count: dayConflicts.length })}</h3>
              {dayConflicts.map(([id, list]) => {
                const m = byId.get(id)!;
                return (
                  <button key={id} type="button" onClick={() => openPlace(m)} className="flex flex-col text-left text-[13px]">
                    <strong>
                      {t("matchNumber", { number: m.number })} · {courtName(m.courtId)} · {minutesToTime(m.start ?? 0)}
                    </strong>
                    {list.map((c, i) => (
                      <span key={i} className="text-muted">
                        {conflictText(c)}
                      </span>
                    ))}
                  </button>
                );
              })}
            </section>
          )}
        </aside>
      </div>

      {startFor && byId.get(startFor) && <StartDialog board={board} match={byId.get(startFor)!} onClose={() => setStartFor(null)} />}
      {dialog?.kind === "place" && byId.get(dialog.matchId) && (
        <PlaceDialog
          canStart={canStart}
          board={board}
          match={byId.get(dialog.matchId)!}
          day={day ?? board.days[0].day}
          value={dialog}
          onChange={(patch) => setDialog({ ...dialog, ...patch })}
          conflictText={conflictText}
          pending={pending}
          onClose={() => setDialog(null)}
          onPlace={(placement, duration, conflicted) =>
            save([{ matchId: dialog.matchId, placement, duration }], conflicted ? t("placedConflict") : t("placed"), () => setDialog(null))
          }
          onUnplace={() => save([{ matchId: dialog.matchId, placement: null }], t("unplaced"), () => setDialog(null))}
        />
      )}
      {dialog?.kind === "auto" && (
        <AutoDialog
          board={board}
          pending={pending}
          onClose={() => setDialog(null)}
          onApply={(items, count) => save(items, t("auto.done", { count }), () => setDialog(null))}
        />
      )}
      {dialog?.kind === "delay" && day && (
        <DelayDialog
          board={board}
          day={day}
          conflictText={conflictText}
          pending={pending}
          onClose={() => setDialog(null)}
          onApply={(items, minutes) => save(items, t("delay.done", { count: items.length, minutes }), () => setDialog(null))}
        />
      )}
    </div>
  );
}

/** Couleur des matchs terminés sur la frise (lisible avec du texte blanc, clair comme sombre). */
const FINISHED_GRAY = "#6E7673";

function Block({
  board,
  match,
  top,
  height,
  duration,
  lane,
  conflicts,
  conflictText,
  canEdit,
  live: liveScores,
  onOpen,
}: {
  board: TournamentBoard;
  match: BoardMatch;
  live?: Record<string, LiveEntry>;
  top: number;
  height: number;
  duration: number;
  lane: { lane: number; lanes: number };
  conflicts: Conflict[];
  conflictText: (c: Conflict) => string;
  canEdit: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations("planning");
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const conflict = conflicts.length > 0;
  const live = match.status === "in_progress";
  const range = `${minutesToTime(match.start!)}–${minutesToTime(match.start! + duration)}`;
  const liveState = live ? boardLiveState(board, match, liveScores) : null;
  return (
    <button
      type="button"
      draggable={canEdit && match.status === "scheduled"}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", match.id)}
      onClick={onOpen}
      title={conflict ? conflicts.map(conflictText).join("\n") : undefined}
      aria-label={`${live ? `${t("live")} · ` : ""}${t("blockLabel", { a: sides.a.text, b: sides.b.text, start: minutesToTime(match.start!), end: minutesToTime(match.start! + duration) })}`}
      className="absolute flex flex-col overflow-hidden rounded-[9px] px-2 py-1 text-left text-[11px] leading-tight text-white"
      style={{
        top: top + 1,
        left: `calc(${(lane.lane / lane.lanes) * 100}% + 4px)`,
        width: `calc(${100 / lane.lanes}% - 8px)`,
        height: height - 2,
        background: match.status === "finished" ? FINISHED_GRAY : drawColor(board, match.drawId),
        border: conflict ? "3px solid var(--brand-danger)" : live ? "3px solid #D92D20" : match.customDuration ? "2px solid #AEF006" : undefined,
        boxShadow: live ? "0 0 0 3px rgba(217, 45, 32, 0.25)" : undefined,
      }}
    >
      {live ? (
        <span className="mb-0.5 flex items-center gap-1 self-start rounded-full bg-white px-1.5 py-px text-[10px] font-bold tracking-wide text-[#B42318] uppercase">
          <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-[#D92D20]" />
          {t("live")}
          {liveState?.started && <span className="font-display normal-case">· {liveScoreText(i18n, liveState, board.tournament.sport)}</span>}
        </span>
      ) : null}
      <strong className="truncate">
        {conflict ? "⚠ " : ""}
        {range} · {`${draw?.name ?? ""} · ${matchStage(i18n, board, match)}`}
      </strong>
      <span className="truncate">{sides.a.text}</span>
      <span className="truncate">{sides.b.text}</span>
    </button>
  );
}

function StandardDuration({ value, mixed, label, onSave }: { value: number; mixed: boolean; label: string; onSave: (minutes: number) => void }) {
  const t = useTranslations("planning");
  const [minutes, setMinutes] = useState(value);
  const dirty = minutes !== value || mixed;
  return (
    <span className="flex items-center gap-1 rounded-full border border-field bg-card py-1 pr-1 pl-3.5 text-sm font-semibold">
      {label}
      <button type="button" aria-label={t("standardLess")} onClick={() => setMinutes((m) => Math.max(5, m - 5))} className="size-9 rounded-full bg-background text-lg text-accent">
        −
      </button>
      <span className="min-w-[64px] text-center font-display">{mixed && minutes === value ? t("mixed") : t("minutes", { minutes })}</span>
      <button type="button" aria-label={t("standardMore")} onClick={() => setMinutes((m) => Math.min(240, m + 5))} className="size-9 rounded-full bg-background text-lg text-accent">
        +
      </button>
      {dirty && (
        <button type="button" onClick={() => onSave(minutes)} className="ml-1 rounded-full bg-accent px-3 py-1.5 text-xs text-on-accent">
          {t("apply")}
        </button>
      )}
    </span>
  );
}

function DayHours({ first, last, onSave }: { first: string; last: string; onSave: (first: string, last: string) => void }) {
  const t = useTranslations("planning.hours");
  const [a, setA] = useState(first);
  const [b, setB] = useState(last);
  return (
    <span className="flex flex-wrap items-center gap-2 rounded-full border border-field bg-card py-1 pr-1 pl-3.5 text-sm font-semibold">
      {t("label")}
      <TimeField label={t("first")} value={timeToMinutes(a)} onChange={(v) => setA(minutesToTime(v))} />
      –
      <TimeField label={t("last")} value={timeToMinutes(b)} onChange={(v) => setB(minutesToTime(v))} />
      {(a !== first || b !== last) && (
        <button type="button" onClick={() => onSave(a, b)} className="rounded-full bg-accent px-3 py-1.5 text-xs text-on-accent">
          {t("save")}
        </button>
      )}
    </span>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTranslations("planning");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="presentation">
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-background-deep/70" />
      <div role="dialog" aria-modal="true" aria-label={title} className="relative flex max-h-[92dvh] w-full max-w-[420px] flex-col gap-3 overflow-y-auto rounded-t-[24px] bg-card p-5 shadow-2xl sm:rounded-[20px]">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-xl">{title}</h2>
          <button type="button" aria-label={t("close")} onClick={onClose} className="grid size-10 shrink-0 place-items-center rounded-full border border-field">
            <CloseIcon size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Planning en lecture seule (arbitre) : toucher un match permet seulement de le démarrer. */
function StartDialog({ board, match, onClose }: { board: TournamentBoard; match: BoardMatch; onClose: () => void }) {
  const t = useTranslations("scores");
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const court = board.courts.find((c) => c.id === match.courtId)?.name;
  return (
    <Modal title={sides.a.text + " – " + sides.b.text} onClose={onClose}>
      <span className="text-xs font-semibold tracking-[1px] uppercase" style={{ color: drawColor(board, match.drawId) }}>
        {[court, draw?.name, matchStage(i18n, board, match)].filter(Boolean).join(" · ")}
      </span>
      {match.status === "finished" ? (
        <p className="rounded-[14px] bg-glow px-3.5 py-2.5 font-semibold">{t("status.finished")}</p>
      ) : teamsKnown(match) ? (
        <>
          <CallTeamsButton matchId={match.id} court={court ?? null} status={match.status} />
          <StartMatchButton matchId={match.id} status={match.status} onDone={onClose} />
        </>
      ) : (
        <p className="rounded-[14px] border border-warning-line bg-warning-surface px-3.5 py-2.5 text-sm text-warning">{t("choice.teamsUnknown")}</p>
      )}
    </Modal>
  );
}

function PlaceDialog({
  canStart,
  board,
  match,
  day,
  value,
  onChange,
  conflictText,
  pending,
  onClose,
  onPlace,
  onUnplace,
}: {
  canStart: boolean;
  board: TournamentBoard;
  match: BoardMatch;
  day: string;
  value: { courtId: string; start: number; duration: number | null };
  onChange: (patch: Partial<{ courtId: string; start: number; duration: number | null }>) => void;
  conflictText: (c: Conflict) => string;
  pending: boolean;
  onClose: () => void;
  onPlace: (placement: Placement, duration: number | null, conflicted: boolean) => void;
  onUnplace: () => void;
}) {
  const t = useTranslations("planning");
  const i18n = useCoreI18n();
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const sides = matchSides(i18n, board, match);
  const draw = board.draws.find((d) => d.id === match.drawId);
  const standard = draw?.matchMinutes ?? 60;
  const duration = value.duration ?? standard;
  const placement: Placement = { courtId: value.courtId, day, start: value.start };
  const conflicts = placementConflicts(ctx, match.id, placement, duration);
  const court = board.courts.find((c) => c.id === value.courtId)?.name ?? "";
  return (
    <Modal title={t("dialog.title")} onClose={onClose}>
      <span className="flex flex-col">
        <span className="text-xs font-semibold tracking-[1px] uppercase" style={{ color: drawColor(board, match.drawId) }}>
          {draw?.name} · {matchStage(i18n, board, match)} · {formatDateLong(i18n.locale, day)}
        </span>
        <span className="font-display text-lg leading-tight">
          {sides.a.text} – {sides.b.text}
        </span>
      </span>
      {canStart && match.courtId && teamsKnown(match) && (
        <>
          <CallTeamsButton matchId={match.id} court={board.courts.find((c) => c.id === match.courtId)?.name ?? null} status={match.status} />
          <StartMatchButton matchId={match.id} status={match.status} compact onDone={onClose} />
        </>
      )}
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {t("dialog.court")}
          <select value={value.courtId} onChange={(e) => onChange({ courtId: e.target.value })} className={selectClass}>
            {board.courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1 text-xs font-semibold">
          {t("dialog.start")}
          <TimeField label={t("dialog.start")} value={value.start} onChange={(start) => onChange({ start })} strong />
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {t("dialog.duration")}
          <input
            type="number"
            min={5}
            max={600}
            step={5}
            value={duration}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (n >= 5 && n <= 600) onChange({ duration: n === standard ? null : n });
            }}
            className="h-11 rounded-xl border border-field bg-background px-2 text-[15px] font-semibold"
          />
        </label>
      </div>
      <span className="-mt-1 text-xs text-muted">
        {value.duration === null ? t("dialog.standard", { minutes: standard }) : t("dialog.custom", { minutes: standard })}
        {value.duration !== null && (
          <button type="button" className="ml-1 underline" onClick={() => onChange({ duration: null })}>
            {t("dialog.reset")}
          </button>
        )}
      </span>
      <div aria-live="polite" className={`rounded-[12px] px-3 py-2 text-[13px] font-semibold ${conflicts.length ? "bg-danger/10 text-danger" : "bg-glow"}`}>
        {conflicts.length ? (
          <>
            {t("dialog.conflict")}
            <ul className="mt-1 list-disc pl-4 font-normal">
              {conflicts.map((c, i) => (
                <li key={i}>{conflictText(c)}</li>
              ))}
            </ul>
          </>
        ) : (
          t("dialog.free", { court, start: minutesToTime(value.start), end: minutesToTime(value.start + duration) })
        )}
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className={`${outlineButton} flex-1`}>
          {t("cancel")}
        </button>
        <button
          type="button"
          disabled={pending || !value.courtId}
          onClick={() => onPlace(placement, value.duration, conflicts.length > 0)}
          className={`${primaryButton} flex-[2] ${conflicts.length ? "bg-danger" : ""}`}
        >
          {conflicts.length ? t("dialog.placeAnyway") : t("dialog.place")}
        </button>
      </div>
      {match.courtId && match.status === "scheduled" && (
        <button type="button" disabled={pending} onClick={onUnplace} className="text-sm font-semibold text-danger underline">
          {t("dialog.unplace")}
        </button>
      )}
    </Modal>
  );
}

function AutoDialog({
  board,
  pending,
  onClose,
  onApply,
}: {
  board: TournamentBoard;
  pending: boolean;
  onClose: () => void;
  onApply: (items: { matchId: string; placement: Placement }[], count: number) => void;
}) {
  const t = useTranslations("planning.auto");
  const i18n = useCoreI18n();
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const [drawId, setDrawId] = useState("");
  const [phase, setPhase] = useState("");
  const [replan, setReplan] = useState(false);
  const now = useMemo(() => nowLocal(), []);
  const ongoing = now.day >= board.tournament.startsOn && now.day <= board.tournament.endsOn;
  const [fromNow, setFromNow] = useState(ongoing);
  const [confirm, setConfirm] = useState(false);
  const phases = phasesOf(board.matches.filter((m) => !drawId || m.drawId === drawId));
  const result = useMemo(
    () => autoSchedule(ctx, { scope: { drawId: drawId || null, phase: (phase || null) as DrawPhase | null }, replanAll: replan, notBefore: fromNow ? now : null }),
    [ctx, drawId, phase, replan, fromNow, now],
  );
  const byId = new Map(board.matches.map((m) => [m.id, m]));
  const courtName = (id: string) => board.courts.find((c) => c.id === id)?.name ?? "";
  const sorted = [...result.placements].sort((a, b) => a.placement.day.localeCompare(b.placement.day) || a.placement.start - b.placement.start);
  const first = sorted[0]?.placement;
  const last = sorted[sorted.length - 1]?.placement;
  return (
    <Modal title={t("title")} onClose={onClose}>
      <p className="text-[13px] text-muted">{t("hint")}</p>
      <div className="grid grid-cols-2 gap-2">
        <select aria-label={t("scopeDraw")} value={drawId} onChange={(e) => (setDrawId(e.target.value), setPhase(""))} className={selectClass}>
          <option value="">{t("wholeTournament")}</option>
          {board.draws.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select aria-label={t("scopePhase")} value={phase} onChange={(e) => setPhase(e.target.value)} className={selectClass}>
          <option value="">{t("allPhases")}</option>
          {phases.map((p) => (
            <option key={p} value={p}>
              {phaseLabel(i18n, p)}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2.5 text-sm font-semibold">
        <input type="checkbox" checked={fromNow} onChange={(e) => setFromNow(e.target.checked)} className="size-5 accent-accent" />
        {t("fromNow")}
      </label>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" checked={replan} onChange={(e) => (setReplan(e.target.checked), setConfirm(false))} className="mt-0.5 size-5 accent-accent" />
        <span className="flex flex-col">
          <span className="font-semibold">{t("replan")}</span>
          <span className="text-xs text-muted">{t("replanHint")}</span>
        </span>
      </label>
      <div className="rounded-[12px] bg-glow px-3 py-2.5 text-[13px]">
        <strong>{t("preview", { count: result.placements.length })}</strong>
        {first && last && (
          <span className="block">
            {t("range", {
              from: `${formatDateLong(i18n.locale, first.day)} ${minutesToTime(first.start)}`,
              to: `${formatDateLong(i18n.locale, last.day)} ${minutesToTime(last.start)}`,
            })}
          </span>
        )}
        {result.unplaced.length > 0 && <span className="block font-semibold text-danger">{t("unplaced", { count: result.unplaced.length })}</span>}
      </div>
      {sorted.length > 0 && (
        <ul className="max-h-48 overflow-y-auto text-xs text-muted">
          {sorted.slice(0, 40).map((p) => {
            const m = byId.get(p.matchId)!;
            const sides = matchSides(i18n, board, m);
            return (
              <li key={p.matchId} className="truncate border-b border-line-subtle py-1">
                {minutesToTime(p.placement.start)} · {courtName(p.placement.courtId)} · {sides.a.text} – {sides.b.text}
              </li>
            );
          })}
        </ul>
      )}
      {replan && !confirm ? (
        <button type="button" disabled={!result.placements.length} onClick={() => setConfirm(true)} className={`${primaryButton} bg-danger`}>
          {t("replanConfirm")}
        </button>
      ) : (
        <button
          type="button"
          disabled={pending || !result.placements.length}
          onClick={() => onApply(result.placements, result.placements.length)}
          className={primaryButton}
        >
          {t("apply", { count: result.placements.length })}
        </button>
      )}
    </Modal>
  );
}

function DelayDialog({
  board,
  day,
  conflictText,
  pending,
  onClose,
  onApply,
}: {
  board: TournamentBoard;
  day: string;
  conflictText: (c: Conflict) => string;
  pending: boolean;
  onClose: () => void;
  onApply: (items: { matchId: string; placement: Placement }[], minutes: number) => void;
}) {
  const t = useTranslations("planning.delay");
  const ctx = useMemo(() => boardPlanning(board), [board]);
  const info = board.days.find((d) => d.day === day);
  const now = nowLocal();
  const [courtId, setCourtId] = useState("");
  const [from, setFrom] = useState(minutesToTime(now.day === day ? roundUp(now.minutes) : (info?.first ?? 540)));
  const [minutes, setMinutes] = useState(15);
  const fromMinutes = timeToMinutes(from || "00:00");
  const plan = useMemo(
    () => delayPlan(ctx, { day, from: Number.isFinite(fromMinutes) ? fromMinutes : 0, minutes, courtId: courtId || null }),
    [ctx, day, fromMinutes, minutes, courtId],
  );
  const created = [...plan.created.entries()];
  const byId = new Map(board.matches.map((m) => [m.id, m]));
  return (
    <Modal title={t("title")} onClose={onClose}>
      <p className="text-[13px] text-muted">{t("hint")}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {t("court")}
          <select value={courtId} onChange={(e) => setCourtId(e.target.value)} className={selectClass}>
            <option value="">{t("allCourts")}</option>
            {board.courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1 text-xs font-semibold">
          {t("from")}
          <TimeField label={t("from")} value={timeToMinutes(from)} onChange={(v) => setFrom(minutesToTime(v))} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t("minutes")}>
        {[5, 10, 15, 30].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={minutes === n}
            onClick={() => setMinutes(n)}
            className={`min-h-10 rounded-full px-3.5 text-sm font-semibold ${minutes === n ? "bg-accent text-on-accent" : "border border-field bg-background"}`}
          >
            +{n}
          </button>
        ))}
        <label className="flex items-center gap-1.5 text-sm font-semibold">
          {t("custom")}
          <input
            type="number"
            min={-120}
            max={600}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(Math.round(Number(e.target.value)) || 0)}
            className="h-10 w-20 rounded-xl border border-field bg-background px-2"
          />
        </label>
      </div>
      <div className={`rounded-[12px] px-3 py-2.5 text-[13px] ${created.length ? "bg-danger/10 text-danger" : "bg-glow"}`}>
        <strong>{t("preview", { count: plan.moved.length, minutes })}</strong>
        {created.length ? (
          <>
            <span className="block font-semibold">{t("newConflicts", { count: created.length })}</span>
            <ul className="list-disc pl-4">
              {created.slice(0, 8).map(([id, list]) => (
                <li key={id}>
                  {t("matchNumber", { number: byId.get(id)?.number ?? 0 })} : {list.map(conflictText).join(" ")}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <span className="block">{t("noConflict")}</span>
        )}
      </div>
      <button type="button" disabled={pending || !plan.moved.length || minutes === 0} onClick={() => onApply(plan.moved, minutes)} className={primaryButton}>
        {t("apply", { minutes })}
      </button>
    </Modal>
  );
}
