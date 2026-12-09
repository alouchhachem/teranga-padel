"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { callButtonKey, callHeadline, callPreviewText, deliveryLabel, type CallDelivery, type DeliveryTone, type MatchCall, type MatchCalls } from "@tournois/core";
import { callMatch, getDataErrorMessage, getMatchCalls } from "@tournois/supabase";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";

type Status = "scheduled" | "in_progress" | "finished" | "cancelled";

const TONES: Record<DeliveryTone, string> = {
  ok: "bg-glow text-accent",
  sent: "bg-warning-surface text-warning",
  pending: "bg-foreground/8 text-muted",
  warning: "bg-danger/10 text-danger",
  muted: "bg-foreground/8 text-muted",
};

const inFlight = (call: MatchCall | undefined) =>
  !!call && call.deliveries.some((d) => d.status === "pending" || d.status === "sending") && Date.now() - new Date(call.createdAt).getTime() < 5 * 60_000;

/**
 * « 📣 Appeler les équipes » (maquette Appel-Organisateur) : organisateur, co-organisateurs, arbitres. Avant le
 * premier appel, ce que recevra chaque équipe ; ensuite « Rappeler les équipes » et le détail par équipe
 * (notification reçue, e-mail envoyé, rien), relu toutes les 3 s tant que des envois sont en cours.
 */
export function CallTeamsButton({ matchId, court, status, onCalled }: { matchId: string; court: string | null; status: Status; onCalled?: () => void }) {
  const t = useTranslations("calls.button");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<MatchCalls | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [wait, setWait] = useState(0);

  const load = useCallback(async () => {
    try {
      const next = await getMatchCalls(createClient(), matchId);
      setData(next);
      setWait(next.retryIn);
    } catch (e) {
      setError(getDataErrorMessage(e));
    }
  }, [matchId]);

  useEffect(() => {
    // Chargement à l'ouverture de la fenêtre du match.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Détail relu tant que les envois du dernier appel sont en cours.
  const latest = data?.calls[0];
  useEffect(() => {
    if (!inFlight(latest)) return;
    const id = setTimeout(() => void load(), 3000);
    return () => clearTimeout(id);
  }, [latest, load]);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  if (status === "finished" || status === "cancelled") return null;

  const call = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await callMatch(createClient(), matchId);
      if (result.status === "too_soon") setWait(result.retryIn);
      else if (result.status === "limit") setError(t("limit"));
      else onCalled?.();
      await load();
    } catch (e) {
      setError(getDataErrorMessage(e));
    } finally {
      setPending(false);
    }
  };

  const calls = data?.calls ?? [];
  const label = t(callButtonKey(calls));
  const disabled = pending || !data || wait > 0;
  return (
    <div className="flex flex-col gap-2" data-testid="call-teams">
      <button
        type="button"
        onClick={call}
        disabled={disabled}
        className="flex items-center gap-3 rounded-[18px] bg-accent p-3.5 text-left text-on-accent transition hover:brightness-110 disabled:opacity-60"
      >
        <span aria-hidden className="grid size-[42px] shrink-0 place-items-center rounded-full bg-on-accent/15 text-xl">
          📣
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="font-display text-[15px] tracking-[1px] uppercase">{pending ? t("sending") : label}</span>
          <span className="text-[13px] opacity-85">{wait > 0 ? t("wait", { seconds: wait }) : court ? t("hint", { court }) : t("hintNoCourt")}</span>
        </span>
      </button>
      {!data && !error && <span className="text-[13px] text-muted">{t("loading")}</span>}
      {data && calls.length === 0 && data.preview.length > 0 && <span className="text-[13px] text-muted">{callPreviewText(i18n, data.preview)}</span>}
      {latest && <CallDetail call={latest} />}
      {calls.length > 1 && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-semibold text-muted">{t("older")}</summary>
          <div className="mt-2 flex flex-col gap-2">
            {calls.slice(1).map((c) => (
              <CallDetail key={c.id} call={c} />
            ))}
          </div>
        </details>
      )}
      {data?.reminderMinutes ? <span className="text-xs text-muted">⏰ {t("reminderOn", { minutes: data.reminderMinutes })}</span> : null}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {errorText(error)}
        </p>
      )}
    </div>
  );
}

function CallDetail({ call }: { call: MatchCall }) {
  const i18n = useCoreI18n();
  return (
    <div className="flex flex-col gap-2 rounded-[16px] border border-line-subtle bg-card p-3.5" data-testid="call-detail">
      <span className="text-sm font-semibold text-accent">✓ {callHeadline(i18n, call)}</span>
      {call.deliveries.map((d, i) => (
        <DeliveryRow key={`${d.label}-${i}`} delivery={d} />
      ))}
    </div>
  );
}

export function DeliveryRow({ delivery }: { delivery: CallDelivery }) {
  const i18n = useCoreI18n();
  const view = deliveryLabel(i18n, delivery);
  return (
    <span className="flex flex-col gap-0.5 text-[13px]">
      <span className="flex items-center gap-2">
        <span className="min-w-0 grow">
          <strong>{delivery.label}</strong> <span className="text-muted">· {view.how}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${TONES[view.tone]}`}>{view.state}</span>
      </span>
      {view.note && <span className="text-xs text-muted">{view.note}</span>}
    </span>
  );
}
