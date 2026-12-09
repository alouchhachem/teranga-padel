"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  ANNOUNCEMENT_MAX,
  DISPLAY_SCREENS,
  SCREEN_SECONDS,
  SCROLL_SPEEDS,
  THEME_IDS,
  displayableUrl,
  rotationCycleSeconds,
  stepScreenSeconds,
  themes,
  type DisplaySettings,
} from "@tournois/core";
import { Chip, Segmented, StepperRow } from "@/components/tournament/controls";
import { bigPrimaryButton, card } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { saveDisplaySettingsAction } from "@/lib/tournament-actions";
import { QrCode } from "./qr-code";

type DrawOption = { id: string; name: string; hasPools: boolean; teamsPublic: boolean };

/**
 * Réglages « Affichage sur écrans » (maquette Ecran-Parametres) : lien de la télé (copier, QR code, aperçu),
 * écrans en rotation, tableaux des classements, durée, vitesse de la bande, bandeau, couleurs.
 */
export function DisplaySettingsForm({
  tournamentId,
  initial,
  draws,
  displayUrl,
  previewPath,
  languageExample,
  published,
  canEdit,
}: {
  tournamentId: string;
  initial: DisplaySettings;
  draws: DrawOption[];
  /** Adresse absolue de l'écran (affichée, copiée, QR code) */
  displayUrl: string;
  /** Chemin de l'écran sur ce site (aperçu) */
  previewPath: string;
  /** Exemple d'adresse avec une langue imposée (« tournaone.com/en/t/…/ecran ») */
  languageExample: string;
  published: boolean;
  canEdit: boolean;
}) {
  const t = useTranslations("displaySettings");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [settings, setSettings] = useState<DisplaySettings>(initial);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [pending, startTransition] = useTransition();

  const set = (patch: Partial<DisplaySettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setMessage(null);
  };
  const poolDraws = draws.filter((d) => d.hasPools);
  const visibleDraws = poolDraws.filter((d) => d.teamsPublic);
  const chosen = settings.standingsDrawIds ?? visibleDraws.map((d) => d.id);
  // Nombre d'écrans de la rotation (un écran Classements par tableau choisi ; au moins l'écran Terrains).
  const standingsCount = settings.screens.standings ? visibleDraws.filter((d) => chosen.includes(d.id)).length : 0;
  const count = Math.max(1, DISPLAY_SCREENS.filter((k) => k !== "standings" && settings.screens[k]).length + standingsCount);

  const toggleDraw = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    set({ standingsDrawIds: next });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(displayUrl);
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
  };

  const save = () => {
    startTransition(async () => {
      try {
        const result = await saveDisplaySettingsAction(tournamentId, settings);
        if (result.ok) {
          setSettings(result.data);
          setMessage({ tone: "success", text: t("saved") });
          setPreviewKey((k) => k + 1);
        } else {
          const field = result.fieldErrors ? Object.values(result.fieldErrors)[0] : null;
          setMessage({ tone: "error", text: errorText(field ?? result.error ?? "errors.data.unknown") });
        }
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start">
      <div className="flex flex-col gap-4">
        {/* Lien à ouvrir sur la télé */}
        <section className="flex flex-col gap-2.5 rounded-[18px] bg-accent p-4 text-on-accent">
          <h2 className="font-semibold">{t("link")}</h2>
          <span className="rounded-xl bg-on-accent/10 px-3 py-2.5 font-display text-[15px] break-all select-all">{displayableUrl(displayUrl)}</span>
          <p className="text-[13px] opacity-85">{t("linkHint")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="min-h-11 flex-1 rounded-full bg-background px-4 text-sm font-semibold text-foreground transition hover:brightness-95">
              {t("copy")}
            </button>
            <button
              type="button"
              aria-expanded={showQr}
              onClick={() => setShowQr((v) => !v)}
              className="min-h-11 flex-1 rounded-full bg-background px-4 text-sm font-semibold text-foreground transition hover:brightness-95"
            >
              {t("qr")}
            </button>
            <button
              type="button"
              aria-expanded={showPreview}
              onClick={() => setShowPreview((v) => !v)}
              className="min-h-11 flex-1 rounded-full bg-background px-4 text-sm font-semibold text-foreground transition hover:brightness-95 lg:hidden"
            >
              {t("preview")}
            </button>
            <a
              href={previewPath}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-on-accent px-4 text-sm font-semibold whitespace-nowrap text-accent transition hover:brightness-110"
            >
              {t("open")} ↗
            </a>
          </div>
          {copied && (
            <p role="status" className="text-[13px] font-semibold">
              {copied === "ok" ? t("copied") : t("copyFailed")}
            </p>
          )}
          {showQr && (
            <div className="flex items-center gap-4 rounded-2xl bg-background p-3 text-foreground">
              <QrCode value={displayUrl} label={t("qrTitle")} className="size-36 shrink-0 rounded-lg" />
              <span className="text-[13px] text-muted">{t("qrHint")}</span>
            </div>
          )}
          <p className="text-xs opacity-85">{t("languageHint", { example: languageExample })}</p>
        </section>

        {!published && <p className="rounded-[14px] border border-warning-line bg-warning-surface px-4 py-3 text-sm text-warning">{t("unpublished")}</p>}

        <div className={showPreview ? "lg:hidden" : "hidden"}>
          <Preview path={previewPath} reloadKey={previewKey} label={t("previewLabel")} />
        </div>

        <fieldset disabled={!canEdit || pending} className="flex min-w-0 flex-col gap-4">
          {/* Écrans en rotation */}
          <section className={`${card} flex flex-col px-4 py-1.5`}>
            <h2 className="pt-2.5 pb-1 font-semibold">{t("screensTitle")}</h2>
            {DISPLAY_SCREENS.map((kind) => {
              const on = settings.screens[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => set({ screens: { ...settings.screens, [kind]: !on } })}
                  className="flex min-h-[58px] items-center gap-3 border-t border-line-subtle py-1.5 text-left disabled:opacity-60"
                >
                  <span className="flex grow flex-col">
                    <span className="text-[15px] font-semibold">{t(`screens.${kind}.name`)}</span>
                    <span className="text-xs text-muted">{t(`screens.${kind}.hint`)}</span>
                  </span>
                  <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${on ? "justify-end bg-accent" : "justify-start bg-line"}`}>
                    <span className="size-[22px] rounded-full bg-card" />
                  </span>
                </button>
              );
            })}
            {settings.screens.standings && (
              <div className="flex flex-col gap-2 border-t border-line-subtle pt-2.5 pb-3.5">
                <span className="text-[13px] font-semibold">{t("standingsDraws")}</span>
                {poolDraws.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {poolDraws.map((d) =>
                      d.teamsPublic ? (
                        <Chip key={d.id} selected={chosen.includes(d.id)} onClick={() => toggleDraw(d.id)}>
                          {d.name}
                          {chosen.includes(d.id) ? " ✓" : ""}
                        </Chip>
                      ) : (
                        <span key={d.id} className="flex min-h-11 items-center rounded-full border border-dashed border-field px-4 text-sm text-muted">
                          {d.name} · {t("hiddenTeams")}
                        </span>
                      ),
                    )}
                  </div>
                ) : (
                  <span className="text-[13px] text-muted">{t("noPoolDraws")}</span>
                )}
              </div>
            )}
          </section>

          {/* Durée de chaque écran */}
          <section className={`${card} py-1`}>
            <StepperRow
              label={t("duration")}
              hint={t("cycle", { count, seconds: rotationCycleSeconds(count, settings.screenSeconds) })}
              value={settings.screenSeconds}
              suffix="s"
              min={SCREEN_SECONDS.min}
              max={SCREEN_SECONDS.max}
              onStep={(d) => set({ screenSeconds: stepScreenSeconds(settings.screenSeconds, d) })}
              last
            />
          </section>

          {/* Vitesse de la bande des terrains */}
          <section className={`${card} flex flex-col gap-2 p-4`}>
            <h2 className="font-semibold">{t("speed")}</h2>
            <Segmented
              label={t("speed")}
              value={settings.scrollSpeed}
              options={SCROLL_SPEEDS.map((s) => ({ value: s, label: t(`speeds.${s}`) }))}
              onChange={(scrollSpeed) => set({ scrollSpeed })}
            />
            <span className="text-xs text-muted">{t("speedHint")}</span>
          </section>

          {/* Bandeau défilant */}
          <section className={`${card} flex flex-col gap-2.5 p-4`}>
            <h2 className="font-semibold">{t("ticker")}</h2>
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              {t("announcement")}
              <textarea
                rows={2}
                maxLength={ANNOUNCEMENT_MAX}
                value={settings.announcement}
                placeholder={t("announcementPlaceholder")}
                onChange={(e) => set({ announcement: e.target.value })}
                className="resize-none rounded-xl border border-field bg-background px-3 py-2.5 text-[15px] font-normal text-foreground outline-none placeholder:text-placeholder focus:border-accent"
              />
              <span className="self-end text-xs font-normal text-muted">
                {settings.announcement.length}/{ANNOUNCEMENT_MAX}
              </span>
            </label>
            <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
              {t("tickerResults")}
              <input type="checkbox" checked={settings.tickerResults} onChange={(e) => set({ tickerResults: e.target.checked })} className="size-[22px] shrink-0 accent-accent" />
            </label>
          </section>

          {/* Couleurs */}
          <section className={`${card} flex flex-col gap-2 p-4`}>
            <h2 className="font-semibold">{t("theme")}</h2>
            <div className="flex flex-wrap gap-1.5">
              {[...THEME_IDS].sort((a, b) => (themes[a].scheme === themes[b].scheme ? 0 : themes[a].scheme === "dark" ? -1 : 1)).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={settings.theme === id}
                  onClick={() => set({ theme: id })}
                  className={`flex min-h-11 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition ${
                    settings.theme === id ? "border-2 border-accent" : "border border-field hover:bg-foreground/5"
                  }`}
                >
                  <span aria-hidden className="flex size-5 items-center justify-center rounded-full" style={{ background: themes[id].colors.background }}>
                    <span className="size-2.5 rounded-full" style={{ background: themes[id].colors.accent }} />
                  </span>
                  {i18n.t(`core.themes.${id}.name`)}
                  {settings.theme === id ? " ✓" : ""}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted">{t("themeHint")}</span>
          </section>
        </fieldset>

        {canEdit ? (
          <div className="flex flex-col gap-2">
            <button type="button" onClick={save} disabled={pending} className={bigPrimaryButton}>
              {t("save")}
            </button>
            {message && (
              <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "font-semibold text-accent"}`}>
                {message.text}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">{t("readOnly")}</p>
        )}
      </div>

      <div className="sticky top-6 hidden flex-col gap-2 lg:flex">
        <h2 className="font-semibold">{t("preview")}</h2>
        <Preview path={previewPath} reloadKey={previewKey} label={t("previewLabel")} />
      </div>
    </div>
  );
}

/** Aperçu réduit : l'écran en 1920×1080, mis à l'échelle de la colonne (rechargé après chaque enregistrement). */
function Preview({ path, reloadKey, label }: { path: string; reloadKey: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScale(el.clientWidth / 1920);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-[18px] border border-line-subtle bg-background-deep">
      {scale > 0 && (
        <iframe
          key={reloadKey}
          src={path}
          title={label}
          tabIndex={-1}
          loading="lazy"
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0"
          style={{ width: 1920, height: 1080, transform: `scale(${scale})` }}
        />
      )}
    </div>
  );
}
