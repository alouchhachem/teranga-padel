"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useErrorText } from "@/lib/i18n";
import { publishTournamentAction } from "@/lib/tournament-actions";
import { primaryButton } from "./ui";

/** « Publier le tournoi » : brouillon → publié, avec confirmation. */
export function PublishButton({ tournamentId, isPublic }: { tournamentId: string; isPublic: boolean }) {
  const t = useTranslations("tournament.publish");
  const errorText = useErrorText();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const publish = () =>
    startTransition(async () => {
      setError(null);
      try {
        const result = await publishTournamentAction(tournamentId);
        if (!result.ok) setError(result.error ? errorText(result.error) : t("failed"));
        else setConfirming(false);
      } catch {
        setError(errorText("errors.data.network"));
      }
    });

  return (
    <div className="flex flex-col gap-2">
      {confirming ? (
        <div className="flex flex-col gap-2.5">
          <p className="text-sm">
            {isPublic ? t("confirmPublic") : t("confirmPrivate")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={publish} disabled={pending} aria-busy={pending} className={primaryButton}>
              {pending ? t("publishing") : t("confirm")}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={pending}
              className="min-h-12 rounded-full px-4 text-[15px] font-semibold hover:bg-foreground/5"
            >
              {t("cancel")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={`${primaryButton} self-start`}>
          {t("publish")}
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
