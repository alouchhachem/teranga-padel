"use client";

import { useTranslations } from "next-intl";
import { callTime, type PublicAnnouncement } from "@tournois/core";

/** Annonces de l'organisation sur la page publique (les 3 plus récentes des deux derniers jours). */
export function PublicAnnouncements({ items }: { items: PublicAnnouncement[] }) {
  const t = useTranslations("calls.public");
  if (!items.length) return null;
  return (
    <section aria-label={t("title")} className="flex flex-col gap-2 rounded-[18px] border border-warning-line bg-warning-surface p-4" data-testid="public-announcements">
      <h2 className="flex items-center gap-2 text-xs font-semibold tracking-[1px] text-warning uppercase">
        <span aria-hidden>📣</span>
        {t("title")}
      </h2>
      <ul className="flex flex-col gap-2">
        {items.slice(0, 3).map((a) => (
          <li key={a.id} className="flex flex-col gap-0.5">
            <span className="text-[15px] whitespace-pre-wrap">{a.message}</span>
            <span className="text-xs text-muted">
              {a.drawName ? `${a.drawName} · ` : ""}
              {t("at", { time: callTime(a.createdAt) })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
