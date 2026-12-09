"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { formatNumber, freePlaces, moveItem, type DrawKind } from "@tournois/core";
import type { WaitlistTeam } from "@tournois/supabase";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import {
  deleteTeamAction,
  flushWaitlistNotificationsAction,
  reorderWaitlistAction,
  setWaitlistAutoAcceptAction,
} from "@/lib/tournament-actions";
import { Switch } from "./controls";
import { ContactLine, GuestTeamsNote, OriginBadge } from "./team-origin";
import { InfoBox, card } from "./ui";

/**
 * Liste d'attente d'un tableau (organisateurs) : ordre d'arrivée, monter / descendre, retirer, option
 * « Accepter automatiquement depuis la liste d'attente ». Après la génération des poules, la liste reste
 * visible mais ne monte plus toute seule.
 */
export function WaitlistPanel({
  draw,
  teams,
  canEdit,
}: {
  draw: { id: string; kind: DrawKind; teamCount: number; confirmed: number; reserved: number; autoAccept: boolean; generated: boolean };
  teams: WaitlistTeam[];
  canEdit: boolean;
}) {
  const t = useTranslations("waitlist.manager");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [order, setOrder] = useState(teams);
  const [autoAccept, setAutoAccept] = useState(draw.autoAccept);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const free = freePlaces({ teamCount: draw.teamCount, confirmed: draw.confirmed, reserved: draw.reserved });
  // Liste relue par le serveur après une action : on repart de son ordre.
  const [source, setSource] = useState(teams);
  if (source !== teams) {
    setSource(teams);
    setOrder(teams);
  }
  // Places libres sans promotion automatique (option désactivée ou poules générées).
  const stuck = free > 0 && order.length > 0 && (draw.generated || !autoAccept);

  const fail = (error?: string) => setMessage({ tone: "error", text: error ? errorText(error) : t("failed") });

  const move = (index: number, delta: -1 | 1) => {
    const next = moveItem(order, index, delta);
    if (next === order) return;
    const previous = order;
    setOrder(next);
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await reorderWaitlistAction(draw.id, next.map((x) => x.id));
        if (result.ok) setMessage({ tone: "success", text: t("reordered") });
        else {
          setOrder(previous);
          fail(result.error);
        }
      } catch {
        setOrder(previous);
        fail("errors.data.network");
      }
    });
  };

  const remove = (team: WaitlistTeam) =>
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await deleteTeamAction(team.id, draw.id);
        if (result.ok) {
          setConfirmRemove(null);
          setMessage({ tone: "success", text: t("removed") });
        } else fail(result.error);
      } catch {
        fail("errors.data.network");
      }
    });

  const toggleAuto = (value: boolean) => {
    setAutoAccept(value);
    startTransition(async () => {
      try {
        const result = await setWaitlistAutoAcceptAction(draw.id, value);
        if (!result.ok) {
          setAutoAccept(!value);
          fail(result.error);
        }
      } catch {
        setAutoAccept(!value);
        fail("errors.data.network");
      }
    });
  };

  return (
    <section id="liste-attente" className="flex scroll-mt-6 flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-xl">{t("title")}</h2>
        <span className="text-right text-[13px] text-muted">{t("count", { count: order.length })}</span>
      </div>
      {draw.generated ? (
        <InfoBox>{t("generated")}</InfoBox>
      ) : (
        <Switch checked={autoAccept} onChange={toggleAuto} label={t("autoLabel")} hint={autoAccept ? t("autoHintOn") : t("autoHintOff")} disabled={!canEdit || pending} />
      )}
      {stuck && (
        <p className="rounded-xl border border-warning-line bg-warning-surface px-3 py-2 text-sm text-warning">{t("freePlaces", { count: free })}</p>
      )}
      {order.length === 0 ? (
        <p className={`${card} p-4 text-sm text-muted`}>{t("empty")}</p>
      ) : (
        <ol className={card}>
          {order.map((team, i) => (
            <li key={team.id} className={`flex flex-col gap-2 px-3.5 py-3 ${i < order.length - 1 ? "border-b border-line-subtle" : ""}`}>
              <div className="flex items-center gap-3">
                <span className="min-w-11 shrink-0 rounded-[10px] border border-warning-line bg-warning-surface px-1 py-1 text-center font-display text-sm text-warning">
                  {t("rank", { rank: i + 1 })}
                </span>
                <span className="flex min-w-0 grow flex-col gap-0.5 text-sm">
                  {draw.kind === "team" ? (
                    <>
                      <span>
                        <strong>{team.name}</strong>
                        {team.seed !== null && <span className="text-muted"> · {formatNumber(i18n.locale, team.seed)}</span>}
                      </span>
                      {team.players.length > 0 && <span className="truncate text-xs text-muted">{team.players.map((p) => p.fullName).join(", ")}</span>}
                    </>
                  ) : (
                    team.players.map((p) => (
                      <span key={p.id} className="truncate">
                        <strong>{p.fullName}</strong>
                        {p.seed !== null && <span className="text-muted"> · {formatNumber(i18n.locale, p.seed)}</span>}
                      </span>
                    ))
                  )}
                  {team.origin ? (
                    <>
                      {team.origin === "manual" && <span className="text-xs text-muted">{t("manual")}</span>}
                      {team.registeredByName && team.origin !== "guest" && <span className="text-xs text-muted">{t("requestedBy", { name: team.registeredByName })}</span>}
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <OriginBadge origin={team.origin} />
                        <ContactLine contact={{ origin: team.origin, email: team.contactEmail, phone: team.contactPhone }} />
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-muted">
                      {team.registeredBy ? (team.registeredByName ? t("requestedBy", { name: team.registeredByName }) : "") : t("manual")}
                      {team.contactPhone ? ` · ${team.contactPhone}` : ""}
                    </span>
                  )}
                </span>
                {canEdit && (
                  <span className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => move(i, -1)}
                      disabled={pending || i === 0}
                      aria-label={t("moveUp", { team: team.displayName })}
                      className="grid size-9 place-items-center rounded-full border border-field text-base disabled:opacity-30"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => move(i, 1)}
                      disabled={pending || i === order.length - 1}
                      aria-label={t("moveDown", { team: team.displayName })}
                      className="grid size-9 place-items-center rounded-full border border-field text-base disabled:opacity-30"
                    >
                      ↓
                    </button>
                  </span>
                )}
              </div>
              {canEdit &&
                (confirmRemove === team.id ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span>{t("removeConfirm", { team: team.displayName })}</span>
                    <button type="button" onClick={() => remove(team)} disabled={pending} className="min-h-9 rounded-full bg-danger px-3 font-semibold text-card">
                      {t("remove")}
                    </button>
                    <button type="button" onClick={() => setConfirmRemove(null)} className="min-h-9 rounded-full px-3 font-semibold hover:bg-foreground/5">
                      {common("cancel")}
                    </button>
                  </div>
                ) : (
                  <div className="pl-14 text-sm font-semibold">
                    <button type="button" onClick={() => setConfirmRemove(team.id)} className="text-danger hover:underline" aria-label={`${t("remove")} ${team.displayName}`}>
                      {t("remove")}
                    </button>
                  </div>
                ))}
            </li>
          ))}
        </ol>
      )}
      {order.length > 0 && (
        <GuestTeamsNote hasGuest={order.some((team) => team.origin === "guest")} hasContacts={order.some((team) => !!team.origin && team.origin !== "manual")} />
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}

/**
 * Envoie, à l'ouverture de l'écran par l'organisation, les e-mails des joueurs promus pendant son absence
 * (place libérée par le retrait d'un joueur). Rendu seulement si l'envoi d'e-mails est configuré.
 */
export function WaitlistMailFlush({ drawId }: { drawId: string }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    flushWaitlistNotificationsAction(drawId).catch(() => undefined);
  }, [drawId]);
  return null;
}
