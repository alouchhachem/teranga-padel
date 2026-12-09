"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { GALLERY_CONTRIBUTORS, GALLERY_RETENTION_DAYS, formatDateLong, galleryUntil, type GallerySettings } from "@tournois/core";
import { saveGallerySettings } from "@tournois/supabase";
import { bigPrimaryButton } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";

/**
 * Réglages « Galerie photos » (maquette Galerie-Reglages) : activer, qui peut ajouter (équipe d'organisation ou
 * tous les comptes), validation avant publication, conservation après la fin du tournoi (3, 7 ou 14 jours) avec
 * la date de suppression. Désactiver une galerie qui a des photos demande confirmation (« Supprimer les N
 * photos ») : les photos et leurs fichiers sont supprimés.
 */
export function GallerySettingsForm({
  tournamentId,
  endsOn,
  initial,
  stats,
  published,
  publicPath,
  canEdit,
}: {
  tournamentId: string;
  endsOn: string;
  initial: GallerySettings;
  stats: { count: number; pending: number; reported: number };
  published: boolean;
  publicPath: string;
  canEdit: boolean;
}) {
  const t = useTranslations("gallerySettings");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [saved, setSaved] = useState(initial);
  const [settings, setSettings] = useState(initial);
  const [count, setCount] = useState(stats.count);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const section = "flex flex-col gap-2.5 rounded-[18px] bg-card p-4";
  const until = galleryUntil(endsOn, settings.retentionDays);
  const disabling = saved.enabled && !settings.enabled && count > 0;

  const set = (patch: Partial<GallerySettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };

  const save = async () => {
    if (disabling && !window.confirm(t("disableConfirm", { count }))) return;
    setPending(true);
    setMessage(null);
    try {
      const result = await saveGallerySettings(createClient(), tournamentId, settings);
      setSaved(result.settings);
      setSettings(result.settings);
      if (!result.settings.enabled && saved.enabled) {
        setCount(0);
        setMessage({ tone: "success", text: t("disabled", { count: result.removed }) });
      } else {
        setMessage({ tone: "success", text: t("saved") });
      }
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e instanceof Error ? e.message : "errors.data.unknown") });
    } finally {
      setPending(false);
    }
  };

  const chip = (on: boolean) =>
    `h-9 rounded-full border px-3 text-[13px] font-semibold transition ${on ? "border-accent bg-accent text-on-accent" : "border-field bg-card hover:bg-foreground/5"}`;
  const toggle = (on: boolean) => (
    <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${on ? "justify-end bg-accent" : "justify-start bg-line"}`}>
      <span className="size-[22px] rounded-full bg-card" />
    </span>
  );

  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <fieldset disabled={!canEdit || pending} className="flex min-w-0 flex-col gap-3">
        <section className={section}>
          <button type="button" role="switch" aria-checked={settings.enabled} onClick={() => set({ enabled: !settings.enabled })} className="flex items-center gap-3 text-left">
            <span className="flex grow flex-col">
              <span className="font-semibold">{t("enable")}</span>
              <span className="text-[13px] text-muted">{t("enableHint")}</span>
            </span>
            {toggle(settings.enabled)}
          </button>
          {saved.enabled && <span className="text-[13px]">{t("stats", stats.count === count ? stats : { count, pending: 0, reported: 0 })}</span>}
        </section>

        {settings.enabled && (
          <>
            <section className={section}>
              <h2 className="font-semibold">{t("who")}</h2>
              <div className="flex flex-wrap gap-1.5">
                {GALLERY_CONTRIBUTORS.map((who) => (
                  <button key={who} type="button" aria-pressed={settings.contributors === who} onClick={() => set({ contributors: who })} className={chip(settings.contributors === who)}>
                    {t(who === "team" ? "whoTeam" : "whoAccounts")}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted">{t("whoHint")}</p>
            </section>

            <section className={section}>
              <button type="button" role="switch" aria-checked={settings.moderation} onClick={() => set({ moderation: !settings.moderation })} className="flex items-center gap-3 text-left">
                <span className="flex grow flex-col">
                  <span className="font-semibold">{t("moderation")}</span>
                  <span className="text-[13px] text-muted">{t("moderationHint")}</span>
                </span>
                {toggle(settings.moderation)}
              </button>
            </section>

            <section className={section}>
              <h2 className="font-semibold">{t("retention")}</h2>
              <div className="flex flex-wrap gap-1.5">
                {GALLERY_RETENTION_DAYS.map((days) => (
                  <button key={days} type="button" aria-pressed={settings.retentionDays === days} onClick={() => set({ retentionDays: days })} className={chip(settings.retentionDays === days)}>
                    {t("days", { count: days })}
                  </button>
                ))}
              </div>
              <span className="text-[13px] text-muted" data-testid="gallery-until">
                {t.rich("until", { date: formatDateLong(i18n.locale, until), strong: (chunks) => <strong className="text-foreground">{chunks}</strong> })}
              </span>
            </section>

            <p className="rounded-[16px] bg-glow px-4 py-3 text-[13px]">{t("note")}</p>
            {!published && <p className="text-[13px] text-muted">{t("draftNote")}</p>}
          </>
        )}

        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
            {message.text}
          </p>
        )}
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={save} className={`${bigPrimaryButton} sm:max-w-xs ${disabling ? "bg-danger" : ""}`}>
              {disabling ? t("disableButton", { count }) : t("save")}
            </button>
            {saved.enabled && (
              <a href={publicPath} target="_blank" rel="noreferrer" className="text-sm font-semibold text-accent hover:underline">
                {stats.pending + stats.reported > 0 ? t("moderate") : t("viewPublic")} ↗
              </a>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">{t("readOnly")}</p>
        )}
      </fieldset>
    </div>
  );
}
