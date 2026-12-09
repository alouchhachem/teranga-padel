"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Switch } from "@/components/tournament/controls";
import { useErrorText } from "@/lib/i18n";
import { setPlayerScoreEntryAction } from "@/lib/match-actions";

/** Option « Score saisi par les joueurs » (désactivée par défaut), enregistrée immédiatement. */
export function PlayerScoringSwitch({ tournamentId, value }: { tournamentId: string; value: boolean }) {
  const t = useTranslations("scores.option");
  const errorText = useErrorText();
  const [checked, setChecked] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="font-display text-xl">{t("title")}</h2>
      <Switch
        checked={checked}
        disabled={pending}
        label={t("label")}
        hint={t("hint")}
        onChange={(next) =>
          startTransition(async () => {
            setChecked(next);
            const result = await setPlayerScoreEntryAction(tournamentId, next);
            if (!result.ok) {
              setChecked(!next);
              setError(result.error ?? "errors.data.unknown");
            } else setError(null);
          })
        }
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {errorText(error)}
        </p>
      )}
    </div>
  );
}
