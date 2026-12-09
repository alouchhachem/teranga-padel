"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import { FEEDBACK_ICONS, FEEDBACK_KINDS, FEEDBACK_REPLY_MAX, FEEDBACK_STATUSES, feedbackContextLine, feedbackTitle, type FeedbackKind, type FeedbackStatus } from "@tournois/core";
import type { AdminFeedbackItem } from "@tournois/supabase";
import { RoundLink, fieldClass } from "@/components/tournament/ui";
import { updateFeedbackAction } from "@/lib/feedback-actions";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { STATUS_CLASS } from "./my-requests";

/**
 * Boîte de réception (maquette Retours-Admin) : filtres par type et par statut, liste, détail avec le
 * contexte technique et la capture, changement de statut et réponse (visible dans « Mes demandes »,
 * envoyée par e-mail si l'auteur l'accepte et si l'envoi est configuré).
 */
export function FeedbackInbox({ initial, screenshots }: { initial: AdminFeedbackItem[]; screenshots: Record<string, string | null> }) {
  const t = useTranslations("feedback");
  const i18n = useCoreI18n();
  const format = useFormatter();
  const [items, setItems] = useState(initial);
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [status, setStatus] = useState<FeedbackStatus | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const list = useMemo(() => items.filter((f) => (!kind || f.kind === kind) && (!status || f.status === status)), [items, kind, status]);
  const current = items.find((f) => f.id === selected) ?? null;
  const when = (iso: string) => format.dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const chip = (on: boolean) => `flex h-10 items-center rounded-full px-4 font-semibold transition ${on ? "bg-accent text-on-accent" : "border border-line bg-card hover:bg-foreground/5"}`;

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-5 py-8 sm:px-8 lg:px-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <RoundLink href="/mon-espace" icon="back" label={t("admin.back")} />
          <div className="flex flex-col">
            <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{t("admin.kicker")}</span>
            <h1 className="font-display text-[28px] leading-tight lg:text-[38px]">{t("admin.title")}</h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("admin.kindsLabel")}>
          <button type="button" aria-pressed={!kind} onClick={() => setKind(null)} className={chip(!kind)}>
            {t("admin.all", { count: items.length })}
          </button>
          {FEEDBACK_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)} className={chip(kind === k)} title={t("kinds.label", { kind: k })}>
              {FEEDBACK_ICONS[k]} {items.filter((f) => f.kind === k).length}
            </button>
          ))}
          <select
            aria-label={t("admin.statusLabel")}
            value={status ?? ""}
            onChange={(e) => setStatus((e.target.value || null) as FeedbackStatus | null)}
            className="h-10 rounded-full border border-line bg-card px-3 text-sm font-semibold"
          >
            <option value="">{t("admin.allStatuses")}</option>
            {FEEDBACK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t("status", { status: s })} · {items.filter((f) => f.status === s).length}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section aria-label={t("admin.list")} className="overflow-hidden rounded-[22px] bg-card">
          {list.length === 0 ? (
            <p className="p-5 text-muted">{t("admin.empty")}</p>
          ) : (
            <ul>
              {list.map((f) => (
                <li key={f.id} className="border-b border-line-subtle last:border-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(f.id);
                      // Téléphone : le détail est sous la liste.
                      if (window.innerWidth < 1024) requestAnimationFrame(() => document.getElementById("detail")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                    }}
                    aria-current={f.id === selected ? "true" : undefined}
                    className={`grid w-full grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition sm:grid-cols-[32px_minmax(0,1.6fr)_minmax(0,1fr)_110px_110px] sm:px-5 ${f.id === selected ? "bg-glow" : "hover:bg-foreground/3"}`}
                  >
                    <span aria-hidden className="text-xl">
                      {FEEDBACK_ICONS[f.kind]}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <strong className="truncate">{feedbackTitle(f.message)}</strong>
                      <span className="truncate text-[13px] text-muted">
                        {t("kinds.label", { kind: f.kind })}
                        <span className="sm:hidden"> · {f.userId ? f.authorName : t("admin.deletedAccount")}</span>
                      </span>
                    </span>
                    <span className="hidden truncate text-[13px] text-muted sm:block">
                      {[f.userId ? f.authorName : t("admin.deletedAccount"), f.context.platform ? t("platform", { platform: f.context.platform }) : null, f.context.route].filter(Boolean).join(" · ")}
                    </span>
                    <span className="hidden text-[13px] text-muted sm:block">{when(f.createdAt)}</span>
                    <span>
                      <span className={`rounded-[10px] px-2.5 py-0.5 text-[13px] font-semibold whitespace-nowrap ${STATUS_CLASS[f.status]}`}>{t("status", { status: f.status })}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section id="detail" className="scroll-mt-4 rounded-[22px] bg-card p-5 lg:sticky lg:top-6" aria-live="polite">
          {current ? (
            <Detail
              key={current.id}
              item={current}
              screenshot={screenshots[current.id] ?? null}
              contextLine={feedbackContextLine(i18n, current.context)}
              when={when(current.createdAt)}
              onSaved={(item) => setItems((all) => all.map((f) => (f.id === item.id ? item : f)))}
              onClose={() => setSelected(null)}
            />
          ) : (
            <p className="text-muted">{t("admin.select")}</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Detail({
  item,
  screenshot,
  contextLine,
  when,
  onSaved,
  onClose,
}: {
  item: AdminFeedbackItem;
  screenshot: string | null;
  contextLine: string;
  when: string;
  onSaved: (item: AdminFeedbackItem) => void;
  onClose: () => void;
}) {
  const t = useTranslations("feedback");
  const errorText = useErrorText();
  const [status, setStatus] = useState(item.status);
  const [reply, setReply] = useState(item.reply ?? "");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const save = (withReply: boolean) => {
    setMessage(null);
    start(async () => {
      const result = await updateFeedbackAction(item.id, { status, reply: withReply ? reply : (item.reply ?? "") }, item.reply).catch(() => null);
      if (!result) return setMessage({ tone: "error", text: errorText("errors.data.network") });
      if (!result.ok) return setMessage({ tone: "error", text: errorText(result.fieldErrors ? Object.values(result.fieldErrors)[0] : result.error) });
      onSaved(result.data.item);
      const email = result.data.email === "sent" ? t("admin.emailSent") : result.data.email === "skipped" ? t("admin.emailSkipped") : "";
      setMessage({ tone: "ok", text: [t("admin.saved"), email].filter(Boolean).join(" ") });
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <span className="flex items-center justify-between gap-3 text-[13px] text-muted">
        <span>
          {FEEDBACK_ICONS[item.kind]} {t("kinds.label", { kind: item.kind })} · {when}
        </span>
        <button type="button" onClick={onClose} className="font-semibold hover:underline lg:hidden">
          {t("admin.close")}
        </button>
      </span>
      <h2 className="font-display text-[22px] leading-tight break-words">{feedbackTitle(item.message)}</h2>
      <p className="text-[15px] leading-normal whitespace-pre-line">{item.message}</p>
      <p className="rounded-[12px] bg-background px-3 py-2.5 text-[13px] text-muted">
        <strong className="text-foreground">{item.userId ? item.authorName : t("admin.deletedAccount")}</strong>
        {item.authorEmail && <> · {item.authorEmail}</>} ({item.replyByEmail ? t("admin.wantsReply") : t("admin.noReply")})
        {contextLine && <> · {contextLine}</>}
      </p>
      {screenshot && (
        <figure className="flex flex-col gap-1">
          <figcaption className="text-sm font-semibold">{t("admin.screenshot")}</figcaption>
          <a href={screenshot} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-[12px] border border-line-subtle">
            {/* eslint-disable-next-line @next/next/no-img-element -- lien signé temporaire du bucket privé */}
            <img src={screenshot} alt={t("admin.screenshot")} className="max-h-72 w-full object-contain" />
          </a>
          <a href={screenshot} target="_blank" rel="noreferrer" className="text-xs font-semibold text-accent hover:underline">
            {t("admin.screenshotOpen")} ↗
          </a>
        </figure>
      )}
      <span className="text-sm font-semibold">{t("admin.status")}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("admin.status")}>
        {FEEDBACK_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={status === s}
            onClick={() => setStatus(s)}
            className={`rounded-[14px] px-3 py-1.5 text-[13px] font-semibold ${status === s ? STATUS_CLASS[s] + " ring-2 ring-current" : "border border-line hover:bg-foreground/5"}`}
          >
            {t("status", { status: s })}
          </button>
        ))}
      </div>
      {status !== item.status && (
        <button type="button" disabled={pending} onClick={() => save(false)} className="self-start text-sm font-semibold text-accent hover:underline disabled:opacity-60">
          {t("admin.saveStatus")}
        </button>
      )}
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {t("admin.replyLabel")}
        <textarea
          rows={4}
          value={reply}
          maxLength={FEEDBACK_REPLY_MAX}
          placeholder={t("admin.replyPlaceholder")}
          onChange={(e) => setReply(e.target.value)}
          className={`${fieldClass} h-auto min-h-[90px] py-2.5 text-sm font-normal`}
        />
      </label>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}
      <button
        type="button"
        disabled={pending || (!reply.trim() && status === item.status)}
        onClick={() => save(true)}
        className="flex h-11 items-center self-start rounded-full bg-accent px-6 font-display text-[13px] tracking-[1px] text-on-accent uppercase transition hover:brightness-110 disabled:opacity-50"
      >
        {t("admin.reply")}
      </button>
    </div>
  );
}
