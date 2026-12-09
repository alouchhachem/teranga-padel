"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import {
  currencyDecimals,
  currencySymbol,
  entryFeeLabel,
  formatAmountInput,
  formatDateShort,
  formatMoney,
  parseAmount,
  paymentFormSchema,
  paymentMethodLabel,
  perPlayerDueLabel,
  PAYMENT_METHODS,
  suggestedAmounts,
  todayIso,
  validateFields,
  historyDate,
  isRemindable,
  nextReminderLabel,
  reachLabel,
  reminderResultSummary,
  teamPaymentHistory,
  receiptRecipientLabel,
  receiptResendState,
  receiptResultMessage,
  type PaymentReceiptsData,
  type TeamReminderInfo,
  type Currency,
  type PaymentRecord,
  type PaymentRow,
} from "@tournois/core";
import { cancelPayment, recordPayment, resendPaymentReceipt, resetTeamPayments, sendPaymentReminders, setTeamPaymentWaived, updatePayment } from "@tournois/supabase";
import { CloseIcon, FieldError, bigPrimaryButton, smallFieldClass } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { StatusPill } from "./status-pill";

type Method = (typeof PAYMENT_METHODS)[number];

/**
 * Volet « Enregistrer un paiement » (maquette : à droite sur grand écran, en bas sur téléphone) : état de l'équipe,
 * montant proposé (le reste, la moitié, autre montant), moyen, date, note, « Envoyer un reçu par e-mail » (maquette
 * Recu-Encaisser), historique (modifier, annuler, renvoyer le reçu), « Offert / exonéré » et « Remettre à pas payé ».
 */
export function PaymentSheet({
  row,
  currency,
  tournamentId,
  reminder,
  receipts,
  onClose,
  onChanged,
}: {
  row: PaymentRow;
  currency: Currency;
  tournamentId: string;
  /** Contact, historique des relances (undefined : pas encore chargé ou équipe non concernée) */
  reminder: TeamReminderInfo | undefined;
  /** Reçus : réglage, destinataires, reçus envoyés (null : pas encore chargés) */
  receipts: PaymentReceiptsData | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("payments.sheet");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const money = (n: number) => formatMoney(i18n.locale, n, currency);
  const [choice, setChoice] = useState<"rest" | "half" | "other">(row.remaining > 0 ? "rest" : "other");
  const [other, setOther] = useState("");
  const [method, setMethod] = useState<Method>(() => {
    const last = row.payments[0]?.method;
    return last && last !== "online" ? last : "cash";
  });
  const [paidOn, setPaidOn] = useState(todayIso());
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<PaymentRecord | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  // « Offert » : affiché aussitôt, le temps que la base réponde.
  const [waivedLocal, setWaivedLocal] = useState<boolean | null>(null);
  // Reçu : case cochée selon le réglage du tournoi tant que l'organisateur n'y a pas touché.
  const [receiptChoice, setReceiptChoice] = useState<boolean | null>(null);
  const recipient = receipts?.recipients[row.teamId];
  const sendReceipt = !!recipient && (receiptChoice ?? receipts?.default ?? false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const suggestions = suggestedAmounts(row.remaining, currency);
  const canPay = editing !== null || (!row.waived && (row.remaining > 0 || row.due === null));
  const amountText = choice === "other" ? other : formatAmountInput(i18n.locale, suggestions.find((s) => s.kind === choice)?.amount ?? 0, currency);
  const parsed = parseAmount(amountText, currency);

  const state = row.waived
    ? t("waivedState")
    : row.due === null
      ? t("unknownDue")
      : row.paid <= 0
        ? t("nothingYet", { due: money(row.due) })
        : row.remaining > 0
          ? t("paidSoFar", { paid: money(row.paid), remaining: money(row.remaining) })
          : row.due < row.paid
            ? t("overpaid", { amount: money(row.paid - row.due) })
            : t("fullyPaid");

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      await onChanged();
      if (text) setMessage({ tone: "success", text });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e instanceof Error ? e.message : "errors.data.unknown") });
    } finally {
      setBusy(false);
    }
  };

  const resetForm = () => {
    setEditing(null);
    setChoice("rest");
    setOther("");
    setNote("");
    setPaidOn(todayIso());
    setErrors({});
  };

  const save = () => {
    const values = { amount: amountText, method, paidOn, note };
    const check = validateFields(paymentFormSchema(currency), values);
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    const input = { amount: parsed as number, method, paidOn, note: note.trim() || null };
    void run(async () => {
      if (editing) {
        await updatePayment(createClient(), editing.id, input);
        resetForm();
        return t("updated");
      }
      await recordPayment(createClient(), row.teamId, { ...input, sendReceipt });
      resetForm();
      return sendReceipt && recipient ? t("savedReceipt", { amount: money(input.amount), email: recipient.email }) : t("saved", { amount: money(input.amount) });
    });
  };

  const edit = (p: PaymentRecord) => {
    setEditing(p);
    setChoice("other");
    setOther(formatAmountInput(i18n.locale, p.amount, currency));
    if (p.method !== "online") setMethod(p.method);
    setPaidOn(p.paidOn);
    setNote(p.note ?? "");
    setErrors({});
    setMessage(null);
  };

  const chip = (on: boolean, dark = false) =>
    `min-h-[42px] rounded-full border px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      on ? (dark ? "border-foreground bg-foreground text-background" : "border-accent bg-accent text-on-accent") : "border-field bg-card text-foreground hover:bg-foreground/5"
    }`;

  const timeline = teamPaymentHistory(i18n, row, reminder, currency, receipts);

  const feeText =
    row.fee.per === "player" && row.playerCount > 0
      ? perPlayerDueLabel(i18n, row.fee, row.playerCount, currency)
      : entryFeeLabel(i18n, row.fee, currency);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center lg:items-stretch lg:justify-end" role="dialog" aria-modal="true" aria-labelledby="volet-paiement">
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-foreground/40" />
      <div className="relative flex max-h-[92dvh] w-full flex-col gap-3.5 overflow-y-auto *:shrink-0 rounded-t-[28px] bg-card px-5 pt-5 pb-[max(env(safe-area-inset-bottom),24px)] shadow-2xl sm:max-w-lg lg:max-h-none lg:w-[440px] lg:max-w-none lg:rounded-none lg:p-8">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 grow flex-col gap-1">
            <span className="text-[13px] font-semibold tracking-[1px] text-muted uppercase">{t("kicker")}</span>
            <h2 id="volet-paiement" ref={titleRef} tabIndex={-1} className="font-display text-[22px] leading-tight break-words outline-none">
              {row.teamName}
            </h2>
            <span className="text-sm text-muted">{t("drawFee", { draw: row.drawName, fee: feeText })}</span>
          </div>
          <button type="button" onClick={onClose} aria-label={t("close")} className="grid size-10 shrink-0 place-items-center rounded-full border border-field hover:bg-foreground/5">
            <CloseIcon />
          </button>
        </div>
        <span className="flex items-center justify-between gap-2 rounded-[14px] bg-background px-3.5 py-2.5 text-sm font-semibold">
          <span>{state}</span>
          <StatusPill status={row.status} small />
        </span>
        {reminder && <span className="-mt-2 text-xs text-muted">{reachLabel(i18n, reminder)}</span>}
        {reminder && isRemindable(row) && (
          <div className="flex flex-col gap-1.5">
            {reminder.optedOut ? (
              <p className="text-[13px] text-warning">{t("optedOut")}</p>
            ) : reminder.reach === "none" ? (
              <p className="text-[13px] text-danger">{reminder.phone ? t("noContact", { phone: reminder.phone }) : t("noContactNoPhone")}</p>
            ) : reminder.nextAt && new Date(reminder.nextAt) > new Date() ? (
              <p className="text-[13px] text-muted">{nextReminderLabel(i18n, reminder.nextAt)}</p>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(t("remindTitle", { team: row.teamName }))) return;
                  void run(async () => {
                    const result = await sendPaymentReminders(createClient(), tournamentId, [row.teamId]);
                    return reminderResultSummary(i18n, result.results);
                  });
                }}
                className="h-11 rounded-full border-[1.5px] border-accent px-5 text-sm font-semibold text-accent transition hover:bg-accent/10 disabled:opacity-50"
              >
                {t("remind")}
              </button>
            )}
          </div>
        )}

        {canPay && (
          <>
            {editing && (
              <span className="flex items-center justify-between gap-2 text-sm font-semibold text-accent">
                {t("editing", { date: formatDateShort(i18n.locale, editing.paidOn, false) })}
                <button type="button" onClick={resetForm} className="text-muted hover:underline">
                  {t("stopEditing")}
                </button>
              </span>
            )}
            <span className="text-sm font-semibold">{t("amount")}</span>
            <div className="flex flex-wrap gap-2">
              {!editing &&
                suggestions.map((s) => (
                  <button key={s.kind} type="button" aria-pressed={choice === s.kind} onClick={() => setChoice(s.kind)} className={chip(choice === s.kind)}>
                    {t(s.kind, { amount: money(s.amount) })}
                  </button>
                ))}
              {choice === "other" ? (
                <input
                  inputMode={currencyDecimals(currency) ? "decimal" : "numeric"}
                  value={other}
                  autoFocus={!editing && suggestions.length > 0}
                  onChange={(e) => setOther(e.target.value)}
                  aria-label={t("amountLabel", { symbol: currencySymbol(i18n.locale, currency) })}
                  aria-invalid={!!errors.amount || undefined}
                  placeholder={t("amountLabel", { symbol: currencySymbol(i18n.locale, currency) })}
                  className={`${smallFieldClass} h-[42px] w-44 rounded-full`}
                />
              ) : (
                <button type="button" onClick={() => setChoice("other")} className="min-h-[42px] rounded-full border border-dashed border-field px-3.5 text-sm text-muted hover:bg-foreground/5">
                  {t("other")}
                </button>
              )}
            </div>
            <FieldError message={errors.amount} />
            <span className="text-sm font-semibold">{t("method")}</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("method")}>
              {PAYMENT_METHODS.map((m) => (
                <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={chip(method === m, true)}>
                  {paymentMethodLabel(i18n, m)}
                </button>
              ))}
            </div>
            {method === "mobile_money" && <span className="text-xs text-muted">{t("mobileMoneyHint")}</span>}
            <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-2">
              <label className="flex flex-col gap-1 text-[13px] font-semibold text-muted">
                {t("date")}
                <input type="date" value={paidOn} max={todayIso()} onChange={(e) => setPaidOn(e.target.value)} aria-invalid={!!errors.paidOn || undefined} className={smallFieldClass} />
              </label>
              <label className="flex flex-col gap-1 text-[13px] font-semibold text-muted">
                {t("note")}
                <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} className={smallFieldClass} />
              </label>
            </div>
            <FieldError message={errors.paidOn ?? errors.note ?? errors.method} />
            {!editing && receipts && (
              <label
                className={`flex items-start gap-3 rounded-[16px] border-2 px-3.5 py-3 ${sendReceipt ? "border-accent" : "border-line-subtle"} ${recipient ? "cursor-pointer" : "opacity-70"}`}
              >
                <input
                  type="checkbox"
                  checked={sendReceipt}
                  disabled={!recipient || busy}
                  onChange={(e) => setReceiptChoice(e.target.checked)}
                  className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-semibold">{t("receipt")}</span>
                  <span className="text-xs break-words text-muted">{receiptRecipientLabel(i18n, recipient)}</span>
                </span>
              </label>
            )}
            <button type="button" onClick={save} disabled={busy} aria-busy={busy} className={bigPrimaryButton}>
              {editing ? t("saveEdit") : parsed && !Number.isNaN(parsed) ? t("save", { amount: money(parsed) }) : t("saveEmpty")}
            </button>
          </>
        )}

        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
            {message.text}
          </p>
        )}

        <label className="flex items-start gap-3 rounded-[14px] border border-line-subtle px-3.5 py-3">
          <input
            type="checkbox"
            checked={waivedLocal ?? row.waived}
            disabled={busy}
            onChange={(e) => {
              const waived = e.target.checked;
              setWaivedLocal(waived);
              void run(async () => {
                await setTeamPaymentWaived(createClient(), row.teamId, waived);
                return waived ? t("waivedDone") : t("unwaivedDone");
              }).then(() => setWaivedLocal(null));
            }}
            className="mt-0.5 size-5 accent-[var(--color-accent)]"
          />
          <span className="flex flex-col">
            <span className="text-sm font-semibold">{t("waive")}</span>
            <span className="text-xs text-muted">{t("waiveHint")}</span>
          </span>
        </label>

        {(reminder || timeline.some((h) => h.key.startsWith("q-"))) && (
          <section className="flex flex-col gap-1.5" aria-labelledby="historique-equipe">
            <h3 id="historique-equipe" className="text-xs font-semibold tracking-[1px] text-muted uppercase">
              {t("timeline")}
            </h3>
            <ul className="flex flex-col gap-1.5">
              {timeline.map((h) => (
                <li key={h.key} className="flex gap-2.5 text-sm">
                  <span className="w-16 shrink-0 text-muted">{historyDate(i18n, h.at)}</span>
                  <span className={h.tone === "ok" ? "text-accent" : h.tone === "warning" ? "text-warning" : ""}>{h.text}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(row.payments.length > 0 || row.cancelled.length > 0) && (
          <section className="flex flex-col gap-1.5" aria-labelledby="historique-paiements">
            <h3 id="historique-paiements" className="text-sm font-semibold">
              {t("history")}
            </h3>
            <ul className="flex flex-col divide-y divide-line-subtle rounded-[14px] border border-line-subtle">
              {[...row.payments, ...row.cancelled].map((p) => {
                const date = formatDateShort(i18n.locale, p.paidOn, false);
                const resend = receipts && !p.cancelledAt ? receiptResendState(p, recipient, receipts.payments[p.id], receipts.dayLimit) : null;
                return (
                  <li key={p.id} className={`flex flex-col gap-0.5 px-3.5 py-2.5 text-sm ${p.cancelledAt ? "opacity-60" : ""}`}>
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={p.cancelledAt ? "line-through" : ""}>
                        <strong>{money(p.amount)}</strong> · {paymentMethodLabel(i18n, p.method)} · {date}
                      </span>
                      {p.cancelledAt ? (
                        <span className="text-xs font-semibold text-muted">{t("cancelledTag", { reason: p.cancelReason ?? "cancelled" })}</span>
                      ) : (
                        <span className="flex shrink-0 gap-3 text-xs font-semibold">
                          <button type="button" onClick={() => edit(p)} aria-label={t("editPaymentLabel", { amount: money(p.amount), date })} className="text-accent hover:underline">
                            {t("editPayment")}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={t("cancelPaymentLabel", { amount: money(p.amount), date })}
                            onClick={() => {
                              if (!window.confirm(t("cancelConfirm", { amount: money(p.amount) }))) return;
                              void run(async () => {
                                await cancelPayment(createClient(), p.id);
                                if (editing?.id === p.id) resetForm();
                                return t("cancelDone");
                              });
                            }}
                            className="text-danger hover:underline"
                          >
                            {t("cancelPayment")}
                          </button>
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-muted">
                      {[
                        p.receiptNumber && t("receiptNumber", { number: p.receiptNumber }),
                        p.note,
                        p.createdByName && t("by", { name: p.createdByName }),
                        p.updatedByName && t("editedBy", { name: p.updatedByName }),
                        p.cancelledAt && p.cancelledByName && t("cancelledBy", { reason: p.cancelReason ?? "cancelled", name: p.cancelledByName }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {resend === "ok" && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={t("resendReceiptLabel", { number: p.receiptNumber ?? "", amount: money(p.amount) })}
                        onClick={() =>
                          void run(async () => receiptResultMessage(i18n, await resendPaymentReceipt(createClient(), p.id)))
                        }
                        className="self-start text-xs font-semibold text-accent hover:underline disabled:opacity-50"
                      >
                        {t("resendReceipt")}
                      </button>
                    )}
                    {resend === "limit" && <span className="text-xs text-muted">{t("resendReceiptLimit", { number: p.receiptNumber ?? "" })}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <span className="flex items-center justify-between gap-3 pt-1 text-sm">
          <button type="button" onClick={onClose} className="font-semibold text-muted hover:underline">
            {t("cancel")}
          </button>
          {(row.waived || row.payments.length !== 0) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t("resetConfirm", { team: row.teamName }))) return;
                void run(async () => {
                  const count = await resetTeamPayments(createClient(), row.teamId);
                  resetForm();
                  return t("resetDone", { count });
                });
              }}
              className="font-semibold text-danger hover:underline"
            >
              {t("reset")}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
