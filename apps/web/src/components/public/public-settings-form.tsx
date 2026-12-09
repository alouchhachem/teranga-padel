"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  DESCRIPTION_MAX,
  PUBLIC_SECTIONS,
  PUBLIC_TEXT_MAX,
  TOURNAMENT_THEMES,
  displayableUrl,
  publicTournamentPath,
  siteUrl,
  slugFromText,
  themePreferenceText,
  type PublicPageSettings,
  type TournamentTheme,
} from "@tournois/core";
import { QrCode } from "@/components/display/qr-code";
import { ThemeSwatch } from "@/components/theme-swatch";
import { FieldError, bigPrimaryButton, card, fieldClass } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { savePublicPageAction, setTournamentPublishedAction } from "@/lib/tournament-actions";

/**
 * Réglages « Page publique » (maquette Public-Parametres) : statut en ligne / brouillon, adresse de la page
 * (copier, QR code, aperçu), logo et affiche (`media`), présentation (description, couleurs), lieu et contact,
 * sections affichées. Organisateur et co-organisateurs ; lecture seule pour les arbitres.
 */
export function PublicSettingsForm({
  tournamentId,
  venue,
  initial,
  initialSlug,
  siteBase,
  previewBase,
  published,
  visibility,
  teamsVisible,
  drawTotal,
  canEdit,
  media,
}: {
  tournamentId: string;
  venue: string;
  initial: PublicPageSettings;
  initialSlug: string;
  /** Adresse du site (« https://tournaone.com ») */
  siteBase: string;
  /** Préfixe de langue de l'aperçu (« /en » ; vide en français) */
  previewBase: string;
  published: boolean;
  visibility: "public" | "private";
  teamsVisible: number;
  drawTotal: number;
  canEdit: boolean;
  /** Réglages du logo et de l'affiche (enregistrés aussitôt, hors du bouton Enregistrer) */
  media?: React.ReactNode;
}) {
  const t = useTranslations("publicSettings");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [settings, setSettings] = useState(initial);
  const [slug, setSlug] = useState(initialSlug);
  const [savedSlug, setSavedSlug] = useState(initialSlug);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [slugError, setSlugError] = useState<string | undefined>();
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [pending, startTransition] = useTransition();
  const [statusPending, startStatus] = useTransition();

  const url = siteUrl(siteBase, publicTournamentPath(savedSlug));
  const set = (patch: Partial<PublicPageSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
  };

  const save = () => {
    setSlugError(undefined);
    startTransition(async () => {
      try {
        const result = await savePublicPageAction(tournamentId, settings, slug);
        if (result.ok) {
          setSettings(result.data.page);
          setSlug(result.data.publicSlug);
          setSavedSlug(result.data.publicSlug);
          setMessage({ tone: "success", text: t("saved") });
        } else if (result.fieldErrors?.slug) {
          setSlugError(result.fieldErrors.slug);
        } else {
          const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
          const text = errorText(field ?? result.error ?? "errors.data.unknown");
          if (result.error?.includes("public_slug")) setSlugError(result.error);
          else setMessage({ tone: "error", text });
        }
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });
  };

  const toggleStatus = () => {
    if (!window.confirm(published ? t("unpublishConfirm") : t("publishConfirm"))) return;
    startStatus(async () => {
      const result = await setTournamentPublishedAction(tournamentId, !published).catch(() => null);
      setMessage(result?.ok ? { tone: "success", text: t("statusSaved") } : { tone: "error", text: errorText(result && !result.ok ? result.error : "errors.data.network") });
    });
  };

  const themeName = (theme: TournamentTheme) => (theme === "visitor" ? t("visitorTheme") : themePreferenceText(i18n, theme).name);
  const section = "flex flex-col gap-3 rounded-[18px] bg-card p-4";

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <section className={`flex items-center gap-3 rounded-[18px] p-4 ${published ? "bg-accent text-on-accent" : "border border-warning-line bg-warning-surface text-warning"}`}>
        <span className="flex grow flex-col">
          <span className="font-display text-lg">{published ? t("online") : t("draft")}</span>
          <span className="text-[13px] opacity-90">{published ? (visibility === "public" ? t("onlinePublic") : t("onlinePrivate")) : t("draftText")}</span>
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={toggleStatus}
            disabled={statusPending}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold disabled:opacity-60 ${published ? "bg-background text-foreground" : "bg-accent text-on-accent"}`}
          >
            {published ? t("unpublish") : t("publish")}
          </button>
        )}
      </section>

      <fieldset disabled={!canEdit || pending} className="flex min-w-0 flex-col gap-4">
        <section className={section}>
          <h2 className="font-semibold">{t("address")}</h2>
          <label className="flex items-center overflow-hidden rounded-[14px] border border-field bg-background focus-within:border-accent">
            <span className="shrink-0 pl-3 text-[15px] text-muted">{displayableUrl(siteUrl(siteBase, "/t/"))}</span>
            <input
              value={slug}
              onChange={(e) => {
                setSlug(slugFromText(e.target.value));
                setSlugError(undefined);
                setMessage(null);
              }}
              onBlur={() => setSlug((s) => s.replace(/-+$/, ""))}
              aria-label={t("addressLabel")}
              aria-invalid={!!slugError}
              aria-describedby="adresse-aide"
              maxLength={64}
              className="h-12 min-w-0 grow bg-transparent pr-3 text-[15px] font-semibold outline-none"
            />
          </label>
          <FieldError message={slugError} />
          <p id="adresse-aide" className="text-xs text-muted">
            {t("addressHint")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="min-h-11 flex-1 rounded-full border border-field px-4 text-sm font-semibold hover:bg-foreground/5">
              {t("copy")}
            </button>
            <button type="button" aria-expanded={showQr} onClick={() => setShowQr((v) => !v)} className="min-h-11 flex-1 rounded-full border border-field px-4 text-sm font-semibold hover:bg-foreground/5">
              {t("qr")}
            </button>
            <a
              href={`${previewBase}${publicTournamentPath(savedSlug)}`}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-accent px-4 text-sm font-semibold text-on-accent hover:brightness-110"
            >
              {t("preview")} ↗
            </a>
          </div>
          {copied && (
            <p role="status" className="text-[13px] font-semibold">
              {copied === "ok" ? t("copied") : t("copyFailed")}
            </p>
          )}
          {showQr && (
            <div className="flex items-center gap-4 rounded-2xl bg-background p-3">
              <QrCode value={url} label={t("qr")} className="size-36 shrink-0 rounded-lg" />
              <span className="flex flex-col gap-1 text-[13px] text-muted">
                <strong className="break-all text-foreground">{displayableUrl(url)}</strong>
                {t("qrHint")}
              </span>
            </div>
          )}
        </section>

        {media}

        <section className={section}>
          <h2 className="font-semibold">{t("presentation")}</h2>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {t("description")}
            <textarea
              rows={4}
              value={settings.description}
              maxLength={DESCRIPTION_MAX}
              placeholder={t("descriptionPlaceholder")}
              onChange={(e) => set({ description: e.target.value })}
              className={`${fieldClass} h-auto py-3 font-normal`}
            />
          </label>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label={t("colors")}>
            <span className="text-sm font-semibold">{t("colors")}</span>
            <span className="text-xs text-muted">{t("colorsHint")}</span>
            <div className="grid gap-2 sm:grid-cols-2">
              {TOURNAMENT_THEMES.map((theme) => {
                const on = settings.theme === theme;
                return (
                  <button
                    key={theme}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set({ theme })}
                    className={`flex min-h-16 items-center gap-3 rounded-[14px] border px-3 py-2 text-left transition ${on ? "border-2 border-accent" : "border-field hover:bg-foreground/3"}`}
                  >
                    <ThemeSwatch preference={theme === "visitor" ? "auto" : theme} />
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold">{themeName(theme)}</span>
                      <span className="text-xs text-muted">{theme === "visitor" ? t("visitorThemeHint") : themePreferenceText(i18n, theme).description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <section className={section}>
          <h2 className="font-semibold">{t("infos")}</h2>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {t("venueAddress")}
            <input
              value={settings.address}
              maxLength={PUBLIC_TEXT_MAX}
              placeholder={t("venueAddressPlaceholder")}
              onChange={(e) => set({ address: e.target.value })}
              className={`${fieldClass} font-normal`}
            />
            <span className="text-xs font-normal text-muted">{t("venueAddressHint", { venue })}</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {t("contact")}
            <input
              value={settings.contact}
              maxLength={PUBLIC_TEXT_MAX}
              placeholder={t("contactPlaceholder")}
              onChange={(e) => set({ contact: e.target.value })}
              className={`${fieldClass} font-normal`}
            />
            <span className="text-xs font-normal text-muted">{t("contactHint")}</span>
          </label>
        </section>

        <section className={`${card} flex flex-col px-4 py-1.5`}>
          <h2 className="pt-2.5 pb-1 font-semibold">{t("sections")}</h2>
          {PUBLIC_SECTIONS.map((key) => {
            const on = settings.sections[key];
            return (
              <button
                key={key}
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => set({ sections: { ...settings.sections, [key]: !on } })}
                className="flex min-h-[58px] items-center gap-3 border-t border-line-subtle py-1.5 text-left disabled:opacity-60"
              >
                <span className="flex grow flex-col">
                  <span className="text-[15px] font-semibold">{t(`sectionItems.${key}.name`)}</span>
                  <span className="text-xs text-muted">{t(`sectionItems.${key}.hint`, { visible: teamsVisible, total: drawTotal })}</span>
                </span>
                <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${on ? "justify-end bg-accent" : "justify-start bg-line"}`}>
                  <span className="size-[22px] rounded-full bg-card" />
                </span>
              </button>
            );
          })}
        </section>

        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
            {message.text}
          </p>
        )}
        {canEdit ? (
          <button type="button" onClick={save} className={`${bigPrimaryButton} sm:max-w-xs`}>
            {t("save")}
          </button>
        ) : (
          <p className="text-sm text-muted">{t("readOnly")}</p>
        )}
      </fieldset>
    </div>
  );
}
