"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  REMINDER_MESSAGE_MAX,
  defaultReminderText,
  fillReminderMessage,
  formatMoney,
  messageSegments,
  nextReminderLabel,
  reminderResultSummary,
  reminderTokenLabels,
  toStoredMessage,
  type Currency,
  type PaymentRemindersData,
  type PaymentRow,
  type ReminderChannel,
  type ReminderToken,
} from "@tournois/core";
import { sendPaymentReminders } from "@tournois/supabase";
import { CloseIcon, bigPrimaryButton } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";

/**
 * Panneau « Relancer N équipes » (maquette Relance-Web) : canal, message modifiable (jetons « montant restant » et
 * « nom de l'équipe » remplis pour chacune, surlignés), « Comment payer » ajouté, aperçu pour une équipe, équipes qui
 * ne recevront rien, « Envoyer la relance ». La base applique les garde-fous (24 h, limite par heure, droits).
 */
export function RemindPanel({
  tournamentId,
  tournamentName,
  currency,
  rows,
  reminders,
  onClose,
  onSent,
  onOpenSettings,
}: {
  tournamentId: string;
  tournamentName: string;
  currency: Currency;
  rows: PaymentRow[];
  reminders: PaymentRemindersData;
  onClose: () => void;
  onSent: (summary: string) => Promise<void>;
  onOpenSettings: () => void;
}) {
  const t = useTranslations("payments.remind");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const labels = useMemo(() => reminderTokenLabels(i18n), [i18n]);
  const initialText = useMemo(() => defaultReminderText(i18n, { tournament: tournamentName, deadline: reminders.deadline }), [i18n, tournamentName, reminders.deadline]);
  const [channel, setChannel] = useState<ReminderChannel>("push_email");
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const money = (n: number) => formatMoney(i18n.locale, n, currency);

  useEffect(() => {
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const now = new Date();
  const skipped = rows
    .map((r) => {
      const info = reminders.teams[r.teamId];
      if (!info || info.reach === "none") return { row: r, reason: "phone" as const, next: "" };
      if (info.optedOut) return { row: r, reason: "opted" as const, next: "" };
      if (info.nextAt && new Date(info.nextAt) > now) return { row: r, reason: "soon" as const, next: nextReminderLabel(i18n, info.nextAt, now) };
      if (r.remaining <= 0) return { row: r, reason: "paid" as const, next: "" };
      return null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const sendable = rows.filter((r) => !skipped.some((s) => s.row.teamId === r.teamId));
  const preview = sendable[0] ?? null;
  const stored = toStoredMessage(text, labels);
  const tooLong = stored.length > REMINDER_MESSAGE_MAX;
  const left = Math.max(0, reminders.hourLimit - reminders.hourCount);

  const insert = (token: ReminderToken) => {
    const el = area.current;
    const label = labels[token];
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + label + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + label.length, start + label.length);
    });
  };

  const send = async () => {
    if (!sendable.length || tooLong) return;
    setBusy(true);
    setError(null);
    try {
      // Texte proposé inchangé : chaque équipe le reçoit dans sa langue.
      const message = text.trim() === initialText.trim() ? null : stored || null;
      const result = await sendPaymentReminders(createClient(), tournamentId, rows.map((r) => r.teamId), channel, message);
      await onSent(reminderResultSummary(i18n, result.results));
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : "errors.data.unknown"));
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) =>
    `h-9 rounded-full border px-3 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      on ? "border-accent bg-accent text-on-accent" : "border-field bg-card text-foreground hover:bg-foreground/5"
    }`;
  // Texte surligné derrière la zone de saisie (mêmes polices, marges et retours à la ligne).
  const textLayer = "whitespace-pre-wrap break-words px-3.5 py-3 text-sm leading-relaxed";

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center lg:items-stretch lg:justify-end" role="dialog" aria-modal="true" aria-labelledby="relance-titre">
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-foreground/40" />
      <div className="relative flex max-h-[92dvh] w-full flex-col gap-3.5 overflow-y-auto *:shrink-0 rounded-t-[28px] bg-card px-5 pt-5 pb-[max(env(safe-area-inset-bottom),24px)] shadow-2xl sm:max-w-lg lg:max-h-none lg:w-[500px] lg:max-w-none lg:rounded-none lg:p-7">
        <div className="flex items-start gap-3">
          <h2 id="relance-titre" ref={titleRef} tabIndex={-1} className="grow font-display text-2xl outline-none">
            {t("title", { count: rows.length })}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("close")} className="grid size-10 shrink-0 place-items-center rounded-full border border-field hover:bg-foreground/5">
            <CloseIcon />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">{t("channel")}</span>
          <div role="radiogroup" aria-label={t("channel")} className="flex flex-wrap gap-1.5">
            {(["push_email", "email"] as const).map((c) => (
              <button key={c} type="button" role="radio" aria-checked={channel === c} onClick={() => setChannel(c)} className={chip(channel === c)}>
                {t("channels", { channel: c })}
              </button>
            ))}
          </div>
          <span className="text-xs text-muted">{t("channelHint", { channel })}</span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="relance-message" className="text-[13px] font-semibold">
            {t("message")}
          </label>
          <div className={`relative rounded-[14px] border bg-card ${tooLong ? "border-danger" : "border-field focus-within:border-accent"}`}>
            <div aria-hidden className={`${textLayer} min-h-[132px] text-foreground`}>
              {messageSegments(text, labels).map((s, i) =>
                s.token ? (
                  <mark key={i} className="rounded bg-glow text-foreground">
                    {s.text}
                  </mark>
                ) : (
                  <span key={i}>{s.text}</span>
                ),
              )}
              {"​"}
            </div>
            <textarea
              id="relance-message"
              ref={area}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={tooLong || undefined}
              aria-describedby="relance-message-aide"
              spellCheck
              className={`${textLayer} absolute inset-0 h-full w-full resize-none overflow-hidden rounded-[14px] bg-transparent text-transparent caret-foreground outline-none selection:bg-accent/30 selection:text-transparent`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => insert("amount")} className="h-8 rounded-full bg-glow px-3 text-xs font-semibold hover:brightness-95">
              {t("insertAmount")}
            </button>
            <button type="button" onClick={() => insert("team")} className="h-8 rounded-full bg-glow px-3 text-xs font-semibold hover:brightness-95">
              {t("insertTeam")}
            </button>
            {text !== initialText && (
              <button type="button" onClick={() => setText(initialText)} className="h-8 px-2 text-xs font-semibold text-muted hover:underline">
                {t("resetMessage")}
              </button>
            )}
            <span className={`ml-auto text-xs ${tooLong ? "text-danger" : "text-muted"}`}>
              {stored.length} / {REMINDER_MESSAGE_MAX}
            </span>
          </div>
          <span id="relance-message-aide" className="text-xs text-muted">
            {t("messageHint")}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-[14px] bg-background px-3.5 py-3">
          <span className="text-[13px] font-semibold">{t("howToPay")}</span>
          <span className={`text-sm whitespace-pre-wrap ${reminders.instructions ? "" : "text-muted"}`}>{reminders.instructions || t("howToPayEmpty")}</span>
          <button type="button" onClick={onOpenSettings} className="self-start text-xs font-semibold text-accent hover:underline">
            {t("editSettings")}
          </button>
        </div>

        {preview && (
          <div className="flex flex-col gap-1 rounded-[14px] border border-dashed border-line px-3.5 py-3">
            <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{t("preview", { team: preview.teamName })}</span>
            <p className="text-sm whitespace-pre-wrap">
              {messageSegments(stored, labels).map((s, i) =>
                s.token ? (
                  <strong key={i}>{s.token === "amount" ? money(preview.remaining) : preview.teamName}</strong>
                ) : (
                  <span key={i}>{fillReminderMessage(s.text, { amount: money(preview.remaining), team: preview.teamName })}</span>
                ),
              )}
            </p>
          </div>
        )}

        {skipped.length > 0 && (
          <div className="flex flex-col gap-1 rounded-[14px] border border-warning-line bg-warning-surface px-3.5 py-3 text-[13px]">
            <span className="font-semibold">{t("willSkip", { count: skipped.length })}</span>
            <ul className="flex flex-col gap-0.5">
              {skipped.map((s) => (
                <li key={s.row.teamId}>
                  {s.reason !== "phone"
                    ? t("skipReason", { team: s.row.teamName, reason: s.reason, next: s.next })
                    : reminders.teams[s.row.teamId]?.phone
                      ? t("noContactNote", { team: s.row.teamName, phone: reminders.teams[s.row.teamId]!.phone! })
                      : t("noContactNoPhone", { team: s.row.teamName })}
                </li>
              ))}
            </ul>
          </div>
        )}

        {left < sendable.length && <p className="text-xs text-warning">{t("limitLeft", { count: left })}</p>}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <span className="grow" />
        {sendable.length === 0 && <p className="text-sm text-muted">{t("nothingToSend")}</p>}
        <button type="button" onClick={() => void send()} disabled={busy || !sendable.length || tooLong} aria-busy={busy} className={bigPrimaryButton}>
          {busy ? t("sending") : t("send")}
        </button>
      </div>
    </div>
  );
}
