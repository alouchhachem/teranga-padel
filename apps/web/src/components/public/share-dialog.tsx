"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { displayableUrl } from "@tournois/core";
import { QrCode } from "@/components/display/qr-code";
import { CloseIcon } from "@/components/tournament/ui";

/**
 * Partager la page du tournoi : adresse (copier), partage du système (Web Share, si disponible) et QR code
 * calculé localement. Fenêtre modale fermée par Échap, le bouton ou un clic à côté.
 */
export function ShareDialog({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const t = useTranslations("publicPage");
  const tc = useTranslations("common");
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  // Fenêtre ouverte au clic (jamais rendue par le serveur) : le navigateur est connu.
  const [canShare] = useState(() => typeof navigator !== "undefined" && typeof navigator.share === "function");
  const closeRef = useRef<HTMLButtonElement>(null);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title, text: t("shareText", { name: title }), url });
    } catch {
      // Partage annulé : rien à faire.
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="partage-titre"
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-sm flex-col gap-4 rounded-3xl bg-card p-5 text-foreground shadow-xl"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="partage-titre" className="font-display text-xl">
            {t("shareTitle")}
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={tc("close")} className="grid size-11 place-items-center rounded-full border border-field hover:bg-foreground/5">
            <CloseIcon />
          </button>
        </div>
        <div className="flex flex-col items-center gap-2">
          <QrCode value={url} label={t("qrTitle")} className="size-52 rounded-xl" />
          <span className="text-center text-[13px] text-muted">{t("qrHint")}</span>
        </div>
        <span className="rounded-xl bg-background px-3 py-2.5 text-center font-display text-[15px] break-all select-all">{displayableUrl(url)}</span>
        <div className="flex gap-2">
          <button type="button" onClick={copy} className="min-h-12 flex-1 rounded-full border border-field font-semibold hover:bg-foreground/5">
            {t("copyLink")}
          </button>
          {canShare && (
            <button type="button" onClick={share} className="min-h-12 flex-1 rounded-full bg-accent font-semibold text-on-accent hover:brightness-110">
              {t("share")}
            </button>
          )}
        </div>
        {copied && (
          <p role="status" className="text-center text-[13px] font-semibold">
            {copied === "ok" ? t("copied") : t("copyFailed")}
          </p>
        )}
      </div>
    </div>
  );
}
