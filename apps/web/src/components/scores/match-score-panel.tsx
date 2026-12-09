"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { SPORTS, formatScore, type MatchFinish, type MatchScore, type ScoreFormat, type SportId } from "@tournois/core";
import type { ScoreReport } from "@tournois/core";
import { useRouter } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { clearMatchResultAction, saveMatchResultAction } from "@/lib/match-actions";
import { outlineButton } from "@/components/tournament/ui";
import { ScoreForm } from "./score-form";
import { StartMatchButton } from "./start-match-button";

/** Saisie / correction du score d'un match par l'équipe d'organisation (et les arbitres). */
export function MatchScorePanel({
  matchId,
  format,
  sport,
  knockout,
  teamA,
  teamB,
  status,
  initial,
  initialFinish,
  report,
  backHref,
}: {
  matchId: string;
  format: ScoreFormat;
  sport: SportId;
  knockout: boolean;
  teamA: { id: string; name: string };
  teamB: { id: string; name: string };
  status: "scheduled" | "in_progress" | "finished" | "cancelled";
  initial: { score: MatchScore | null; finish: MatchFinish | null; winner: string | null } | null;
  initialFinish: MatchFinish | null;
  report: ScoreReport | null;
  backHref: string;
}) {
  const t = useTranslations("scores.page");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [confirmClear, setConfirmClear] = useState(false);
  const reporter = report ? (report.teamId === teamA.id ? teamA.name : teamB.name) : "";

  const done = (result: { ok: boolean; error?: string }) => {
    if (result.ok) router.push(backHref);
    else setMessage({ ok: false, text: errorText(result.error) });
    return result;
  };

  return (
    <div className="flex flex-col gap-4">
      {report && (
        <div className="flex flex-col gap-2 rounded-[18px] border border-warning-line bg-warning-surface p-4">
          <span className="font-semibold">{t(report.status === "disputed" ? "reportDisputed" : "reportPending", { team: reporter })}</span>
          <span className="font-display text-lg">
            {report.finish === "walkover"
              ? t("reportWalkover", { team: report.winner === teamA.id ? teamB.name : teamA.name })
              : formatScore(i18n, report.score, sport)}
          </span>
          <button
            type="button"
            disabled={pending}
            className={`${outlineButton} self-start`}
            onClick={() =>
              startTransition(async () => {
                done(await saveMatchResultAction(matchId, { score: report.score, finish: report.finish, winner: report.winner }));
              })
            }
          >
            {t("acceptReport")}
          </button>
        </div>
      )}
      <ScoreForm
        format={format}
        sport={sport}
        knockout={knockout}
        allowsDraw={SPORTS[sport].allowsDraw}
        teamA={teamA}
        teamB={teamB}
        initial={initial ?? (initialFinish ? { score: null, finish: initialFinish, winner: null } : null)}
        submitLabel={status === "finished" ? t("correct") : t("submit")}
        note={t("note")}
        onSubmit={async (input) => {
          const result = await saveMatchResultAction(matchId, input);
          if (result.ok) router.push(backHref);
          return result;
        }}
      />
      <div className="flex flex-wrap gap-2">
        <StartMatchButton matchId={matchId} status={status} compact />
        {status === "finished" &&
          (confirmClear ? (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              {t("clearConfirm")}
              <button
                type="button"
                disabled={pending}
                className={`${outlineButton} border-danger text-danger`}
                onClick={() => startTransition(async () => void done(await clearMatchResultAction(matchId)))}
              >
                {t("clear")}
              </button>
              <button type="button" className={outlineButton} onClick={() => setConfirmClear(false)}>
                {t("keep")}
              </button>
            </span>
          ) : (
            <button type="button" className={outlineButton} onClick={() => setConfirmClear(true)}>
              {t("clear")}
            </button>
          ))}
      </div>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-accent" : "text-danger"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
