"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { displayableUrl, formatDateShort, groupLinkMembers, joinPath, memberRoleLabel, siteUrl, type TeamLinkRole } from "@tournois/core";
import type { TeamLinks } from "@tournois/supabase";
import { QrCode } from "@/components/display/qr-code";
import { CloseIcon, card } from "@/components/tournament/ui";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { regenerateTeamLinkAction, removeLinkMembersAction, setTeamLinkAction } from "@/lib/team-actions";

const pill =
  "inline-flex h-[38px] items-center rounded-full border border-field bg-card px-3.5 text-[13px] font-semibold transition hover:bg-foreground/5 disabled:opacity-50";

/** Heure d'arrivée « 18 nov. 09:12 » (heure du tournoi). */
function joinedLabel(locale: string, iso: string): string {
  const time = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(iso));
  return `${formatDateShort(locale, day, false)} ${time}`;
}

/**
 * Réglages « Équipe d'organisation » (maquette Equipe-Liens, organisateur seulement) : avertissement, lien
 * arbitre et lien co-organisateur (interrupteur, copier, partager, QR code, régénérer ; code à 4 chiffres),
 * personnes entrées par lien (prénom, rôle, arrivée, appareils, Retirer).
 */
export function TeamLinksPanel({ tournamentId, tournamentName, siteBase, data }: { tournamentId: string; tournamentName: string; siteBase: string; data: TeamLinks }) {
  const t = useTranslations("staff.settings");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ role: TeamLinkRole; text: string } | null>(null);
  const [qr, setQr] = useState<{ role: TeamLinkRole; url: string } | null>(null);
  const [copied, setCopied] = useState<TeamLinkRole | null>(null);
  const people = groupLinkMembers(data.members);
  const validUntil = formatDateShort(i18n.locale, data.validUntil, false);

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) => {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(errorText("error" in r ? r.error : null));
      else after?.();
    });
  };

  const copy = async (role: TeamLinkRole, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(role);
      setTimeout(() => setCopied((c) => (c === role ? null : c)), 2500);
    } catch {
      setError(t("copyFailed"));
    }
  };

  const share = async (role: TeamLinkRole, url: string, pin: string | null) => {
    const text = role === "co_organizer" && pin ? t("shareTextPin", { name: tournamentName, pin }) : t("shareText", { role, name: tournamentName });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: tournamentName, text, url });
      } catch {
        // Partage annulé.
      }
    } else {
      copy(role, url);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="rounded-[14px] border border-warning-line bg-warning-surface px-3.5 py-2.5 text-[13px] text-warning">
        ⚠️ {t.rich("warning", { strong: (c) => <strong>{c}</strong> })}
      </p>
      {!data.open && <p className="rounded-[14px] bg-foreground/5 px-3.5 py-2.5 text-[13px]">{t("closed")}</p>}

      {data.links.map((link) => {
        const url = siteUrl(siteBase, joinPath(link.code));
        return (
          <section key={link.role} className={`${card} flex flex-col gap-2.5 px-4 py-3.5`} aria-label={t(`${link.role}.title`)}>
            <button
              type="button"
              role="switch"
              aria-checked={link.enabled}
              aria-label={t("switchLabel", { role: link.role })}
              disabled={pending}
              onClick={() => act(() => setTeamLinkAction(tournamentId, link.role, { enabled: !link.enabled }))}
              className="flex items-center gap-3 text-left disabled:opacity-60"
            >
              <span className="flex grow flex-col">
                <span className="font-semibold">{t(`${link.role}.title`)}</span>
                <span className="text-[13px] text-muted">{t(`${link.role}.hint`)}</span>
              </span>
              <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition ${link.enabled ? "justify-end bg-accent" : "justify-start bg-line"}`}>
                <span className="size-[22px] rounded-full bg-card" />
              </span>
            </button>
            {link.enabled ? (
              <>
                <span data-testid={`link-${link.role}`} className="rounded-xl bg-background px-3 py-2.5 font-display text-sm break-all select-all">
                  {displayableUrl(url)}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={pill} onClick={() => copy(link.role, url)}>
                    {copied === link.role ? `✓ ${t("copied")}` : t("copy")}
                  </button>
                  <button type="button" className={pill} onClick={() => share(link.role, url, link.pinRequired ? link.pin : null)}>
                    {t("share")}
                  </button>
                  <button type="button" className={pill} onClick={() => setQr({ role: link.role, url })}>
                    {t("qr")}
                  </button>
                  <button
                    type="button"
                    className={`${pill} text-danger`}
                    disabled={pending}
                    onClick={() => {
                      if (!window.confirm(t("regenerateConfirm"))) return;
                      act(() => regenerateTeamLinkAction(tournamentId, link.role, "link"), () => setNotice({ role: link.role, text: t("regenerated") }));
                    }}
                  >
                    {t("regenerate")}
                  </button>
                </div>
                {link.role === "co_organizer" && (
                  <div className="flex flex-col gap-2 rounded-xl bg-background px-3 py-2.5">
                    <label className="flex cursor-pointer items-center gap-3">
                      <span className="flex grow flex-col">
                        <span className="text-[14px] font-semibold">{t("pinLabel")}</span>
                        <span className="text-xs text-muted">{t("pinHint")}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={link.pinRequired}
                        disabled={pending}
                        onChange={(e) => act(() => setTeamLinkAction(tournamentId, link.role, { pinRequired: e.target.checked }))}
                        className="size-6 shrink-0 accent-accent"
                      />
                    </label>
                    {link.pinRequired && link.pin && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span data-testid="link-pin" className="font-display text-lg tracking-[3px]">
                          {t("pinValue", { pin: link.pin })}
                        </span>
                        <button
                          type="button"
                          className={pill}
                          disabled={pending}
                          onClick={() => {
                            if (!window.confirm(t("pinRenewConfirm"))) return;
                            act(() => regenerateTeamLinkAction(tournamentId, link.role, "pin"), () => setNotice({ role: link.role, text: t("pinRenewed") }));
                          }}
                        >
                          {t("pinRenew")}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <span className="text-xs text-muted">{t("validity", { date: validUntil })}</span>
              </>
            ) : (
              <span className="text-[13px] text-muted">{t("off")}</span>
            )}
            {notice?.role === link.role && (
              <p role="status" className="text-[13px] font-semibold text-accent">
                {notice.text}
              </p>
            )}
          </section>
        );
      })}

      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}

      <section className={`${card} flex flex-col gap-1 px-4 py-3.5`}>
        <h2 className="font-semibold">{t("people.title", { count: people.length })}</h2>
        {people.length === 0 && <p className="py-2 text-[13px] text-muted">{t("people.empty")}</p>}
        <ul>
          {people.map((p) => (
            <li key={p.key} className="flex items-center gap-2.5 border-b border-line-subtle py-2">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-glow font-semibold">
                {p.displayName.charAt(0).toUpperCase()}
              </span>
              <span className="flex min-w-0 grow flex-col">
                <span className="truncate font-semibold">
                  {p.displayName} · <span className="text-accent">{memberRoleLabel(i18n, p.role)}</span>
                </span>
                <span className="text-xs text-muted">
                  {t("people.via", { date: joinedLabel(i18n.locale, p.joinedAt) })} · {p.device === "computer" ? "💻" : "📱"} {t("people.devices", { count: p.devices })}
                  {p.withAccount ? ` · ${t("people.withAccount")}` : ""}
                </span>
              </span>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(t("people.removeConfirm", { name: p.displayName, count: p.devices }))) return;
                  act(() => removeLinkMembersAction(tournamentId, p.userIds));
                }}
                className="min-h-11 shrink-0 px-2 text-[13px] font-semibold text-danger disabled:opacity-50"
              >
                {t("people.remove")}
              </button>
            </li>
          ))}
        </ul>
        <p className="pt-1 text-xs text-muted">{t("people.hint")}</p>
      </section>

      {qr && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center" onClick={() => setQr(null)}>
          <div role="dialog" aria-modal="true" aria-label={t("qrTitle", { role: qr.role })} onClick={(e) => e.stopPropagation()} className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl bg-card p-5 shadow-xl">
            <div className="flex w-full items-center justify-between gap-3">
              <h2 className="font-display text-xl">{t("qrTitle", { role: qr.role })}</h2>
              <button type="button" onClick={() => setQr(null)} aria-label={t("close")} className="grid size-11 place-items-center rounded-full border border-field">
                <CloseIcon />
              </button>
            </div>
            <QrCode value={qr.url} label={t("qrTitle", { role: qr.role })} className="size-56 rounded-xl" />
            <span className="text-center text-[13px] text-muted">{t("qrHint")}</span>
            <span className="rounded-xl bg-background px-3 py-2 text-center font-display text-sm break-all">{displayableUrl(qr.url)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
