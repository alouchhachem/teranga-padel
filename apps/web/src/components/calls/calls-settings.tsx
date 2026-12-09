"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { ANNOUNCEMENT_MAX, CALL_REMINDER_OPTIONS, announcementSummary, callTime, type CallOverview, type CallReminderMinutes } from "@tournois/core";
import { getCallOverview, getDataErrorMessage, hideAnnouncement, saveCallSettings, sendAnnouncement } from "@tournois/supabase";
import { Switch } from "@/components/tournament/controls";
import { card, primaryButton, selectClass, Skeleton } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { DeliveryRow } from "./call-teams-button";

/**
 * Réglages « Appels et annonces » (maquette Appel-Reglages) : équipes joignables, rappel automatique
 * 5 / 10 / 15 / 30 min (désactivé par défaut), e-mail de secours, annonce à tous ou à un tableau, annonces envoyées.
 */
export function CallsSettings({ tournamentId, draws }: { tournamentId: string; draws: { id: string; name: string }[] }) {
  const t = useTranslations("calls.settings");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<CallOverview | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [message, setMessage] = useState("");
  const [drawId, setDrawId] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getCallOverview(createClient(), tournamentId));
    } catch (e) {
      setStatus({ ok: false, text: errorText(getDataErrorMessage(e)) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- errorText est recréé à chaque rendu
  }, [tournamentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Détail relu tant que des envois de la dernière annonce sont en cours.
  const latest = data?.announcements[0];
  useEffect(() => {
    if (!latest || !latest.deliveries.some((d) => d.status === "pending" || d.status === "sending")) return;
    if (Date.now() - new Date(latest.createdAt).getTime() > 5 * 60_000) return;
    const id = setTimeout(() => void load(), 3000);
    return () => clearTimeout(id);
  }, [latest, load]);

  if (!data) return status ? <p className="text-sm text-danger">{status.text}</p> : <Skeleton className="h-96" />;

  const save = async (patch: Partial<{ reminderMinutes: CallReminderMinutes | null; emailFallback: boolean }>) => {
    const next = { reminderMinutes: (data.reminderMinutes ?? null) as CallReminderMinutes | null, emailFallback: data.emailFallback, ...patch };
    setData({ ...data, ...next });
    try {
      await saveCallSettings(createClient(), tournamentId, next);
      setStatus({ ok: true, text: t("saved") });
      await load();
    } catch (e) {
      setStatus({ ok: false, text: errorText(getDataErrorMessage(e)) });
      await load();
    }
  };

  const send = async () => {
    setSending(true);
    setSent(null);
    try {
      const result = await sendAnnouncement(createClient(), tournamentId, { message, drawId: drawId || null });
      if (result.status === "too_soon") setSent({ ok: false, text: t("tooSoon", { seconds: result.retryIn }) });
      else if (result.status === "limit") setSent({ ok: false, text: t("limit") });
      else {
        setMessage("");
        setSent({ ok: true, text: `${t("sent")} · ${announcementSummary(i18n, result.announcement.deliveries)}` });
        setOpen(result.announcement.id);
      }
      await load();
    } catch (e) {
      setSent({ ok: false, text: errorText(getDataErrorMessage(e)) });
    } finally {
      setSending(false);
    }
  };

  const hide = async (id: string) => {
    try {
      await hideAnnouncement(createClient(), id);
      await load();
    } catch (e) {
      setStatus({ ok: false, text: errorText(getDataErrorMessage(e)) });
    }
  };

  const reach = data.reach;
  const reached = reach.push + reach.email;
  const reminderOn = data.reminderMinutes !== null;
  const drawName = (id: string | null) => draws.find((d) => d.id === id)?.name ?? "";

  return (
    <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 rounded-[18px] bg-foreground px-4 py-3.5 text-background" data-testid="calls-reach">
          <span className="text-[13px] opacity-75">{t("reachTitle")}</span>
          <span className="font-display text-[26px]">
            {reached} / {reach.teams}
          </span>
          <span className="text-[13px] opacity-75">
            {reach.teams ? t("reachDetail", { push: reach.push, email: reach.email, none: reach.noAccount + reach.unreachable }) : t("reachEmpty")}
          </span>
        </div>

        <div className={`${card} flex flex-col gap-3 p-1`}>
          <Switch
            checked={reminderOn}
            onChange={(on) => void save({ reminderMinutes: on ? 10 : null })}
            label={t("reminderTitle")}
            hint={reminderOn ? t("reminderOn", { minutes: data.reminderMinutes! }) : t("reminderOff")}
          />
          {reminderOn && (
            <div className="flex flex-wrap gap-2 px-4 pb-1" role="radiogroup" aria-label={t("reminderChoice")}>
              {CALL_REMINDER_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={data.reminderMinutes === m}
                  onClick={() => void save({ reminderMinutes: m })}
                  className={`h-9 rounded-full px-3.5 text-[13px] font-semibold ${data.reminderMinutes === m ? "bg-accent text-on-accent" : "border border-field bg-card"}`}
                >
                  {t("minutes", { minutes: m })}
                </button>
              ))}
            </div>
          )}
          <p className="px-4 pb-3 text-[13px] text-muted">{t("manualHint")}</p>
        </div>

        <Switch checked={data.emailFallback} onChange={(on) => void save({ emailFallback: on })} label={t("emailTitle")} hint={t("emailHint")} />
        {status && (
          <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-accent" : "text-danger"}`}>
            {status.text}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-4">
        <div className={`${card} flex flex-col gap-3 p-4`}>
          <span className="font-semibold">{t("announceTitle")}</span>
          <label className="flex flex-col gap-1.5">
            <span className="sr-only">{t("message")}</span>
            <textarea
              value={message}
              maxLength={ANNOUNCEMENT_MAX}
              rows={3}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("placeholder")}
              className="min-h-[84px] rounded-xl border border-field bg-background px-3 py-2.5 text-[15px] outline-none focus:border-accent"
            />
            <span className="self-end text-xs text-muted">
              {message.length}/{ANNOUNCEMENT_MAX}
            </span>
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            {t("recipients")}
            <select value={drawId} onChange={(e) => setDrawId(e.target.value)} className={selectClass}>
              <option value="">{t("allDraws")}</option>
              {draws.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <span className="text-[13px] text-muted">{t("announceHint")}</span>
          <button type="button" className={primaryButton} disabled={sending || !message.trim()} onClick={send}>
            {t("send")}
          </button>
          {sent && (
            <p role={sent.ok ? "status" : "alert"} className={`text-[13px] font-semibold ${sent.ok ? "text-accent" : "text-danger"}`}>
              {sent.ok ? "✓ " : ""}
              {sent.text}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          <h2 className="font-display text-xl">{t("historyTitle")}</h2>
          {data.announcements.length === 0 && <p className={`${card} p-4 text-sm text-muted`}>{t("historyEmpty")}</p>}
          {data.announcements.map((a) => (
            <div key={a.id} className={`${card} flex flex-col gap-2 p-4 ${a.hidden ? "opacity-70" : ""}`} data-testid="announcement">
              <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">
                {callTime(a.createdAt)} · {a.drawId ? t("toDraw", { draw: drawName(a.drawId) }) : t("toAll")}
                {a.createdByName ? ` · ${a.createdByName}` : ""}
              </span>
              <p className="text-[15px] whitespace-pre-wrap">{a.message}</p>
              <span className="text-[13px] text-muted">{announcementSummary(i18n, a.deliveries)}</span>
              {open === a.id && (
                <div className="flex flex-col gap-1.5 border-t border-line-subtle pt-2">
                  {a.deliveries.map((d, i) => (
                    <DeliveryRow key={`${d.label}-${i}`} delivery={d} />
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-3 text-[13px] font-semibold">
                <button type="button" className="text-accent underline" onClick={() => setOpen(open === a.id ? null : a.id)}>
                  {open === a.id ? t("hideDetails") : t("details")}
                </button>
                {a.hidden ? (
                  <span className="text-muted">{t("hidden")}</span>
                ) : (
                  <button type="button" className="text-danger underline" onClick={() => void hide(a.id)}>
                    {t("hide")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
