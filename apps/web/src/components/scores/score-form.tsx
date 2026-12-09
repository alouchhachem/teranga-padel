"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  capitalize,
  checkScore,
  normalizeScore,
  rowMax,
  scoreRows,
  scoreToInput,
  tiebreakInputs,
  tiebreakLabel,
  type MatchFinish,
  type MatchScore,
  type ScoreFormat,
  type Side,
  type SportId,
} from "@tournois/core";
import type { MatchResultInput } from "@tournois/supabase";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { bigPrimaryButton } from "@/components/tournament/ui";

type Team = { id: string; name: string };

/**
 * Saisie du score final selon le format de la phase (maquette Score-Final) : sets en jeux ou en points,
 * super tie-break décisif, buts / points d'un sport chronométré avec prolongation et tirs au but ;
 * forfait et abandon. La validation (et le vainqueur affiché) vient de @tournois/core.
 */
export function ScoreForm({
  format,
  sport,
  knockout,
  allowsDraw,
  teamA,
  teamB,
  initial,
  submitLabel,
  note,
  onSubmit,
}: {
  format: ScoreFormat;
  sport: SportId;
  knockout: boolean;
  allowsDraw: boolean;
  teamA: Team;
  teamB: Team;
  initial?: { score: MatchScore | null; finish: MatchFinish | null; winner: string | null } | null;
  submitLabel: string;
  note?: string;
  onSubmit: (input: MatchResultInput) => Promise<{ ok: boolean; error?: string }>;
}) {
  const t = useTranslations("scores.form");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [score, setScore] = useState<MatchScore>(() => scoreToInput(format, initial?.score ?? null));
  const [finish, setFinish] = useState<MatchFinish>(initial?.finish ?? "played");
  // Forfait / abandon : l'équipe concernée (perdante).
  const [loser, setLoser] = useState<Side | null>(
    initial?.finish && initial.finish !== "played" && initial.winner ? (initial.winner === teamA.id ? "b" : "a") : null,
  );
  const [chosen, setChosen] = useState<Side | null>(
    initial?.finish === "played" && initial.winner ? (initial.winner === teamA.id ? "a" : "b") : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const opts = { knockout, allowsDraw, sport };
  const normalized = normalizeScore(format, score);
  const tb = tiebreakInputs(format, score, opts);
  const check =
    finish === "played"
      ? checkScore(format, normalized, { ...opts, chosen: tb.chooseQualified ? chosen : null })
      : checkScore(format, normalized, { ...opts, finish, chosen: loser ? (loser === "a" ? "b" : "a") : null });
  const name = (side: Side) => (side === "a" ? teamA.name : teamB.name);
  const rows = scoreRows(format);

  const setCell = (row: number, side: 0 | 1, value: number, max: number) => {
    if (score.kind !== "sets") return;
    const sets = score.sets.map((p) => [...p] as [number, number]);
    sets[row][side] = Math.max(0, Math.min(max, Math.round(value) || 0));
    setScore({ kind: "sets", sets });
  };
  const setGoals = (patch: Partial<Extract<MatchScore, { kind: "goals" }>>) => {
    if (score.kind !== "goals") return;
    setScore({ ...score, ...patch });
  };

  const submit = () => {
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError(null);
    const winner = check.winner ? (check.winner === "a" ? teamA.id : teamB.id) : null;
    startTransition(async () => {
      const result = await onSubmit({ score: finish === "walkover" ? null : normalized, finish, winner });
      if (!result.ok) setError(result.error ?? "errors.data.unknown");
    });
  };

  const banner = (() => {
    if (finish !== "played") {
      if (!loser) return { tone: "warn" as const, title: t("incompleteTitle"), text: t(finish === "walkover" ? "chooseWalkover" : "chooseRetired") };
      return { tone: "ok" as const, title: t("winnerTitle"), text: t(finish === "walkover" ? "walkoverWinner" : "retiredWinner", { team: name(loser === "a" ? "b" : "a") }) };
    }
    if (!check.ok) return { tone: "warn" as const, title: t("incompleteTitle"), text: errorText(check.error) };
    if (!check.winner) return { tone: "ok" as const, title: t("drawTitle"), text: t("drawText") };
    const sets = "sets" in check && check.sets ? check.sets : null;
    return {
      tone: "ok" as const,
      title: t("winnerTitle"),
      text: sets
        ? t("winnerSets", { team: name(check.winner), won: Math.max(...sets), lost: Math.min(...sets) })
        : t("winnerText", { team: name(check.winner) }),
    };
  })();

  const stepper = (label: string, value: number, max: number, onChange: (v: number) => void, highlight = false) => (
    <span className={`flex items-center justify-between rounded-[14px] bg-card ring-2 ${highlight ? "ring-accent" : "ring-transparent"}`}>
      <button type="button" aria-label={common("decrease", { label })} onClick={() => onChange(value - 1)} className="size-11 shrink-0 text-xl font-semibold text-accent">
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full min-w-0 [appearance:textfield] bg-transparent text-center font-display text-[24px] outline-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" aria-label={common("increase", { label })} onClick={() => onChange(value + 1)} className="size-11 shrink-0 text-xl font-semibold text-accent">
        +
      </button>
    </span>
  );

  const teamChooser = (value: Side | null, onChange: (s: Side) => void, label: string) => (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold">{label}</span>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2">
        {(["a", "b"] as const).map((side) => (
          <button
            key={side}
            type="button"
            role="radio"
            aria-checked={value === side}
            onClick={() => onChange(side)}
            className={`min-h-12 rounded-full px-3 text-sm font-semibold ${value === side ? "bg-accent text-on-accent" : "border border-field bg-card"}`}
          >
            {name(side)}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label={t("finishLabel")} className="flex rounded-[26px] bg-foreground/8 p-1">
        {(["played", "walkover", "retired"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={finish === f}
            onClick={() => {
              setFinish(f);
              setError(null);
            }}
            className={`h-11 flex-1 rounded-[22px] text-sm font-semibold ${finish === f ? "bg-card shadow-sm" : ""}`}
          >
            {t(`finish.${f}`)}
          </button>
        ))}
      </div>

      {finish !== "played" && teamChooser(loser, setLoser, t(finish === "walkover" ? "whoWalkover" : "whoRetired"))}

      {finish !== "walkover" && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-[minmax(70px,auto)_1fr_1fr] items-end gap-2 text-center text-sm font-semibold">
            <span />
            <span className="break-words">{teamA.name}</span>
            <span className="break-words">{teamB.name}</span>
          </div>
          {score.kind === "sets"
            ? rows.map((row, i) => {
                const pair = score.sets[i] ?? [0, 0];
                const max = rowMax(row);
                const label = t("set", { n: i + 1 });
                return (
                  <div key={i} className="grid grid-cols-[minmax(70px,auto)_1fr_1fr] items-center gap-2">
                    <span className="flex flex-col text-sm font-semibold">
                      {format.type === "super_tiebreak" ? t("hint.superTiebreak") : label}
                      <span className="text-xs font-normal text-muted">{t(`hint.${row.kind}`)}</span>
                    </span>
                    {stepper(`${label}, ${teamA.name}`, pair[0], max, (v) => setCell(i, 0, v, max), pair[0] > pair[1])}
                    {stepper(`${label}, ${teamB.name}`, pair[1], max, (v) => setCell(i, 1, v, max), pair[1] > pair[0])}
                  </div>
                );
              })
            : (
              <>
                <div className="grid grid-cols-[minmax(70px,auto)_1fr_1fr] items-center gap-2">
                  <span className="text-sm font-semibold">{t("timedLabel", { sport })}</span>
                  {stepper(`${teamA.name}`, score.a, 999, (v) => setGoals({ a: Math.max(0, v) }), score.a > score.b)}
                  {stepper(`${teamB.name}`, score.b, 999, (v) => setGoals({ b: Math.max(0, v) }), score.b > score.a)}
                </div>
                {sport === "rugby" && (
                  <div className="grid grid-cols-[minmax(70px,auto)_1fr_1fr] items-center gap-2">
                    <span className="flex flex-col text-sm font-semibold">
                      {t("tries")}
                      <span className="text-xs font-normal text-muted">{t("triesHint")}</span>
                    </span>
                    {stepper(t("triesOf", { team: teamA.name }), score.tries?.[0] ?? 0, 99, (v) => setGoals({ tries: [Math.max(0, v), score.tries?.[1] ?? 0] }))}
                    {stepper(t("triesOf", { team: teamB.name }), score.tries?.[1] ?? 0, 99, (v) => setGoals({ tries: [score.tries?.[0] ?? 0, Math.max(0, v)] }))}
                  </div>
                )}
                {tb.extraTime && (
                  <label className="flex items-center gap-3 rounded-[14px] bg-card px-4 py-3 text-sm font-semibold">
                    <input type="checkbox" checked={!!score.extraTime} onChange={(e) => setGoals({ extraTime: e.target.checked })} className="size-5 accent-accent" />
                    {t("extraTime")}
                  </label>
                )}
                {(tb.shootout || (score.shootout && score.a === score.b)) && (
                  <div className="grid grid-cols-[minmax(70px,auto)_1fr_1fr] items-center gap-2">
                    <span className="text-sm font-semibold">{capitalize(tiebreakLabel(i18n, "penalties", sport), i18n.locale)}</span>
                    {stepper(`${teamA.name}`, score.shootout?.[0] ?? 0, 99, (v) => setGoals({ shootout: [Math.max(0, v), score.shootout?.[1] ?? 0] }))}
                    {stepper(`${teamB.name}`, score.shootout?.[1] ?? 0, 99, (v) => setGoals({ shootout: [score.shootout?.[0] ?? 0, Math.max(0, v)] }))}
                  </div>
                )}
                {tb.chooseQualified && teamChooser(chosen, setChosen, t("qualified"))}
              </>
            )}
        </div>
      )}

      <div
        aria-live="polite"
        className={`flex flex-col gap-0.5 rounded-[16px] px-4 py-3 ${banner.tone === "ok" ? "bg-accent text-on-accent" : "border border-warning-line bg-warning-surface text-warning"}`}
      >
        <span className="text-xs font-semibold tracking-[1px] uppercase">{banner.title}</span>
        <span className="font-display text-lg leading-tight">{banner.text}</span>
      </div>
      {note && <p className="text-[13px] text-muted">{note}</p>}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {errorText(error)}
        </p>
      )}
      <button type="button" onClick={submit} disabled={pending} className={bigPrimaryButton}>
        {submitLabel}
      </button>
    </div>
  );
}
