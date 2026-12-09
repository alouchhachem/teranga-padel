"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { formatDateArrow, formatDateRange, sportLabel, tournamentInitials, type MediaKind, type SportId, type ThemeId, type TournamentMedia } from "@tournois/core";
import { removeTournamentMedia, uploadTournamentMedia } from "@tournois/supabase";
import { QrCode } from "@/components/display/qr-code";
import { TournamentLogo } from "@/components/tournament-logo";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { prepareMediaFile } from "@/lib/media-image";
import { createClient } from "@/lib/supabase/client";

const ACCEPT = "image/png,image/jpeg,image/webp";

/**
 * Logo et affiche du tournoi (maquette Logo-Affiche), dans les réglages « Page publique » : Changer / Retirer
 * pour chacun (enregistré aussitôt), aperçus de l'en-tête de la page publique et de l'écran « Affiche » de la
 * TV. L'image est préparée dans le navigateur (logo 512 px carré, affiche 2000 px au plus) puis envoyée dans le
 * bucket public `tournament-media`. Organisateur et co-organisateurs ; lecture seule pour les arbitres.
 */
export function MediaSettings({
  tournamentId,
  tournamentName,
  sport,
  city,
  venue,
  startsOn,
  endsOn,
  displayTheme,
  publicUrl,
  initial,
  canEdit,
}: {
  tournamentId: string;
  tournamentName: string;
  sport: SportId;
  city: string;
  venue: string;
  startsOn: string;
  endsOn: string;
  /** Couleurs de l'écran TV (réglages « Affichage écran ») */
  displayTheme: ThemeId;
  publicUrl: string;
  initial: TournamentMedia;
  canEdit: boolean;
}) {
  const t = useTranslations("tournamentMedia");
  const td = useTranslations("display");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [media, setMedia] = useState(initial);
  const [busy, setBusy] = useState<MediaKind | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const inputs = { logo: useRef<HTMLInputElement>(null), poster: useRef<HTMLInputElement>(null) };
  const initials = tournamentInitials(tournamentName);

  const upload = async (kind: MediaKind, file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    setBusy(kind);
    try {
      const prepared = await prepareMediaFile(file, kind);
      const next = await uploadTournamentMedia(createClient(), tournamentId, kind, prepared.blob, prepared.type, { width: prepared.width, height: prepared.height });
      setMedia(next);
      setMessage({ tone: "success", text: t(kind === "logo" ? "logoSaved" : "posterSaved") });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e instanceof Error ? e.message : "tournamentMedia.errors.uploadFailed") });
    } finally {
      setBusy(null);
      const input = inputs[kind].current;
      if (input) input.value = "";
    }
  };

  const remove = async (kind: MediaKind) => {
    if (!window.confirm(kind === "logo" ? t("removeLogoConfirm", { initials }) : t("removePosterConfirm"))) return;
    setMessage(null);
    setBusy(kind);
    try {
      setMedia(await removeTournamentMedia(createClient(), tournamentId, kind));
      setMessage({ tone: "success", text: t(kind === "logo" ? "logoRemoved" : "posterRemoved") });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e instanceof Error ? e.message : "tournamentMedia.errors.removeFailed") });
    } finally {
      setBusy(null);
    }
  };

  const button = "inline-flex h-10 items-center rounded-full border border-field bg-card px-4 text-[13px] font-semibold transition hover:bg-foreground/5 disabled:opacity-60";
  const actions = (kind: MediaKind, present: boolean) =>
    canEdit && (
      <span className="flex flex-wrap gap-2">
        <input ref={inputs[kind]} type="file" accept={ACCEPT} className="hidden" onChange={(e) => upload(kind, e.target.files?.[0])} data-testid={`${kind}-input`} />
        <button type="button" disabled={busy !== null} onClick={() => inputs[kind].current?.click()} className={button}>
          {busy === kind ? t("sending") : t(present ? (kind === "logo" ? "changeLogo" : "changePoster") : kind === "logo" ? "addLogo" : "addPoster")}
        </button>
        {present && (
          <button type="button" disabled={busy !== null} onClick={() => remove(kind)} className={`${button} text-danger`}>
            {t(kind === "logo" ? "removeLogo" : "removePoster")}
          </button>
        )}
      </span>
    );

  const posterBox = (sizes: { title: string; dates: string; venue: string }) =>
    media.poster ? (
      // eslint-disable-next-line @next/next/no-img-element -- image publique du bucket, déjà réduite
      <img src={media.poster.url} alt={t("posterAlt", { tournament: tournamentName })} className="absolute inset-0 size-full rounded-[10px] object-contain" />
    ) : (
      // Sans affiche : l'écran « Affiche » actuel (nom, dates, lieu), aux couleurs de l'écran TV.
      <span data-theme={displayTheme} className="flex size-full flex-col items-center justify-center gap-1.5 rounded-[10px] bg-[linear-gradient(160deg,var(--brand-glow),var(--brand-background-deep)_70%)] p-2 text-center font-display text-foreground">
        <span className={`${sizes.title} leading-none uppercase`}>{tournamentName}</span>
        <span className={sizes.dates}>{formatDateArrow(i18n.locale, startsOn, endsOn).toLocaleUpperCase(i18n.locale)}</span>
        <span className={`font-sans font-semibold opacity-80 ${sizes.venue}`}>
          {venue} · {city}
        </span>
      </span>
    );

  return (
    <section className="flex flex-col gap-4 rounded-[18px] bg-card p-4" aria-labelledby="logo-affiche">
      <span className="flex flex-col">
        <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{t("kicker")}</span>
        <h2 id="logo-affiche" className="font-semibold">
          {t("title")}
        </h2>
      </span>

      <div className="flex flex-col gap-2 rounded-[14px] border border-line-subtle p-3.5">
        <span className="font-semibold">{t("logo")}</span>
        <div className="flex items-center gap-3.5">
          <TournamentLogo name={tournamentName} logoUrl={media.logoUrl} className="size-[84px] text-2xl" />
          <span className="flex min-w-0 flex-col gap-1.5">
            {actions("logo", !!media.logoUrl)}
            <span className="text-xs text-muted">{t("logoHint", { initials })}</span>
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-[14px] border border-line-subtle p-3.5">
        <span className="font-semibold">{t("poster")}</span>
        <div className="flex gap-3.5">
          <span className={`relative block shrink-0 ${media.poster?.orientation === "landscape" ? "h-[95px] w-[170px]" : "h-[170px] w-[120px]"}`}>
            {posterBox({ title: "text-sm", dates: "text-[11px] text-accent", venue: "text-[8px]" })}
          </span>
          <span className="flex min-w-0 flex-col gap-2">
            {actions("poster", !!media.poster)}
            <span className="text-xs text-muted">{t("posterHint")}</span>
            <span className="text-[13px]">
              {t("usedFor")}
              <br />✓ {t("usedTv")}
              <br />✓ {t("usedInfos")}
              <br />✓ {t("usedShare")}
            </span>
          </span>
        </div>
      </div>

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}
      <span className="text-xs text-muted">{t("footnote")}</span>

      <span className="text-sm font-semibold">{t("previewPublic")}</span>
      <div className="flex items-center gap-4 rounded-[18px] bg-background p-4 sm:gap-5 sm:px-6">
        <TournamentLogo name={tournamentName} logoUrl={media.logoUrl} className="size-16 text-xl sm:size-24 sm:text-[28px]" />
        <span className="flex min-w-0 flex-col gap-1">
          <span className="font-display text-xl leading-none break-words sm:text-[28px]">{tournamentName}</span>
          <span className="text-[13px] text-muted sm:text-sm">
            {sportLabel(i18n, sport)} · {city} · {formatDateRange(i18n, startsOn, endsOn)}
          </span>
        </span>
      </div>

      <span className="text-sm font-semibold">{t("previewTv")}</span>
      <div data-theme={displayTheme} className="grid aspect-video grid-cols-[1fr_38%] grid-rows-[minmax(0,1fr)] gap-3 rounded-[18px] bg-background-deep p-3 text-foreground sm:gap-4 sm:p-4">
        <span className="relative block min-h-0 overflow-hidden rounded-[12px]">
          {posterBox({ title: "text-lg sm:text-2xl", dates: "text-sm text-accent sm:text-base", venue: "text-[10px] sm:text-xs" })}
        </span>
        <div className="flex min-w-0 flex-col justify-center gap-2 sm:gap-3">
          <TournamentLogo name={tournamentName} logoUrl={media.logoUrl} className="size-12 text-base sm:size-[70px] sm:text-xl" />
          <span className="font-display text-sm leading-tight sm:text-xl">{td("qr")}</span>
          <QrCode value={publicUrl} label={td("qr")} className="size-16 rounded-lg sm:size-24" margin={1} />
          <span className="hidden text-xs text-muted sm:block">{t("tvHint")}</span>
        </div>
      </div>
    </section>
  );
}
