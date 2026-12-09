"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { optoutPaymentReminders } from "@tournois/supabase";
import { createClient } from "@/lib/supabase/client";

/** Bouton « Ne plus recevoir les relances » (jeton du lien de l'e-mail), puis le résultat. */
export function ReminderOptoutButton({ token, team, already }: { token: string; team: string; already: boolean }) {
  const t = useTranslations("reminderOptout");
  const [outcome, setOutcome] = useState<"done" | "already" | "unknown" | null>(already ? "already" : null);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  if (outcome) {
    return (
      <p role="status" className={`rounded-[14px] px-3.5 py-3 text-sm ${outcome === "unknown" ? "bg-warning-surface" : "bg-glow font-semibold"}`}>
        {outcome === "done" ? t("done", { team }) : outcome === "already" ? t("already", { team }) : t("unknown")}
      </p>
    );
  }

  const confirm = () =>
    startTransition(async () => {
      setError(false);
      try {
        setOutcome(await optoutPaymentReminders(createClient(), token));
      } catch {
        setError(true);
      }
    });

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-muted">{t("note")}</p>
      <button
        type="button"
        onClick={confirm}
        disabled={pending}
        aria-busy={pending}
        className="h-12 rounded-full bg-foreground px-5 font-semibold text-background hover:brightness-110 disabled:opacity-60"
      >
        {t("confirm")}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {t("error")}
        </p>
      )}
    </div>
  );
}
