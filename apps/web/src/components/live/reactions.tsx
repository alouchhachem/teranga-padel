"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { LIVE_REACTIONS, emptyReactions, type LiveReaction } from "@tournois/core";
import { reactToMatch } from "@tournois/supabase";
import { useDeviceId } from "@/lib/live";
import { createClient } from "@/lib/supabase/client";

/**
 * Réactions émojis d'un match (page publique du match) : compteurs visibles par tous, mis à jour en
 * direct ; réagir sans compte (identifiant anonyme de l'appareil), une fois toutes les 10 s par émoji.
 * À rendre avec `key={matchId}` : un autre match repart de ses propres compteurs.
 */
export function Reactions({ matchId, counts, compact = false }: { matchId: string; counts: Record<LiveReaction, number> | undefined; compact?: boolean }) {
  const t = useTranslations("live");
  const device = useDeviceId();
  // Derniers compteurs reçus après une réaction de l'appareil ; affichés avec ceux du direct (le plus grand).
  const [local, setLocal] = useState<Record<LiveReaction, number>>(emptyReactions);
  const [message, setMessage] = useState<string | null>(null);
  const [burst, setBurst] = useState<LiveReaction | null>(null);

  const shown = (r: LiveReaction) => Math.max(counts?.[r] ?? 0, local[r] ?? 0);
  useEffect(() => {
    if (!burst) return;
    const id = setTimeout(() => setBurst(null), 500);
    return () => clearTimeout(id);
  }, [burst]);

  const react = async (emoji: LiveReaction) => {
    if (!device) return;
    setBurst(emoji);
    try {
      const result = await reactToMatch(createClient(), matchId, emoji, device);
      setLocal(result.counts);
      setMessage(result.ok ? null : result.reason === "cooldown" ? t("reactCooldown", { seconds: result.retryIn || 10 }) : t("reactLimit"));
    } catch {
      setMessage(t("reactError"));
    }
  };

  return (
    <div className={`flex flex-col gap-1.5 ${compact ? "" : "items-center"}`}>
      <div role="group" aria-label={t("reactions")} className="flex flex-wrap justify-center gap-2">
        {LIVE_REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            disabled={!device}
            onClick={() => void react(emoji)}
            aria-label={t("react", { emoji, count: shown(emoji) })}
            className={`flex h-11 min-w-[4.25rem] items-center justify-center gap-1.5 rounded-full border border-field bg-card px-3 text-lg transition hover:bg-foreground/5 active:scale-95 disabled:opacity-50 ${burst === emoji ? "scale-110" : ""}`}
          >
            <span aria-hidden>{emoji}</span>
            <span className="font-display text-sm tabular-nums">{shown(emoji)}</span>
          </button>
        ))}
      </div>
      <span role="status" className="min-h-4 text-center text-xs text-muted">
        {message ?? (compact ? "" : t("reactionsHint"))}
      </span>
    </div>
  );
}
