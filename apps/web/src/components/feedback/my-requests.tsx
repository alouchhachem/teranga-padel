import { useFormatter, useTranslations } from "next-intl";
import { FEEDBACK_ICONS, type FeedbackStatus } from "@tournois/core";
import type { FeedbackItem } from "@tournois/supabase";

/** Couleurs des statuts (maquette Retours-Admin). */
export const STATUS_CLASS: Record<FeedbackStatus, string> = {
  new: "bg-danger/12 text-danger",
  in_progress: "bg-warning-surface text-warning",
  planned: "bg-accent/15 text-accent",
  done: "bg-accent text-on-accent",
  rejected: "bg-foreground/8 text-muted",
};

/** « Mes demandes » : statut et réponse de l'équipe Teranga Padel. */
export function MyRequests({ items }: { items: FeedbackItem[] }) {
  const t = useTranslations("feedback");
  const format = useFormatter();
  if (!items.length) return <p className="rounded-[18px] bg-card p-4 text-sm text-muted">{t("mine.empty")}</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((f) => (
        <li key={f.id} className="flex flex-col gap-2 rounded-[18px] bg-card p-4">
          <span className="flex items-center justify-between gap-3 text-[13px] text-muted">
            <span>
              {FEEDBACK_ICONS[f.kind]} {t("kinds.label", { kind: f.kind })} · {t("mine.sentOn", { date: format.dateTime(new Date(f.createdAt), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })}
            </span>
            <span className={`shrink-0 rounded-[10px] px-2.5 py-0.5 text-[13px] font-semibold ${STATUS_CLASS[f.status]}`}>{t("status", { status: f.status })}</span>
          </span>
          <p className="text-[15px] leading-normal whitespace-pre-line">{f.message}</p>
          {f.screenshotPath && <span className="text-xs text-muted">📎 {t("mine.screenshot")}</span>}
          {f.reply && (
            <div className="rounded-[14px] bg-glow p-3">
              <span className="text-xs font-semibold">{t("mine.reply")}</span>
              <p className="text-sm whitespace-pre-line">{f.reply}</p>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
