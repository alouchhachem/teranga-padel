"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  SHARE_FORMATS,
  THEME_IDS,
  nowLocal,
  photoTargetSize,
  shareColors,
  shareContent,
  shareFileName,
  shareScene,
  themePreferenceText,
  themes,
  type ShareFormat,
  type ShareKind,
  type ShareTarget,
  type ShareTournament,
  type ThemeId,
  type TournamentBoard,
} from "@tournois/core";
import { useCoreI18n } from "@/lib/i18n";
import { drawScene, loadPhoto, loadSceneImages, loadShareFonts, type SceneImages, type ShareFontFamilies } from "./share-canvas";

type Photo = { source: HTMLCanvasElement; width: number; height: number };

/**
 * « Partager un visuel » (maquette Partage-Mobile, version site) : choix du visuel, de la photo, du format et
 * des couleurs, aperçu en direct, Télécharger (PNG 1080 px) et Partager (Web Share API si disponible).
 * Tout est calculé et dessiné dans le navigateur ; la photo ne quitte jamais l'appareil.
 *
 * Composant réutilisable : la page publique du tournoi (lot 6) pourra le monter avec le même tournoi
 * (`TournamentBoard`, par exemple lu par `get_display_board`) et les visuels autorisés.
 */
export function ShareStudio({
  board,
  tournament,
  target,
  kinds,
  defaultTheme,
  focusTeamId = null,
}: {
  board: TournamentBoard;
  tournament: ShareTournament;
  target: ShareTarget;
  /** Visuels autorisés (`shareKinds`), dans l'ordre des boutons */
  kinds: ShareKind[];
  defaultTheme: ThemeId;
  focusTeamId?: string | null;
}) {
  const t = useTranslations("share");
  const i18n = useCoreI18n();
  const [kind, setKind] = useState<ShareKind>(kinds.includes("result") ? "result" : kinds[kinds.length - 1]);
  const [format, setFormat] = useState<ShareFormat>("story");
  const [theme, setTheme] = useState<ThemeId>(defaultTheme);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [fonts, setFonts] = useState<ShareFontFamilies | null>(null);
  // Logo du tournoi (image publique) chargé avant de dessiner.
  const [images, setImages] = useState<SceneImages>(new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const [touch, setTouch] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const today = useMemo(() => nowLocal().day, []);
  const content = useMemo(
    () => shareContent(i18n, board, tournament, target, kind, { today, focusTeamId }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- i18n est recréé à chaque rendu ; la langue suffit
    [i18n.locale, board, tournament, target, kind, today, focusTeamId],
  );
  const placeholder = t("photoHint");
  const scene = useMemo(
    () => (content ? shareScene(kind, content, format, shareColors(theme), { hasPhoto: !!photo, placeholder }) : null),
    [content, kind, format, theme, photo, placeholder],
  );

  useEffect(() => {
    let cancelled = false;
    // Capacités du navigateur lues une fois les polices prêtes (après le premier affichage).
    loadShareFonts().then((f) => {
      if (cancelled) return;
      let files = false;
      try {
        const probe = new File([new Uint8Array(1)], "probe.png", { type: "image/png" });
        files = typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] });
      } catch {
        files = false;
      }
      setCanShareFiles(files);
      setTouch(window.matchMedia("(pointer: coarse)").matches);
      setFonts(f);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!scene) return;
    let cancelled = false;
    loadSceneImages(scene, new Map(images)).then((loaded) => {
      if (!cancelled && loaded.size !== images.size) setImages(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [scene, images]);

  useEffect(() => {
    if (canvasRef.current && scene && fonts) drawScene(canvasRef.current, scene, fonts, photo, images);
  }, [scene, fonts, photo, images]);

  if (!content || !scene) return <p className="rounded-[18px] bg-card p-4 text-sm text-muted">{t("unavailable")}</p>;

  const needsPhoto = kind === "photo" && !photo;
  const fileName = shareFileName(content.tournamentName, kind, format);

  const toFile = () =>
    new Promise<File>((resolve, reject) => {
      const canvas = canvasRef.current;
      if (!canvas || !fonts) return reject(new Error("canvas"));
      drawScene(canvas, scene, fonts, photo, images);
      canvas.toBlob((blob) => (blob ? resolve(new File([blob], fileName, { type: "image/png" })) : reject(new Error("blob"))), "image/png");
    });

  const run = async (action: "download" | "share") => {
    if (needsPhoto) return setMessage({ ok: false, text: t("photoRequired") });
    setBusy(true);
    setMessage(null);
    try {
      const file = await toFile();
      if (action === "share") {
        try {
          await navigator.share({ files: [file], title: t("shareText", { tournament: content.tournamentName, draw: content.drawName }) });
        } catch (error) {
          if ((error as DOMException)?.name !== "AbortError") throw error;
        }
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setMessage({ ok: true, text: t("downloaded") });
      }
    } catch {
      setMessage({ ok: false, text: t("failed") });
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      setPhoto(await loadPhoto(file, photoTargetSize));
      setMessage(null);
    } catch {
      setMessage({ ok: false, text: t("photoFailed") });
    }
  };

  const chip = (on: boolean) =>
    `min-h-10 rounded-full border px-3.5 text-[13px] font-semibold transition ${on ? "border-accent bg-accent text-on-accent" : "border-field bg-card hover:bg-foreground/5"}`;
  const ratio = format === "story" ? "aspect-[9/16]" : "aspect-square";

  return (
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-8">
      <div className="flex h-[360px] items-center justify-center rounded-[22px] bg-glow p-4 sm:h-[460px] lg:sticky lg:top-6 lg:h-[640px]">
        <canvas
          ref={canvasRef}
          width={scene.width}
          height={scene.height}
          role="img"
          aria-label={t("preview")}
          data-testid="share-canvas"
          className={`h-full max-h-full w-auto max-w-full rounded-[10px] shadow-[0_12px_30px_rgba(11,36,35,0.25)] ${ratio} ${fonts ? "" : "opacity-0"}`}
        />
      </div>

      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">{t("kindLabel")}</legend>
          <div className="flex flex-wrap gap-2">
            {kinds.map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>
                {t(`kinds.${k}`)}
              </button>
            ))}
          </div>
        </fieldset>

        {kind === "photo" && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {touch && (
                <button type="button" onClick={() => cameraRef.current?.click()} className="min-h-10 flex-1 rounded-full border border-field bg-card px-4 text-[13px] font-semibold hover:bg-foreground/5">
                  {t("takePhoto")}
                </button>
              )}
              <button type="button" onClick={() => galleryRef.current?.click()} className="min-h-10 flex-1 rounded-full border border-field bg-card px-4 text-[13px] font-semibold hover:bg-foreground/5">
                {photo ? t("changePhoto") : touch ? t("gallery") : t("choosePhoto")}
              </button>
            </div>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => onFile(e.currentTarget)} />
            <input ref={galleryRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden data-testid="share-photo-input" onChange={(e) => onFile(e.currentTarget)} />
            <p className="text-[13px] text-muted">{t("photoPrivate")}</p>
          </div>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">{t("formatLabel")}</legend>
          <div className="flex flex-wrap gap-2">
            {SHARE_FORMATS.map((f) => (
              <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)} className={chip(format === f)}>
                {t(`formats.${f}`)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">{t("colorsLabel")}</legend>
          <div className="flex flex-wrap gap-2">
            {THEME_IDS.map((id) => {
              const c = themes[id].colors;
              const on = theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  aria-label={themePreferenceText(i18n, id).name}
                  title={themePreferenceText(i18n, id).name}
                  onClick={() => setTheme(id)}
                  className={`grid h-10 w-[52px] place-items-center rounded-xl border-2 ${on ? "border-accent" : "border-field"}`}
                  style={{ background: c.background }}
                >
                  <span className="size-4 rounded-full" style={{ background: c.accent }} />
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-2 flex flex-col gap-2">
          {message && (
            <p role={message.ok ? "status" : "alert"} className={`text-center text-sm font-semibold ${message.ok ? "text-accent" : "text-danger"}`}>
              {message.text}
            </p>
          )}
          {canShareFiles && (
            <button type="button" disabled={busy || !fonts} onClick={() => run("share")} className="flex h-14 w-full items-center justify-center rounded-full bg-accent px-6 font-display text-[15px] tracking-[1px] text-on-accent uppercase transition hover:brightness-110 disabled:opacity-50">
              {busy ? t("working") : t("share")}
            </button>
          )}
          <button
            type="button"
            disabled={busy || !fonts}
            onClick={() => run("download")}
            className={
              canShareFiles
                ? "min-h-11 text-[15px] font-semibold disabled:opacity-50"
                : "flex h-14 w-full items-center justify-center rounded-full bg-accent px-6 font-display text-[15px] tracking-[1px] text-on-accent uppercase transition hover:brightness-110 disabled:opacity-50"
            }
          >
            {busy && !canShareFiles ? t("working") : t("download")}
          </button>
        </div>
      </div>
    </div>
  );
}
