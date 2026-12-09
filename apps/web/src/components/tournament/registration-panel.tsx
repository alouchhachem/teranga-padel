"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  closingDateLabel,
  closingDateToInput,
  formatNumber,
  registrationPath,
  registrationState,
  registrationStateText,
  type DrawKind,
} from "@tournois/core";
import type { Registration } from "@tournois/supabase";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { reviewRegistrationAction, setDrawRegistrationAction } from "@/lib/tournament-actions";
import { Switch } from "./controls";
import { ContactLine, GuestTeamsNote, OriginBadge } from "./team-origin";
import { Badge, card, outlineButton, smallFieldClass } from "./ui";

/** Lien d'inscription d'un tableau : adresse à partager, ouverture, date de clôture. */
export function RegistrationLinkCard({
  draw,
  publicSlug,
  published,
  canEdit,
}: {
  draw: { id: string; kind: DrawKind; teamCount: number; registeredTeams: number; registrationOpen: boolean; registrationClosesAt: string | null };
  publicSlug: string;
  published: boolean;
  canEdit: boolean;
}) {
  const t = useTranslations("registration.link");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState(draw.registrationOpen);
  const [closesAt, setClosesAt] = useState(closingDateToInput(draw.registrationClosesAt));
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const path = registrationPath(publicSlug, draw.id);
  const state = registrationState(
    {
      registrationLink: true,
      registrationOpen: draw.registrationOpen,
      registrationClosesAt: draw.registrationClosesAt,
      teamCount: draw.teamCount,
      confirmedTeams: draw.registeredTeams,
    },
    published,
  );

  const save = (nextOpen: boolean, nextDate: string) =>
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await setDrawRegistrationAction(draw.id, nextOpen, nextDate);
        if (result.ok) setMessage({ tone: "success", text: t("saved") });
        else {
          setOpen(draw.registrationOpen);
          setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("updateFailed") });
        }
      } catch {
        setOpen(draw.registrationOpen);
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage({ tone: "error", text: t("copyFailed") });
    }
  };

  return (
    <div id="inscriptions" className={`${card} flex scroll-mt-6 flex-col gap-3 p-4`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-display text-lg">{t("title")}</span>
        <Badge tone={state === "open" ? "accent" : "warning"}>{t("state", { state })}</Badge>
      </div>
      <p className="text-[13px] text-muted">
        {registrationStateText(i18n, state, draw.kind)} {t("accountRequired")}
      </p>
      <div className="flex gap-2">
        <input readOnly value={path} aria-label={t("address")} className={`${smallFieldClass} font-mono text-[13px]`} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" onClick={copy} className={`${outlineButton} shrink-0`}>
          {copied ? t("copied") : t("copy")}
        </button>
      </div>
      <a href={path} target="_blank" rel="noreferrer" className="self-start text-sm font-semibold text-accent hover:underline">
        {t("open")} ↗
      </a>
      {canEdit && (
        <>
          <Switch
            checked={open}
            onChange={(value) => {
              setOpen(value);
              save(value, closesAt);
            }}
            label={t("openLabel")}
            hint={open ? t("openHint", { until: closingDateLabel(i18n, draw.registrationClosesAt) }) : t("closedHint")}
            disabled={pending}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="cloture" className="text-[13px] font-semibold text-muted">
              {t("closingDate")} <span className="font-normal">{t("closingDateHint")}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="cloture"
                type="datetime-local"
                value={closesAt}
                onChange={(e) => setClosesAt(e.target.value)}
                className={`${smallFieldClass} w-auto grow`}
              />
              <button type="button" onClick={() => save(open, closesAt)} disabled={pending} className={outlineButton}>
                {common("save")}
              </button>
              {closesAt && (
                <button
                  type="button"
                  onClick={() => {
                    setClosesAt("");
                    save(open, "");
                  }}
                  disabled={pending}
                  className="min-h-12 px-2 text-sm font-semibold text-muted hover:underline"
                >
                  {t("noDate")}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

/** Section « Demandes d'inscription » : accepter / refuser (organisateurs), refusées repliées. */
export function RegistrationRequests({
  drawId,
  kind,
  requests,
  canEdit,
  full,
}: {
  drawId?: string;
  kind: DrawKind;
  requests: Registration[];
  canEdit: boolean;
  full: boolean;
}) {
  const t = useTranslations("registration.requests");
  const wt = useTranslations("waitlist.manager");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const [, startTransition] = useTransition();
  const pendingList = requests.filter((r) => r.status === "pending");
  const rejected = requests.filter((r) => r.status === "rejected");

  const review = (r: Registration, accept: boolean) => {
    setBusy(r.id);
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await reviewRegistrationAction(r.id, accept, drawId);
        if (result.ok) setMessage({ tone: "success", text: accept ? t("accepted", { team: r.displayName }) : t("rejected", { team: r.displayName }) });
        else setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("failed") });
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      } finally {
        setBusy(null);
      }
    });
  };

  const row = (r: Registration, last: boolean) => (
    <li key={r.id} className={`flex flex-col gap-2 px-3.5 py-3 ${last ? "" : "border-b border-line-subtle"}`}>
      <div className="flex items-start gap-3">
        <span className="flex min-w-0 grow flex-col gap-0.5 text-sm">
          {kind === "team" ? (
            <>
              <span>
                <strong>{r.name}</strong> <span className="text-muted">· {r.seed === null ? t("noSeed") : t("seedValue", { seed: formatNumber(i18n.locale, r.seed) })}</span>
              </span>
              {r.players.length > 0 && <span className="truncate text-xs text-muted">{r.players.map((p) => p.fullName).join(", ")}</span>}
            </>
          ) : (
            <>
              {r.name && <strong className="truncate">{r.name}</strong>}
              {r.players.map((p, i) => (
                <span key={i} className="truncate">
                  {r.name ? p.fullName : <strong>{p.fullName}</strong>} <span className="text-muted">· {p.seed === null ? t("noSeed") : formatNumber(i18n.locale, p.seed)}</span>
                </span>
              ))}
            </>
          )}
          {r.origin ? (
            <>
              {r.origin !== "guest" && r.registeredByName && <span className="text-xs text-muted">{t("requestedBy", { name: r.registeredByName })}</span>}
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <OriginBadge origin={r.origin} />
                <ContactLine contact={{ origin: r.origin, email: r.contactEmail, phone: r.contactPhone }} />
              </span>
            </>
          ) : (
            <span className="text-xs text-muted">
              {r.registeredByName ? t("requestedBy", { name: r.registeredByName }) : t("requestedByUnknown")}
              {r.contactPhone ? ` · ${r.contactPhone}` : ""}
            </span>
          )}
        </span>
        {r.status === "rejected" && <Badge>{t("rejectedBadge")}</Badge>}
        {r.status === "pending" && r.promotedAt && <Badge tone="warning">{wt("reserved")}</Badge>}
      </div>
      {canEdit && (
        <div className="flex gap-2">
          {r.status === "pending" && (
            <>
              <button
                type="button"
                onClick={() => review(r, true)}
                disabled={!!busy || (full && !r.promotedAt)}
                title={full && !r.promotedAt ? t("drawFull") : undefined}
                aria-label={t("acceptTeam", { team: r.displayName })}
                className="min-h-10 rounded-full bg-accent px-4 text-sm font-semibold text-on-accent disabled:opacity-50"
              >
                {t("accept")}
              </button>
              <button
                type="button"
                onClick={() => review(r, false)}
                disabled={!!busy}
                aria-label={t("rejectTeam", { team: r.displayName })}
                className="min-h-10 rounded-full border border-field px-4 text-sm font-semibold text-danger disabled:opacity-50"
              >
                {t("reject")}
              </button>
            </>
          )}
          {r.status === "rejected" && (
            <button
              type="button"
              onClick={() => review(r, true)}
              disabled={!!busy || full}
              className="min-h-10 rounded-full border border-field px-4 text-sm font-semibold disabled:opacity-50"
            >
              {t("acceptAfterAll")}
            </button>
          )}
        </div>
      )}
    </li>
  );

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-xl">{t("title")}</h2>
        <span className="text-right text-[13px] text-muted">
          {t("pendingCount", { count: pendingList.length })}
          {full && pendingList.length ? ` · ${t("drawFullShort")}` : ""}
        </span>
      </div>
      {pendingList.length === 0 ? (
        <p className={`${card} p-4 text-sm text-muted`}>{t("empty", { kind })}</p>
      ) : (
        <ul className={card}>{pendingList.map((r, i) => row(r, i === pendingList.length - 1))}</ul>
      )}
      <GuestTeamsNote
        hasGuest={pendingList.some((r) => r.origin === "guest")}
        hasContacts={pendingList.some((r) => !!r.origin && r.origin !== "manual")}
      />
      {rejected.length > 0 && (
        <>
          <button type="button" onClick={() => setShowRejected((v) => !v)} aria-expanded={showRejected} className="self-start text-sm font-semibold text-muted hover:underline">
            {showRejected ? t("hideRejected", { count: rejected.length }) : t("showRejected", { count: rejected.length })}
          </button>
          {showRejected && <ul className={card}>{rejected.map((r, i) => row(r, i === rejected.length - 1))}</ul>}
        </>
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
