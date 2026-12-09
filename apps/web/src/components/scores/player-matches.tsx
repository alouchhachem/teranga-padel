"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { SPORTS, formatDateLong, formatScore, knockoutMatchLabel, minutesToTime, poolLabel } from "@tournois/core";
import type { PlayerMatch } from "@tournois/supabase";
import { useRouter } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { reportMatchScoreAction, respondMatchScoreAction } from "@/lib/match-actions";
import { card, outlineButton, primaryPill } from "@/components/tournament/ui";
import { ShareLink, shareHref } from "@/components/share/share-link";
import { ScoreForm } from "./score-form";

/**
 * « Mes matchs à valider » (version minimale avant la page joueur du lot 6) : matchs des équipes inscrites
 * par le compte ; saisie du score si l'organisateur l'a permis, confirmation ou contestation du score adverse.
 */
export function PlayerMatches({ matches }: { matches: PlayerMatch[] }) {
  const t = useTranslations("playerMatches");
  const toValidate = matches.filter((m) => m.report && m.report.teamId !== m.myTeam && m.report.status === "pending");
  const rest = matches.filter((m) => !toValidate.includes(m));
  if (!matches.length) return <p className={`${card} p-4 text-sm text-muted`}>{t("empty")}</p>;
  return (
    <div className="flex flex-col gap-4">
      {toValidate.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="font-display text-xl">{t("toValidate", { count: toValidate.length })}</h2>
          {toValidate.map((m) => (
            <PlayerMatchCard key={m.matchId} match={m} />
          ))}
        </section>
      )}
      <section className="flex flex-col gap-2.5">
        <h2 className="font-display text-xl">{t("all")}</h2>
        {rest.map((m) => (
          <PlayerMatchCard key={m.matchId} match={m} />
        ))}
      </section>
    </div>
  );
}

function PlayerMatchCard({ match: m }: { match: PlayerMatch }) {
  const t = useTranslations("playerMatches");
  const tShare = useTranslations("share");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [entering, setEntering] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const stage = m.poolPosition ? poolLabel(i18n, m.poolPosition) : knockoutMatchLabel(i18n, m.phase, m.slot, m.bracket);
  const mine = m.myTeam === m.teamA ? "a" : "b";
  const opponentReport = m.report && m.report.teamId !== m.myTeam;
  const when = m.day && m.start !== null ? `${formatDateLong(i18n.locale, m.day)} · ${minutesToTime(m.start)}${m.court ? ` · ${m.court}` : ""}` : t("notScheduled");
  const canReport = m.tournament.playerScoreEntry && m.status !== "finished" && !(opponentReport && m.report?.status === "pending");
  const respond = (accept: boolean) =>
    startTransition(async () => {
      const result = await respondMatchScoreAction(m.matchId, accept);
      setMessage(result.ok ? { ok: true, text: accept ? t("confirmed") : t("disputed") } : { ok: false, text: errorText(result.error) });
      if (result.ok) router.refresh();
    });

  return (
    <article className={`${card} flex flex-col gap-2 p-4`}>
      <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">
        {m.tournament.name} · {m.draw.name} · {stage}
      </span>
      <span className="text-[13px] text-muted">{when}</span>
      <span className="flex flex-col">
        <span className={`font-semibold ${mine === "a" ? "text-accent" : ""}`}>{m.teamAName}</span>
        <span className={`font-semibold ${mine === "b" ? "text-accent" : ""}`}>{m.teamBName}</span>
      </span>
      {m.status === "finished" && (
        <span className="font-display text-lg">{m.finish === "walkover" ? t("walkover") : formatScore(i18n, m.score, m.tournament.sport)}</span>
      )}
      {m.status === "finished" && <ShareLink className="self-start" href={shareHref(m.tournament.id, { match: m.matchId }, "/mon-espace/mes-matchs")} label={tShare("openResult")} />}
      {m.report && m.status !== "finished" && (
        <div className="flex flex-col gap-2 rounded-[14px] border border-warning-line bg-warning-surface p-3 text-sm">
          <span className="font-semibold text-warning">
            {opponentReport
              ? t(m.report.status === "disputed" ? "opponentDisputed" : "opponentProposed")
              : t(m.report.status === "disputed" ? "mineDisputed" : "minePending")}
          </span>
          <span className="font-display text-lg">
            {m.report.finish === "walkover"
              ? t("walkoverOf", { team: m.report.winner === m.teamA ? m.teamBName : m.teamAName })
              : formatScore(i18n, m.report.score, m.tournament.sport)}
          </span>
          {opponentReport && m.report.status === "pending" && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} onClick={() => respond(true)} className={primaryPill}>
                {t("confirm")}
              </button>
              <button type="button" disabled={pending} onClick={() => respond(false)} className={outlineButton}>
                {t("dispute")}
              </button>
            </div>
          )}
        </div>
      )}
      {!m.tournament.playerScoreEntry && m.status !== "finished" && <span className="text-[13px] text-muted">{t("optionOff")}</span>}
      {canReport && m.format && !entering && (
        <button type="button" className={`${outlineButton} self-start`} onClick={() => setEntering(true)}>
          {m.report && !opponentReport ? t("edit") : t("enter")}
        </button>
      )}
      {entering && m.format && (
        <ScoreForm
          format={m.format}
          sport={m.tournament.sport}
          knockout={m.phase !== "poules"}
          allowsDraw={SPORTS[m.tournament.sport].allowsDraw}
          teamA={{ id: m.teamA, name: m.teamAName }}
          teamB={{ id: m.teamB, name: m.teamBName }}
          submitLabel={t("send")}
          note={t("sendNote")}
          onSubmit={async (input) => {
            const result = await reportMatchScoreAction(m.matchId, input);
            if (result.ok) {
              setEntering(false);
              setMessage({ ok: true, text: t("sent") });
              router.refresh();
            }
            return result;
          }}
        />
      )}
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-accent" : "text-danger"}`}>
          {message.text}
        </p>
      )}
    </article>
  );
}
