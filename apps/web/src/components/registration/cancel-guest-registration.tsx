"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { cancelGuestRegistrationAction } from "@/lib/guest-registration-actions";
import { useErrorText } from "@/lib/i18n";

type Outcome = "cancelled" | "unknown" | "in_pool" | "rejected";

/** Bouton « Annuler ma demande » de la page d'annulation (jeton à usage unique), puis le résultat. */
export function CancelGuestRegistration({ token, initial }: { token: string; initial: Outcome | null }) {
  const t = useTranslations("publicRegistration.cancel");
  const errorText = useErrorText();
  const [outcome, setOutcome] = useState<Outcome | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (outcome) {
    const text = outcome === "cancelled" ? t("done") : outcome === "in_pool" ? t("inPool") : outcome === "rejected" ? t("rejected") : t("unknown");
    return (
      <p role="status" className={`rounded-[14px] px-3.5 py-3 text-sm ${outcome === "cancelled" ? "bg-glow font-semibold" : "bg-warning-surface"}`}>
        {text}
      </p>
    );
  }

  const cancel = () =>
    startTransition(async () => {
      setError(null);
      try {
        const result = await cancelGuestRegistrationAction(token);
        if (result.ok) setOutcome(result.data.status);
        else setError(errorText(result.error));
      } catch {
        setError(t("failed"));
      }
    });

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-muted">{t("confirmHint")}</p>
      <button
        type="button"
        onClick={cancel}
        disabled={pending}
        aria-busy={pending}
        className="h-12 rounded-full bg-danger px-5 font-semibold text-card hover:brightness-110 disabled:opacity-60"
      >
        {t("confirm")}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
