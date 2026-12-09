"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition, type ReactNode } from "react";
import { formatDateRange, myRegistrationState, myRegistrationText, registrationPath, sportLabel } from "@tournois/core";
import type { MyRegistration } from "@tournois/supabase";
import { card } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { cancelRegistrationAction } from "@/lib/tournament-actions";

/**
 * « Mes demandes d'inscription » (tous tournois) : statut, position dans la liste d'attente, place obtenue
 * depuis la liste d'attente, retrait, lien vers le formulaire du tableau.
 */
export function MyRegistrations({ registrations }: { registrations: MyRegistration[] }) {
  const t = useTranslations("waitlist.mine");
  const mt = useTranslations("waitlist.manager");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const withdraw = (r: MyRegistration) =>
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await cancelRegistrationAction(r.id);
        setConfirm(null);
        setMessage(result.ok ? { tone: "success", text: t("withdrawn") } : { tone: "error", text: result.error ? errorText(result.error) : t("withdrawFailed") });
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });

  if (!registrations.length) return <p className={`${card} p-4 text-sm text-muted`}>{t("empty")}</p>;

  return (
    <div className="flex flex-col gap-3">
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}
      <ul className={card}>
        {registrations.map((r, i) => {
          const state = myRegistrationState(r);
          const canWithdraw = r.status === "pending" || r.status === "waitlisted" || (r.status === "confirmed" && !r.draw.generated);
          const good = state.kind === "confirmed" || (state.kind === "promoted" && state.confirmed);
          return (
            <li key={r.id} className={`flex flex-col gap-2 px-4 py-3.5 ${i < registrations.length - 1 ? "border-b border-line-subtle" : ""}`}>
              <span className="text-xs font-semibold uppercase tracking-[1px] text-muted">
                {sportLabel(i18n, r.tournament.sport)} · {r.tournament.city} · {formatDateRange(i18n, r.tournament.startsOn, r.tournament.endsOn, false)}
              </span>
              <div className="flex items-start gap-3">
                <span className="flex min-w-0 grow flex-col gap-0.5">
                  <strong className="break-words">{r.displayName}</strong>
                  <span className="text-sm text-muted">{t("draw", { tournament: r.tournament.name, draw: r.draw.name })}</span>
                </span>
                {state.kind === "waitlisted" && (
                  <span className="shrink-0 rounded-[10px] border border-warning-line bg-warning-surface px-2 py-1 font-display text-sm text-warning">
                    {mt("rank", { rank: state.rank })}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <StatusPill tone={good ? "accent" : state.kind === "rejected" ? "neutral" : "warning"}>{myRegistrationText(i18n, state)}</StatusPill>
                <Link href={registrationPath(r.tournament.publicSlug, r.draw.id)} className="text-sm font-semibold text-accent hover:underline">
                  {t("open")} →
                </Link>
                {canWithdraw && confirm !== r.id && (
                  <button type="button" onClick={() => setConfirm(r.id)} className="text-sm font-semibold text-danger hover:underline">
                    {t("withdraw")}
                  </button>
                )}
              </div>
              {confirm === r.id && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>{t("confirmWithdraw", { team: r.displayName, confirmed: r.status === "confirmed" || !!r.promotedAt ? "yes" : "no" })}</span>
                  <button type="button" onClick={() => withdraw(r)} disabled={pending} className="min-h-9 rounded-full bg-danger px-3 font-semibold text-card">
                    {t("withdraw")}
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className="min-h-9 rounded-full px-3 font-semibold hover:bg-foreground/5">
                    {common("cancel")}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Statut d'une inscription : pastille qui passe à la ligne (textes longs sur téléphone). */
export function StatusPill({ tone, children }: { tone: "neutral" | "warning" | "accent"; children: ReactNode }) {
  const tones = {
    neutral: "bg-foreground/8 text-foreground",
    warning: "bg-warning-surface text-warning border border-warning-line",
    accent: "bg-accent text-on-accent",
  };
  return <span className={`inline-flex max-w-full rounded-2xl px-3 py-1 text-xs font-semibold break-words ${tones[tone]}`}>{children}</span>;
}
