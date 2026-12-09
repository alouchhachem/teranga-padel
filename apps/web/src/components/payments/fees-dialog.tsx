"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  CURRENCIES,
  currencyDecimals,
  currencyOptionLabel,
  currencySymbol,
  formatAmountInput,
  parseFeeInput,
  type Currency,
  type EntryFee,
  type FeeUnit,
  DEFAULT_REMINDER_STAGES,
  PAYMENT_INSTRUCTIONS_MAX,
  REMINDER_STAGES,
  type PaymentRemindersData,
  type ReminderStage,
} from "@tournois/core";
import { savePaymentReceiptSettings, savePaymentReminderSettings, savePaymentSettings } from "@tournois/supabase";
import { CloseIcon, FieldError, bigPrimaryButton, selectClass, smallFieldClass } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";

/**
 * « Tarifs et relances » : monnaie du tournoi (figée dès qu'un paiement existe), prix de chaque tableau, et
 * (maquette Relance-Reglages) « Comment payer », date limite de paiement, relances automatiques, et reçus par
 * e-mail cochés par défaut dans Encaisser (maquette Recu-Encaisser).
 */
export function FeesDialog({
  tournamentId,
  currency: initialCurrency,
  currencyLocked,
  draws,
  reminders,
  onClose,
  onSaved,
}: {
  tournamentId: string;
  currency: Currency;
  currencyLocked: boolean;
  draws: { id: string; name: string; fee: EntryFee | null }[];
  reminders: PaymentRemindersData | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("payments.fees");
  const ts = useTranslations("payments.settings");
  const i18n = useCoreI18n();
  const [instructions, setInstructions] = useState(reminders?.instructions ?? "");
  const [deadline, setDeadline] = useState(reminders?.deadline ?? "");
  const [auto, setAuto] = useState<ReminderStage[]>(reminders?.auto ?? []);
  const [receiptsByDefault, setReceiptsByDefault] = useState(reminders?.receipts.default ?? true);
  const errorText = useErrorText();
  const [currency, setCurrency] = useState(initialCurrency);
  const [rows, setRows] = useState(() =>
    draws.map((d) => ({ id: d.id, name: d.name, amount: d.fee ? formatAmountInput(i18n.locale, d.fee.amount, initialCurrency) : "", per: (d.fee?.per ?? "team") as FeeUnit })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async () => {
    const found: Record<string, string> = {};
    const fees = rows.map((r) => {
      const parsed = parseFeeInput(r.amount, currency);
      if (!parsed.ok) found[r.id] = parsed.error;
      return { drawId: r.id, amount: parsed.ok ? parsed.amount : null, per: r.per };
    });
    setErrors(found);
    if (Object.keys(found).length) return;
    if (instructions.trim().length > PAYMENT_INSTRUCTIONS_MAX) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      if (rows.length) await savePaymentSettings(supabase, tournamentId, currency, fees);
      if (reminders) {
        await savePaymentReminderSettings(supabase, tournamentId, { instructions, deadline: deadline || null, auto });
        if (receiptsByDefault !== reminders.receipts.default) await savePaymentReceiptSettings(supabase, tournamentId, receiptsByDefault);
      }
      await onSaved();
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : "errors.data.unknown"));
    } finally {
      setBusy(false);
    }
  };

  const seg = (on: boolean) =>
    `h-10 rounded-full px-3 text-[13px] font-semibold transition ${on ? "bg-accent text-on-accent" : "text-foreground hover:bg-foreground/5"}`;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="tarifs-titre">
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-foreground/40" />
      <div className="relative flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto *:shrink-0 rounded-t-[28px] bg-card p-5 pb-[max(env(safe-area-inset-bottom),24px)] shadow-2xl sm:rounded-[28px] sm:p-7">
        <div className="flex items-start gap-3">
          <h2 id="tarifs-titre" className="grow font-display text-2xl">
            {t("title")}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("close")} className="grid size-10 shrink-0 place-items-center rounded-full border border-field hover:bg-foreground/5">
            <CloseIcon />
          </button>
        </div>
        <p className="text-sm text-muted">{t("intro")}</p>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          {t("currency")}
          <select value={currency} disabled={currencyLocked} onChange={(e) => setCurrency(e.target.value as Currency)} className={selectClass}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {currencyOptionLabel(i18n, c)}
              </option>
            ))}
          </select>
          {currencyLocked && <span className="text-xs font-normal text-muted">{t("currencyLocked")}</span>}
        </label>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">{t("noDraws")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-subtle rounded-[18px] border border-line-subtle">
            {rows.map((r, i) => (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="min-w-0 grow truncate font-semibold">{r.name}</span>
                  <span className="flex items-center gap-1.5">
                    <input
                      inputMode={currencyDecimals(currency) ? "decimal" : "numeric"}
                      value={r.amount}
                      onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                      aria-label={t("price", { draw: r.name })}
                      aria-invalid={!!errors[r.id] || undefined}
                      placeholder={t("free")}
                      className={`${smallFieldClass} h-10 w-28 text-right`}
                    />
                    <span className="text-sm text-muted">{currencySymbol(i18n.locale, currency)}</span>
                  </span>
                  <span role="radiogroup" aria-label={t("perLabel", { draw: r.name })} className="flex rounded-full border border-field p-0.5">
                    {(["team", "player"] as const).map((per) => (
                      <button
                        key={per}
                        type="button"
                        role="radio"
                        aria-checked={r.per === per}
                        onClick={() => setRows((list) => list.map((x, j) => (j === i ? { ...x, per } : x)))}
                        className={seg(r.per === per)}
                      >
                        {t("per", { per })}
                      </button>
                    ))}
                  </span>
                </div>
                <FieldError message={errors[r.id]} />
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">{t("playerHint")}</p>

        {reminders && (
          <>
            <label className="flex flex-col gap-1.5 rounded-[18px] border border-line-subtle p-4">
              <span className="font-semibold">{ts("howToPay")}</span>
              <textarea
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                maxLength={PAYMENT_INSTRUCTIONS_MAX + 50}
                rows={3}
                aria-invalid={instructions.trim().length > PAYMENT_INSTRUCTIONS_MAX || undefined}
                placeholder={ts("howToPayPlaceholder")}
                className={`${smallFieldClass} h-auto min-h-[84px] resize-y py-2.5`}
              />
              <span className="flex justify-between gap-3 text-xs text-muted">
                <span>{ts("howToPayHint")}</span>
                <span className={instructions.trim().length > PAYMENT_INSTRUCTIONS_MAX ? "text-danger" : ""}>
                  {ts("counter", { count: instructions.trim().length, max: PAYMENT_INSTRUCTIONS_MAX })}
                </span>
              </span>
            </label>
            <div className="flex flex-col gap-1.5 rounded-[18px] border border-line-subtle p-4">
              <label htmlFor="date-limite" className="font-semibold">
                {ts("deadline")}
              </label>
              <span className="flex items-center gap-2">
                <input id="date-limite" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={`${smallFieldClass} w-48`} />
                {deadline && (
                  <button type="button" onClick={() => setDeadline("")} className="text-sm font-semibold text-muted hover:underline">
                    {ts("deadlineClear")}
                  </button>
                )}
              </span>
              <span className="text-xs text-muted">{ts("deadlineHint")}</span>
            </div>
            <div className="flex flex-col gap-2.5 rounded-[18px] border border-line-subtle p-4">
              <button
                type="button"
                role="switch"
                aria-checked={auto.length > 0}
                onClick={() => setAuto((a) => (a.length ? [] : [...DEFAULT_REMINDER_STAGES]))}
                className="flex items-center gap-3 text-left"
              >
                <span className="flex grow flex-col">
                  <span className="font-semibold">{ts("auto")}</span>
                  <span className="text-[13px] text-muted">{ts("autoHint")}</span>
                </span>
                <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${auto.length ? "justify-end bg-accent" : "justify-start bg-line"}`}>
                  <span className="size-[22px] rounded-full bg-card" />
                </span>
              </button>
              {auto.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-semibold">{ts("when")}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {REMINDER_STAGES.map((stage) => {
                      const on = auto.includes(stage);
                      return (
                        <button
                          key={stage}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setAuto((a) => (on ? a.filter((x) => x !== stage) : [...a, stage]))}
                          className={`h-9 rounded-full border px-3 text-[13px] font-semibold transition ${on ? "border-accent bg-accent text-on-accent" : "border-field bg-card hover:bg-foreground/5"}`}
                        >
                          {i18n.t("core.reminders.stages", { stage })}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs text-muted">{i18n.t("core.reminders.autoHint", { count: auto.length })}</span>
                </div>
              )}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={receiptsByDefault}
              onClick={() => setReceiptsByDefault((v) => !v)}
              className="flex items-center gap-3 rounded-[18px] border border-line-subtle p-4 text-left"
            >
              <span className="flex grow flex-col">
                <span className="font-semibold">{ts("receipts")}</span>
                <span className="text-[13px] text-muted">{ts("receiptsHint")}</span>
              </span>
              <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${receiptsByDefault ? "justify-end bg-accent" : "justify-start bg-line"}`}>
                <span className="size-[22px] rounded-full bg-card" />
              </span>
            </button>
            <p className="rounded-[14px] bg-glow px-3.5 py-3 text-[13px]">{ts("info")}</p>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button type="button" onClick={() => void save()} disabled={busy || (rows.length === 0 && !reminders)} aria-busy={busy} className={bigPrimaryButton}>
          {t("save")}
        </button>
      </div>
    </div>
  );
}
