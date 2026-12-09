"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { useErrorText } from "@/lib/i18n";
import { setMatchLiveAction } from "@/lib/match-actions";
import { outlineButton } from "@/components/tournament/ui";

type Status = "scheduled" | "in_progress" | "finished" | "cancelled";

/**
 * Démarrage manuel d'un match : il passe « en cours » pour tout le monde (planning, liste des matchs,
 * pages publiques). Sans rapport avec le LIVE scoring. Un match en cours peut être remis « à venir ».
 */
export function StartMatchButton({
  matchId,
  status,
  compact = false,
  onDone,
}: {
  matchId: string;
  status: Status;
  compact?: boolean;
  /** Appelé après un démarrage / une remise « à venir » réussis (ex. fermer la fenêtre). */
  onDone?: () => void;
}) {
  const t = useTranslations("scores.start");
  const errorText = useErrorText();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  if (status === "finished" || status === "cancelled") return null;
  const live = status === "in_progress";
  const toggle = () =>
    startTransition(async () => {
      const result = await setMatchLiveAction(matchId, !live);
      setMessage(result.ok ? { ok: true, text: live ? t("unstarted") : t("started") } : { ok: false, text: errorText(result.error) });
      if (result.ok) {
        router.refresh();
        onDone?.();
      }
    });
  return (
    <div className="flex flex-col gap-1.5">
      {live ? (
        <button type="button" disabled={pending} onClick={toggle} className={`${outlineButton} ${compact ? "min-h-11 text-sm" : ""}`}>
          {t("unstart")}
        </button>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={toggle}
          className="flex items-center gap-3 rounded-[18px] bg-[#D92D20] p-4 text-left text-white transition hover:brightness-110 disabled:opacity-60"
        >
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-white/20">
            <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5.5v13l11-6.5z" />
            </svg>
          </span>
          <span className="flex grow flex-col">
            <span className="font-display tracking-[1px] uppercase">{t("start")}</span>
            {!compact && <span className="text-[13px] opacity-90">{t("startHint")}</span>}
          </span>
        </button>
      )}
      {message && (
        <p role="status" className={`text-sm ${message.ok ? "text-accent" : "text-danger"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
