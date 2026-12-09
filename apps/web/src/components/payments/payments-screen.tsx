"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  canRemindNow,
  filterPaymentRows,
  isRemindable,
  lastReminderLabel,
  reachLabel,
  formatDateShort,
  formatMoney,
  paymentMethodLabel,
  paymentsCsv,
  paymentsCsvFileName,
  paymentStatusLabel,
  PAYMENT_STATUSES,
  type PaymentFilter,
  type PaymentRow,
  type PaymentRemindersData,
  type PaymentStatus,
} from "@tournois/core";
import { cancelPayment, getPaymentReminders, getPaymentsData, watchPayments, type PaymentsData } from "@tournois/supabase";
import { ScreenHeader, card, outlineButton, selectClass, smallFieldClass } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { FeesDialog } from "./fees-dialog";
import { PaymentSheet } from "./payment-sheet";
import { RemindPanel } from "./remind-panel";
import { StatusPill } from "./status-pill";

/**
 * Écran « Paiements » (maquette Paiements-Web) : totaux en continu (encaissé, reste, équipes à jour, par tableau,
 * par moyen), filtres par statut et par tableau, recherche, liste des équipes (« Encaisser » / « Détail »),
 * paiements à rembourser, export CSV, tarifs des tableaux. Mise à jour en temps réel entre co-organisateurs.
 */
export function PaymentsScreen({ tournamentId, tournamentName, initial }: { tournamentId: string; tournamentName: string; initial: PaymentsData }) {
  const t = useTranslations("payments");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<PaymentFilter>({ status: "all", drawId: "all", query: "" });
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [feesOpen, setFeesOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [reminders, setReminders] = useState<PaymentRemindersData | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [remindOpen, setRemindOpen] = useState(false);
  const { board, currency } = data;
  const tr = useTranslations("payments.remind");
  const money = useCallback((n: number) => formatMoney(i18n.locale, n, currency), [i18n.locale, currency]);

  const refresh = useCallback(async () => {
    try {
      const supabase = createClient();
      const [next, remind] = await Promise.all([getPaymentsData(supabase, tournamentId), getPaymentReminders(supabase, tournamentId)]);
      setData(next);
      setReminders(remind);
    } catch {
      // Réseau coupé : on garde l'affichage, la prochaine relecture rattrapera.
    }
  }, [tournamentId]);

  useEffect(() => {
    getPaymentReminders(createClient(), tournamentId)
      .then(setReminders)
      .catch(() => setReminders(null));
  }, [tournamentId]);

  useEffect(() => {
    const stop = watchPayments(createClient(), tournamentId, () => void refresh());
    const visible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", visible);
    };
  }, [tournamentId, refresh]);

  const rows = useMemo(() => filterPaymentRows(board.rows, filter), [board.rows, filter]);
  const open = openTeam ? (board.rows.find((r) => r.teamId === openTeam) ?? null) : null;
  const paidDraws = board.totals.byDraw;

  const exportCsv = () => {
    const file = paymentsCsvFileName(i18n, tournamentName);
    const blob = new Blob(["﻿", paymentsCsv(i18n, board)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage({ tone: "success", text: t("exported", { file }) });
  };

  const markRefunded = async (paymentIds: string[], team: string, amount: number) => {
    if (!window.confirm(t("refunds.refundConfirm", { team, amount: money(amount) }))) return;
    setMessage(null);
    try {
      const supabase = createClient();
      for (const id of paymentIds) await cancelPayment(supabase, id, "refunded");
      setMessage({ tone: "success", text: t("refunds.done") });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e instanceof Error ? e.message : "errors.data.unknown") });
    }
    await refresh();
  };

  const counts: Record<PaymentStatus | "all" | "due", number> = {
    all: board.rows.length,
    due: board.totals.byStatus.unpaid + board.totals.byStatus.partial,
    ...board.totals.byStatus,
  };
  // Équipes cochées (seulement celles qui doivent encore payer) et équipes à relancer par téléphone.
  const chosen = board.rows.filter((r) => selected.has(r.teamId) && isRemindable(r));
  const chosenAmount = chosen.reduce((s, r) => s + r.remaining, 0);
  const toggle = (teamId: string) =>
    setSelected((set) => {
      const next = new Set(set);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  const selectable = rows.filter((r) => canRemindNow(r, reminders?.teams[r.teamId]));
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.teamId));
  const phoneOnly = rows.filter((r) => isRemindable(r) && reminders && reminders.teams[r.teamId]?.reach === "none");
  const statusChip = (on: boolean) =>
    `h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      on ? "border-accent bg-accent text-on-accent" : "border-field bg-card text-foreground hover:bg-foreground/5"
    }`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-5 py-8 sm:px-8">
      <ScreenHeader
        href={`/mon-espace/tournois/${tournamentId}`}
        label={t("back")}
        kicker={t("kicker", { name: tournamentName, count: board.totals.teams })}
        title={t("title")}
        action={
          <div className="hidden shrink-0 gap-2.5 sm:flex">
            <button type="button" onClick={() => setFeesOpen(true)} className={outlineButton}>
              {t("feesButton")}
            </button>
            <button type="button" onClick={exportCsv} disabled={!board.rows.length && !board.refunds.length} className={outlineButton}>
              {t("export")}
            </button>
          </div>
        }
      />
      <div className="flex gap-2 sm:hidden">
        <button type="button" onClick={() => setFeesOpen(true)} className={`${outlineButton} grow`}>
          {t("feesShort")}
        </button>
        <button type="button" onClick={exportCsv} disabled={!board.rows.length && !board.refunds.length} className={`${outlineButton} grow`}>
          {t("export")}
        </button>
      </div>

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}

      {paidDraws.length === 0 ? (
        <div className={`${card} flex flex-col items-start gap-2 p-5`}>
          <h2 className="font-display text-xl">{t("noPaidDraws.title")}</h2>
          <p className="text-sm text-muted">{t("noPaidDraws.text")}</p>
          <button type="button" onClick={() => setFeesOpen(true)} className={`${outlineButton} mt-1`}>
            {t("feesButton")}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr]">
            <div className="col-span-2 flex flex-col gap-2 rounded-[22px] bg-foreground p-5 text-background lg:col-span-1">
              <span className="text-[13px] opacity-75">{t("collected")}</span>
              <span className="font-display text-[34px] leading-none">{money(board.totals.collected)}</span>
              <span
                role="progressbar"
                aria-label={t("percentCollected", { percent: board.totals.percent })}
                aria-valuenow={board.totals.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="flex h-2 overflow-hidden rounded-full bg-background/20"
              >
                {board.totals.percent > 0 && <span className="rounded-full bg-accent" style={{ width: `${board.totals.percent}%` }} />}
              </span>
              <span className="text-[13px] opacity-75">
                {t("percentCollected", { percent: board.totals.percent })}
                {board.totals.toRefund > 0 && ` · ${t("toRefund", { amount: money(board.totals.toRefund) })}`}
              </span>
            </div>
            <div className={`${card} flex flex-col gap-1.5 p-5`}>
              <span className="text-[13px] text-muted">{t("remaining")}</span>
              <span className="font-display text-[22px] leading-none break-words sm:text-[30px]">{money(board.totals.remaining)}</span>
            </div>
            <div className={`${card} flex flex-col gap-1.5 p-5`}>
              <span className="text-[13px] text-muted">{t("upToDate")}</span>
              <span className="font-display text-[22px] leading-none break-words sm:text-[30px]">{t("upToDateValue", { done: board.totals.upToDate, total: board.totals.teams })}</span>
            </div>
            <div className={`${card} col-span-2 flex flex-col gap-1 p-5 lg:col-span-1`}>
              <span className="text-[13px] text-muted">{t("byDraw")}</span>
              {paidDraws.map((d) => (
                <span key={d.drawId} className="flex flex-wrap justify-between gap-x-3 text-sm">
                  <span className="min-w-0">
                    {d.name} · {i18n.t("core.payments.feeShort", { amount: money(d.fee.amount), per: d.fee.per })}
                  </span>
                  <strong className="shrink-0">{t("drawAmounts", { collected: money(d.collected), expected: money(d.expected) })}</strong>
                </span>
              ))}
            </div>
          </div>

          <div className={`${card} flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3 text-sm`}>
            <span className="font-semibold">{t("byMethod")}</span>
            {board.totals.byMethod.length === 0 ? (
              <span className="text-muted">{t("byMethodEmpty")}</span>
            ) : (
              board.totals.byMethod.map((m) => (
                <span key={m.method}>
                  {paymentMethodLabel(i18n, m.method)} <strong>{money(m.amount)}</strong>
                </span>
              ))
            )}
            <span className="ml-auto flex items-center gap-1.5 text-xs text-muted">
              <span aria-hidden className="size-2 rounded-full bg-accent" />
              {t("live")}
            </span>
          </div>

          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div role="group" aria-label={t("filtersLabel")} className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
              {(["all", "due", ...PAYMENT_STATUSES] as const).map((s) =>
                (s === "waived" && counts.waived === 0) || (s === "due" && counts.due === 0) ? null : (
                  <button key={s} type="button" aria-pressed={filter.status === s} onClick={() => setFilter((f) => ({ ...f, status: s }))} className={statusChip(filter.status === s)}>
                    {t("filterCount", { label: s === "all" ? t("all") : s === "due" ? tr("filterDue") : paymentStatusLabel(i18n, s), count: counts[s] })}
                  </button>
                ),
              )}
            </div>
            <span className="grow" />
            {paidDraws.length > 1 && (
              <select
                aria-label={t("drawFilter")}
                value={filter.drawId}
                onChange={(e) => setFilter((f) => ({ ...f, drawId: e.target.value }))}
                className={`${selectClass} h-10 lg:w-52`}
              >
                <option value="all">{t("allDraws")}</option>
                {paidDraws.map((d) => (
                  <option key={d.drawId} value={d.drawId}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="search"
              value={filter.query}
              onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
              aria-label={t("searchLabel")}
              placeholder={t("search")}
              className={`${smallFieldClass} h-10 rounded-full bg-card lg:w-64`}
            />
          </div>

          {board.rows.length === 0 ? (
            <p className={`${card} p-4 text-sm text-muted`}>{t("noTeams")}</p>
          ) : rows.length === 0 ? (
            <p className={`${card} p-4 text-sm text-muted`}>{t("empty")}</p>
          ) : (
            <>
              {reminders && selectable.length > 0 && (
                <div className="-mb-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setSelected((set) => {
                        const next = new Set(set);
                        for (const r of selectable) {
                          if (allSelected) next.delete(r.teamId);
                          else next.add(r.teamId);
                        }
                        return next;
                      })
                    }
                    className="text-sm font-semibold text-accent hover:underline"
                  >
                    {allSelected ? tr("clearSelection") : tr("selectAll")}
                  </button>
                </div>
              )}
              <TeamsTable rows={rows} money={money} onOpen={setOpenTeam} reminders={reminders} selected={selected} onToggle={toggle} />
            </>
          )}

          {chosen.length > 0 && (
            <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+84px)] z-10 flex flex-wrap lg:bottom-3 items-center gap-3 rounded-[18px] bg-foreground px-4 py-3.5 text-background shadow-xl sm:px-5">
              <span className="min-w-0 grow text-[15px]">
                <strong>{tr("selected", { count: chosen.length })}</strong> · {tr("toCollect", { amount: money(chosenAmount) })}
              </span>
              <button
                type="button"
                onClick={() => setRemindOpen(true)}
                className="h-11 rounded-full bg-[#AEF006] px-5 font-display text-sm tracking-[1px] text-[#0B2524] uppercase transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {tr("button", { count: chosen.length })}
              </button>
            </div>
          )}
          {reminders && (phoneOnly.length > 0 || chosen.length > 0) && (
            <p className="-mt-2 text-[13px] text-muted">
              {phoneOnly
                .map((r) =>
                  reminders.teams[r.teamId]?.phone
                    ? tr("noContactNote", { team: r.teamName, phone: reminders.teams[r.teamId]!.phone! })
                    : tr("noContactNoPhone", { team: r.teamName }),
                )
                .concat(tr("rule"))
                .join(" ")}
            </p>
          )}

          {board.refunds.length > 0 && (
            <section className="flex flex-col gap-2.5" aria-labelledby="a-rembourser">
              <h2 id="a-rembourser" className="font-display text-xl">
                {t("refunds.title")} <span className="text-warning">· {money(board.totals.toRefund)}</span>
              </h2>
              <p className="text-[13px] text-muted">{t("refunds.hint")}</p>
              <ul className={card}>
                {board.refunds.map((r, i) => (
                  <li key={r.key} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 ${i < board.refunds.length - 1 ? "border-b border-line-subtle" : ""}`}>
                    <span className="flex min-w-0 grow flex-col">
                      <strong className="truncate">{r.teamName}</strong>
                      <span className="text-[13px] text-muted">
                        {r.drawName} · {t("refunds.reason", { reason: r.reason })} ·{" "}
                        {r.payments.map((p) => t("methodDate", { method: paymentMethodLabel(i18n, p.method), date: formatDateShort(i18n.locale, p.paidOn, false) })).join(", ")}
                      </span>
                    </span>
                    <StatusPill status="refund" />
                    <strong>{money(r.paid)}</strong>
                    <button type="button" onClick={() => void markRefunded(r.payments.map((p) => p.id), r.teamName, r.paid)} className={`${outlineButton} min-h-9 px-4 text-sm`}>
                      {t("refunds.refunded")}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-xs text-muted">
            {t("waitlistHint")}
            {board.freeDraws.length > 0 && ` ${t("freeDraws", { names: board.freeDraws.map((d) => d.name).join(", ") })}`}
          </p>
        </>
      )}

      {open && (
        <PaymentSheet
          row={open}
          currency={currency}
          tournamentId={tournamentId}
          reminder={reminders?.teams[open.teamId]}
          receipts={reminders?.receipts ?? null}
          onClose={() => setOpenTeam(null)}
          onChanged={refresh}
        />
      )}
      {remindOpen && reminders && chosen.length > 0 && (
        <RemindPanel
          tournamentId={tournamentId}
          tournamentName={tournamentName}
          currency={currency}
          rows={chosen}
          reminders={reminders}
          onClose={() => setRemindOpen(false)}
          onOpenSettings={() => {
            setRemindOpen(false);
            setFeesOpen(true);
          }}
          onSent={async (summary) => {
            setRemindOpen(false);
            setSelected(new Set());
            setMessage({ tone: "success", text: summary });
            await refresh();
          }}
        />
      )}
      {feesOpen && (
        <FeesDialog
          tournamentId={tournamentId}
          currency={currency}
          currencyLocked={data.currencyLocked}
          draws={data.draws}
          reminders={reminders}
          onClose={() => setFeesOpen(false)}
          onSaved={async () => {
            setFeesOpen(false);
            await refresh();
            setMessage({ tone: "success", text: t("fees.saved") });
          }}
        />
      )}
    </div>
  );
}

/**
 * Liste des équipes : tableau sur grand écran (maquettes Paiements-Web et Relance-Web), lignes à toucher sur
 * téléphone. Case à cocher sur les équipes qui doivent encore payer (relance), contact et dernière relance.
 */
function TeamsTable({
  rows,
  money,
  onOpen,
  reminders,
  selected,
  onToggle,
}: {
  rows: PaymentRow[];
  money: (n: number) => string;
  onOpen: (teamId: string) => void;
  reminders: PaymentRemindersData | null;
  selected: Set<string>;
  onToggle: (teamId: string) => void;
}) {
  const t = useTranslations("payments");
  const tr = useTranslations("payments.remind");
  const i18n = useCoreI18n();
  const amount = (r: PaymentRow) =>
    r.due === null ? t("amountUnknownDue", { paid: money(r.paid) }) : t("amountOfDue", { paid: money(r.paid), due: money(r.waived ? 0 : r.due) });
  const last = (r: PaymentRow) =>
    r.payments[0] ? t("methodDate", { method: paymentMethodLabel(i18n, r.payments[0].method), date: formatDateShort(i18n.locale, r.payments[0].paidOn, false) }) : "—";
  const grid = "grid grid-cols-[28px_1.8fr_1fr_1.25fr_0.9fr_1.3fr_1.2fr_112px] items-center gap-3";
  const check = (r: PaymentRow) => {
    if (!reminders || !isRemindable(r)) return <span aria-hidden className="size-[22px]" />;
    return (
      <input
        type="checkbox"
        checked={selected.has(r.teamId)}
        onChange={() => onToggle(r.teamId)}
        aria-label={tr("select", { team: r.teamName })}
        className="size-[22px] shrink-0 cursor-pointer rounded-md accent-[var(--color-accent)]"
      />
    );
  };
  const reminder = (r: PaymentRow) => {
    if (!reminders || !isRemindable(r)) return null;
    const label = lastReminderLabel(i18n, reminders.teams[r.teamId]);
    return <span className={`text-[13px] ${label.tone === "danger" ? "text-danger" : "text-muted"}`}>{label.text}</span>;
  };
  return (
    <div className={`${card} overflow-hidden`}>
      <div className={`${grid} hidden border-b border-line-subtle px-5 py-3 text-[13px] font-semibold text-muted lg:grid`}>
        <span />
        <span>{t("columns.team")}</span>
        <span>{t("columns.draw")}</span>
        <span>{t("columns.amount")}</span>
        <span>{t("columns.status")}</span>
        <span>{tr("contact")}</span>
        <span>{tr("reminder")}</span>
        <span />
      </div>
      <ul>
        {rows.map((r, i) => {
          const done = r.status === "paid" || r.status === "waived";
          const divider = i < rows.length - 1 ? "border-b border-line-subtle" : "";
          const info = reminders?.teams[r.teamId];
          const remindable = !!reminders && isRemindable(r);
          return (
            <li key={r.teamId} className={`${divider} ${selected.has(r.teamId) && remindable ? "bg-glow/40" : ""}`}>
              <div className={`${grid} hidden px-5 py-2.5 text-[15px] lg:grid`}>
                {check(r)}
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">{r.teamName}</span>
                  {r.payments[0] && <span className="truncate text-xs text-muted">{last(r)}</span>}
                </span>
                <span className="min-w-0 truncate">{r.drawName}</span>
                <span title={r.due === null ? t("noPlayers") : undefined}>{amount(r)}</span>
                <span>
                  <StatusPill status={r.status} />
                </span>
                <span className="min-w-0 truncate text-sm text-muted">{remindable ? reachLabel(i18n, info) : "—"}</span>
                <span className="min-w-0 truncate">{reminder(r)}</span>
                <button
                  type="button"
                  onClick={() => onOpen(r.teamId)}
                  aria-label={t("openTeam", { team: r.teamName })}
                  className={`h-9 rounded-full border text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    done ? "border-field bg-card hover:bg-foreground/5" : "border-accent bg-accent text-on-accent hover:brightness-110"
                  }`}
                >
                  {done ? t("detail") : t("collect")}
                </button>
              </div>
              <div className="flex items-center gap-3 px-4 py-3 lg:hidden">
                {remindable && check(r)}
                <button type="button" onClick={() => onOpen(r.teamId)} aria-label={t("openTeam", { team: r.teamName })} className="flex min-w-0 grow items-center gap-3 text-left">
                  <span className="flex min-w-0 grow flex-col">
                    <span className="truncate font-semibold">{r.teamName}</span>
                    <span className="truncate text-xs text-muted">
                      {r.drawName} · {remindable ? reachLabel(i18n, info) : last(r)}
                    </span>
                    {remindable && <span className="truncate text-xs">{reminder(r)}</span>}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <StatusPill status={r.status} small />
                    <span className="text-xs text-muted">{amount(r)}</span>
                  </span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
