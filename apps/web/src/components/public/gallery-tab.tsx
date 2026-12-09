"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GALLERY_SIGNED_URL_SECONDS,
  PHOTO_PICK_MAX,
  filterPhotos,
  formatDateLong,
  galleryCountdown,
  galleryDays,
  intlTag,
  parseIsoDate,
  photoFileName,
  photosLeft,
  zipBatches,
  zipFileName,
  type GalleryFilter,
  type GalleryPhoto,
} from "@tournois/core";
import {
  deleteGalleryPhoto,
  getGallery,
  publishGalleryPhoto,
  reportGalleryPhoto,
  signGalleryUrls,
  uploadGalleryPhoto,
  type GalleryData,
} from "@tournois/supabase";
import { Link } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { downloadZip, preparePhoto } from "@/lib/gallery-photo";
import { createClient } from "@/lib/supabase/client";

type OpenGallery = Extract<GalleryData, { enabled: true }>;
type Message = { tone: "error" | "success"; text: string } | null;

/** « Samedi 21 » : filtre par journée. */
function dayLabel(locale: string, iso: string): string {
  const text = new Intl.DateTimeFormat(intlTag(locale), { weekday: "long", day: "numeric", timeZone: "UTC" }).format(parseIsoDate(iso));
  return text.charAt(0).toLocaleUpperCase(intlTag(locale)) + text.slice(1);
}

/**
 * Onglet « Photos » de la page publique (maquette Galerie-Public) : bandeau de conservation (renforcé 2 jours
 * avant la suppression), Ajouter (plusieurs photos, réduites dans le navigateur), Tout télécharger (ZIP par lots
 * de 100, ou par journée), filtres Toutes / par jour / Mes photos (+ À valider et Signalées pour l'organisation),
 * grille de vignettes et visionneuse (agrandir, enregistrer, signaler, retirer, publier). Fichiers privés : lus
 * par des adresses signées de courte durée, renouvelées avant leur expiration.
 */
export function GalleryTab({
  slug,
  tournamentName,
  signedIn,
  initial,
  onUpdate,
}: {
  slug: string;
  tournamentName: string;
  /** Compte connecté (non anonyme) */
  signedIn: boolean;
  initial: OpenGallery;
  onUpdate: (gallery: GalleryData) => void;
}) {
  const t = useTranslations("gallery");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [gallery, setGallery] = useState(initial);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<GalleryFilter>({ kind: "all" });
  const [viewer, setViewer] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [zip, setZip] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const next = await getGallery(createClient(), slug);
    onUpdate(next);
    if (next.enabled) setGallery(next);
    return next;
  }, [slug, onUpdate]);

  // Vignettes : adresses signées, renouvelées (relecture de la galerie) avant leur expiration.
  const paths = useMemo(() => gallery.photos.map((p) => p.thumbPath), [gallery.photos]);
  useEffect(() => {
    let cancelled = false;
    const missing = paths.filter((p) => !thumbs[p]);
    if (!missing.length) return;
    signGalleryUrls(createClient(), missing)
      .then((urls) => {
        if (!cancelled) setThumbs((current) => ({ ...current, ...urls }));
      })
      .catch(() => {
        if (!cancelled) setMessage({ tone: "error", text: t("errors.loadFailed") });
      });
    return () => {
      cancelled = true;
    };
  }, [paths, thumbs, t]);
  useEffect(() => {
    const timer = setInterval(() => {
      setThumbs({});
      reload().catch(() => {});
    }, (GALLERY_SIGNED_URL_SECONDS - 600) * 1000);
    return () => clearInterval(timer);
  }, [reload]);

  const countdown = galleryCountdown(gallery.until, gallery.today);
  const untilText = formatDateLong(i18n.locale, gallery.until);
  const days = galleryDays(gallery.photos);
  const shown = filterPhotos(gallery.photos, filter);
  const pending = gallery.photos.filter((p) => p.status === "pending").length;
  const reported = gallery.photos.filter((p) => (p.reports ?? 0) > 0).length;
  const left = photosLeft(gallery);
  const dayFilter = filter.kind === "day" ? filter.day : null;
  const downloadable = (dayFilter ? gallery.photos.filter((p) => p.day === dayFilter) : gallery.photos).filter((p) => p.status === "published");
  const signInPath = `?${new URLSearchParams({ suivant: `/t/${slug}?onglet=photos` })}`;

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, Math.min(PHOTO_PICK_MAX, left));
    setMessage(null);
    setUpload({ done: 0, total: list.length });
    const supabase = createClient();
    let published = 0;
    let waiting = 0;
    let failed = 0;
    let lastError: string | null = null;
    for (const [index, file] of list.entries()) {
      try {
        const prepared = await preparePhoto(file);
        const status = await uploadGalleryPhoto(supabase, gallery.tournamentId, prepared);
        if (status === "published") published += 1;
        else waiting += 1;
      } catch (e) {
        failed += 1;
        lastError = e instanceof Error ? e.message : null;
      }
      setUpload({ done: index + 1, total: list.length });
    }
    if (input.current) input.current.value = "";
    setUpload(null);
    await reload().catch(() => {});
    const parts = [
      published ? t("addedPublished", { count: published }) : null,
      waiting ? t("addedPending", { count: waiting }) : null,
      failed ? `${t("addFailed", { count: failed })} ${errorText(lastError)}` : null,
    ].filter(Boolean);
    setMessage({ tone: failed ? "error" : "success", text: parts.join(" ") });
  };

  const download = async () => {
    if (!downloadable.length) return;
    setMessage(null);
    const supabase = createClient();
    const batches = zipBatches(downloadable);
    setZip({ done: 0, total: downloadable.length });
    try {
      for (const [index, batch] of batches.entries()) {
        await downloadZip(
          batch,
          (list) => signGalleryUrls(supabase, list, { expiresIn: 600 }),
          zipFileName(slug, { day: dayFilter, part: index + 1, parts: batches.length }),
          (done) => setZip({ done, total: downloadable.length }),
          batches.slice(0, index).reduce((sum, b) => sum + b.length, 0),
        );
      }
      setMessage({ tone: "success", text: t("zipDone", { count: downloadable.length }) });
    } catch {
      setMessage({ tone: "error", text: t("zipFailed") });
    } finally {
      setZip(null);
    }
  };

  const chip = (on: boolean) =>
    `inline-flex h-[38px] shrink-0 items-center rounded-full border px-3.5 text-[13px] font-semibold transition ${on ? "border-accent bg-accent text-on-accent" : "border-field bg-card hover:bg-foreground/5"}`;
  const filters: { key: string; label: string; value: GalleryFilter }[] = [
    { key: "all", label: t("filterAll"), value: { kind: "all" } },
    ...days.map((day) => ({ key: day, label: dayLabel(i18n.locale, day), value: { kind: "day", day } as GalleryFilter })),
    ...(signedIn || gallery.canAdd ? [{ key: "mine", label: t("filterMine"), value: { kind: "mine" } as GalleryFilter }] : []),
    ...(gallery.canModerate
      ? [
          { key: "pending", label: t("filterPending", { count: pending }), value: { kind: "pending" } as GalleryFilter },
          { key: "reported", label: t("filterReported", { count: reported }), value: { kind: "reported" } as GalleryFilter },
        ]
      : []),
  ];
  const sameFilter = (a: GalleryFilter, b: GalleryFilter) => a.kind === b.kind && (a.kind !== "day" || (b.kind === "day" && a.day === b.day));
  const index = viewer ? shown.findIndex((p) => p.id === viewer) : -1;

  return (
    <div className="flex flex-col gap-3.5" data-testid="gallery">
      <div className="flex flex-col">
        <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{t("kicker", { tournament: tournamentName, count: gallery.photos.filter((p) => p.status === "published").length })}</span>
        <h2 className="font-display text-2xl leading-tight">{t("title")}</h2>
      </div>

      <div
        role="status"
        className={`flex flex-col gap-1 rounded-[16px] px-4 py-3 ${countdown.soon ? "border-2 border-danger bg-danger/10 text-foreground" : "bg-foreground text-background"}`}
        data-testid="gallery-banner"
      >
        <span className="font-semibold">{countdown.soon ? `⚠ ${t("soonTitle", { days: countdown.days })}` : `⏳ ${t("until", { date: untilText })}`}</span>
        <span className={`text-[13px] ${countdown.soon ? "" : "opacity-70"}`}>{countdown.soon ? t("soonText", { date: untilText }) : t("untilText")}</span>
      </div>

      <div className="flex gap-2">
        {gallery.canAdd ? (
          <>
            <input
              ref={input}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              data-testid="gallery-input"
              onChange={(e) => add(e.target.files)}
            />
            <button
              type="button"
              disabled={upload !== null || left === 0}
              onClick={() => input.current?.click()}
              className="h-[46px] flex-1 rounded-full bg-accent font-semibold text-on-accent transition hover:brightness-110 disabled:opacity-60"
            >
              {upload ? t("adding", { done: upload.done, total: upload.total }) : `＋ ${t("add")}`}
            </button>
          </>
        ) : (
          !signedIn && (
            <button type="button" onClick={() => setAskSignIn((v) => !v)} aria-expanded={askSignIn} className="h-[46px] flex-1 rounded-full bg-accent font-semibold text-on-accent transition hover:brightness-110">
              ＋ {t("add")}
            </button>
          )
        )}
        <button
          type="button"
          disabled={zip !== null || downloadable.length === 0}
          onClick={download}
          className="h-[46px] flex-1 rounded-full border border-field bg-card px-3 font-semibold transition hover:bg-foreground/5 disabled:opacity-60"
        >
          {zip ? t("zipPreparing", { done: zip.done, total: zip.total }) : dayFilter ? `⬇︎ ${t("downloadDay", { day: dayLabel(i18n.locale, dayFilter) })}` : `⬇︎ ${t("downloadAll")}`}
        </button>
      </div>

      {askSignIn && !signedIn && (
        <div className="flex flex-col gap-2 rounded-[18px] bg-card p-4">
          <span className="font-semibold">{t("signInTitle")}</span>
          <span className="text-[13px] text-muted">{t("signInText")}</span>
          <span className="flex gap-2">
            <Link href={`/connexion${signInPath}`} className="flex h-11 flex-1 items-center justify-center rounded-full bg-accent text-sm font-semibold text-on-accent hover:brightness-110">
              {i18n.t("common.signIn")}
            </Link>
            <Link href={`/inscription${signInPath}`} className="flex h-11 flex-1 items-center justify-center rounded-full border border-field text-sm font-semibold hover:bg-foreground/5">
              {i18n.t("common.signUp")}
            </Link>
          </span>
        </div>
      )}
      {signedIn && !gallery.canAdd && <p className="text-[13px] text-muted">{t("teamOnly")}</p>}
      {gallery.canAdd && (
        <p className="text-[13px] text-muted">
          {left > 0 ? t("left", { count: left }) : t("full")} {!gallery.directPublish && t("moderationNotice")}
        </p>
      )}
      {zipBatches(downloadable).length > 1 && <p className="text-xs text-muted">{t("zipParts", { parts: zipBatches(downloadable).length })}</p>}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}

      <div role="group" aria-label={t("filtersLabel")} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {filters.map((f) => (
          <button key={f.key} type="button" aria-pressed={sameFilter(filter, f.value)} onClick={() => setFilter(f.value)} className={chip(sameFilter(filter, f.value))}>
            {f.label}
          </button>
        ))}
      </div>
      {gallery.canModerate && <p className="text-xs text-muted">{t("moderationNote")}</p>}

      {shown.length === 0 ? (
        <p className="rounded-[18px] bg-card p-6 text-center text-sm text-muted">{gallery.photos.length ? t("emptyFilter") : t("empty")}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-5" data-testid="gallery-grid">
          {shown.map((photo, i) => (
            <li key={photo.id} className="relative">
              <button
                type="button"
                onClick={() => setViewer(photo.id)}
                aria-label={t("open", { index: i + 1 })}
                className="block aspect-square w-full overflow-hidden rounded-[8px] bg-[linear-gradient(135deg,var(--brand-glow),var(--brand-background-deep))]"
              >
                {thumbs[photo.thumbPath] && (
                  // eslint-disable-next-line @next/next/no-img-element -- adresse signée de courte durée, image déjà réduite
                  <img src={thumbs[photo.thumbPath]} alt={t("alt", { index: i + 1, tournament: tournamentName })} loading="lazy" className="size-full object-cover" />
                )}
              </button>
              {(photo.status === "pending" || (photo.reports ?? 0) > 0) && (
                <span className="pointer-events-none absolute inset-x-1 bottom-1 flex flex-wrap gap-1">
                  {photo.status === "pending" && <span className="rounded-full bg-warning-surface px-2 py-0.5 text-[11px] font-semibold text-warning">{t("pendingBadge")}</span>}
                  {(photo.reports ?? 0) > 0 && <span className="rounded-full bg-danger px-2 py-0.5 text-[11px] font-semibold text-white">{t("reportedBadge", { count: photo.reports ?? 0 })}</span>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">{t("hint")}</p>
      {gallery.canAdd && <p className="text-xs text-muted">{t("reduceNote")}</p>}

      {index >= 0 && (
        <Viewer
          photos={shown}
          index={index}
          tournamentName={tournamentName}
          gallery={gallery}
          signedIn={signedIn}
          onMove={(i) => setViewer(shown[i]?.id ?? null)}
          onClose={() => setViewer(null)}
          onChanged={async (text) => {
            setMessage(text ? { tone: "success", text } : null);
            await reload().catch(() => {});
          }}
          onAskSignIn={() => {
            setViewer(null);
            setAskSignIn(true);
          }}
        />
      )}
    </div>
  );
}

/** Visionneuse : photo en grand, précédente / suivante (flèches du clavier), enregistrer, signaler, retirer, publier. */
function Viewer({
  photos,
  index,
  tournamentName,
  gallery,
  signedIn,
  onMove,
  onClose,
  onChanged,
  onAskSignIn,
}: {
  photos: GalleryPhoto[];
  index: number;
  tournamentName: string;
  gallery: OpenGallery;
  signedIn: boolean;
  onMove: (index: number) => void;
  onClose: () => void;
  onChanged: (message: string | null) => Promise<void>;
  onAskSignIn: () => void;
}) {
  const t = useTranslations("gallery");
  const errorText = useErrorText();
  const photo = photos[index];
  const [urls, setUrls] = useState<{ id: string; view: string; download: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([signGalleryUrls(supabase, [photo.path], { expiresIn: 600 }), signGalleryUrls(supabase, [photo.path], { expiresIn: 600, download: true })])
      .then(([view, download]) => {
        if (!cancelled && view[photo.path]) setUrls({ id: photo.id, view: view[photo.path], download: download[photo.path] ?? view[photo.path] });
      })
      .catch(() => {
        if (!cancelled) setError(t("errors.loadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [photo.id, photo.path, t]);

  useEffect(() => {
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && index > 0) onMove(index - 1);
      if (e.key === "ArrowRight" && index < photos.length - 1) onMove(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, photos.length, onMove, onClose]);

  const act = async (run: () => Promise<string | null>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      const text = await run();
      await onChanged(text);
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : "errors.data.unknown"));
    } finally {
      setBusy(false);
    }
  };

  const supabase = createClient();
  const canRemove = photo.mine || gallery.canModerate;
  const canReport = photo.status === "published" && !photo.mine;
  const button = "inline-flex h-11 items-center justify-center rounded-full px-4 text-sm font-semibold transition disabled:opacity-60";
  const view = urls?.id === photo.id ? urls : null;

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={t("alt", { index: index + 1, tournament: tournamentName })}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white outline-none"
      data-testid="gallery-viewer"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <span className="text-sm font-semibold">{t("position", { index: index + 1, total: photos.length })}</span>
        <button type="button" onClick={onClose} className={`${button} border border-white/30 hover:bg-white/10`}>
          {t("close")}
        </button>
      </div>
      <div className="relative flex min-h-0 grow items-center justify-center px-2">
        {view ? (
          // eslint-disable-next-line @next/next/no-img-element -- adresse signée de courte durée
          <img src={view.view} alt={t("alt", { index: index + 1, tournament: tournamentName })} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="size-10 animate-spin rounded-full border-4 border-white/30 border-t-white" aria-hidden />
        )}
        {index > 0 && (
          <button type="button" onClick={() => onMove(index - 1)} aria-label={t("previous")} className="absolute top-1/2 left-2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-2xl hover:bg-black/70">
            ‹
          </button>
        )}
        {index < photos.length - 1 && (
          <button type="button" onClick={() => onMove(index + 1)} aria-label={t("next")} className="absolute top-1/2 right-2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-2xl hover:bg-black/70">
            ›
          </button>
        )}
      </div>
      <div className="flex flex-col items-center gap-2 px-4 py-4">
        {(photo.status === "pending" || photo.author || (photo.reports ?? 0) > 0) && (
          <span className="flex flex-wrap justify-center gap-2 text-xs text-white/80">
            {photo.status === "pending" && <span className="rounded-full bg-warning-surface px-2 py-0.5 font-semibold text-warning">{t("pendingBadge")}</span>}
            {(photo.reports ?? 0) > 0 && <span className="rounded-full bg-danger px-2 py-0.5 font-semibold">{t("reportedBadge", { count: photo.reports ?? 0 })}</span>}
            {photo.author && <span>{t("by", { name: photo.author })}</span>}
          </span>
        )}
        <span className="flex flex-wrap justify-center gap-2">
          {view && (
            <a href={view.download} download={photoFileName(photo)} className={`${button} bg-white text-black hover:bg-white/90`}>
              ⬇︎ {t("save")}
            </a>
          )}
          {gallery.canModerate && photo.status === "pending" && (
            <button type="button" disabled={busy} onClick={() => act(async () => (await publishGalleryPhoto(supabase, photo.id), t("published")))} className={`${button} bg-accent text-on-accent`}>
              {t("publish")}
            </button>
          )}
          {gallery.canModerate && photo.status === "published" && (photo.reports ?? 0) > 0 && (
            <button type="button" disabled={busy} onClick={() => act(async () => (await publishGalleryPhoto(supabase, photo.id), t("published")))} className={`${button} border border-white/30 hover:bg-white/10`}>
              {t("publish")}
            </button>
          )}
          {canReport &&
            (photo.reportedByMe ? (
              <span className={`${button} border border-white/20 text-white/70`}>{t("reported")}</span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => (signedIn || gallery.canReport ? act(async () => (await reportGalleryPhoto(supabase, photo.id), t("reportDone")), t("reportConfirm")) : onAskSignIn())}
                className={`${button} border border-white/30 hover:bg-white/10`}
              >
                ⚑ {t("report")}
              </button>
            ))}
          {canRemove && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await deleteGalleryPhoto(supabase, photo);
                  if (photos.length <= 1) onClose();
                  else if (index >= photos.length - 1) onMove(index - 1);
                  return t("removed");
                }, t("removeConfirm"))
              }
              className={`${button} border border-danger text-white hover:bg-danger/30`}
            >
              {t("remove")}
            </button>
          )}
        </span>
        {error && (
          <p role="alert" className="text-sm font-semibold text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
