"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  calendarFileName,
  minutesToTime,
  myTeamSummaries,
  teamCalendar,
  type MyUpcomingMatch,
} from "@tournois/core";
import { getPublicTournament, type PublicTournamentData } from "@tournois/supabase";
import { ShareLink } from "@/components/share/share-link";
import { Link } from "@/i18n/navigation";
import { useCoreI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { ShareTargets } from "./public-tournament";
import { courtName, shortDay } from "./public-ui";

/**
 * « Mes matchs » (en tête de la page) : pour chaque équipe inscrite par le visiteur connecté, son match en
 * cours, ses prochains matchs (heure, terrain, adversaire), son parcours et « Ajouter à mon agenda » (fichier
 * .ics relu à chaque téléchargement : les horaires déplacés sont à jour).
 */
export function MyMatches({ data, today, slug, shareUrl, share }: { data: PublicTournamentData; today: string; slug: string; shareUrl: string; share: ShareTargets }) {
  const t = useTranslations("publicPage.mine");
  const i18n = useCoreI18n();
  const [calendar, setCalendar] = useState<"busy" | "ready" | "empty" | "failed" | null>(null);
  const teams = myTeamSummaries(i18n, data.board, data.userId, today);
  if (!teams.length) return null;

  const when = (m: MyUpcomingMatch["match"]) => {
    if (m.day === null || m.start === null) return t("notScheduled");
    const time = minutesToTime(m.start);
    return m.day === today ? time : `${shortDay(i18n.locale, m.day)} · ${time}`;
  };

  const download = async () => {
    setCalendar("busy");
    try {
      // Données relues au moment du téléchargement : le fichier suit le planning du moment.
      const fresh = await getPublicTournament(createClient(), slug);
      const source = fresh.status === "ok" ? fresh.data : data;
      const mine = source.board.teams.filter((x) => x.registeredBy === source.userId).map((x) => x.id);
      const hasMatches = source.board.matches.some((m) => m.courtId && m.day !== null && (mine.includes(m.teamA ?? "") || mine.includes(m.teamB ?? "")));
      if (!hasMatches) {
        setCalendar("empty");
        return;
      }
      const ics = teamCalendar(i18n, source.board, mine, { url: shareUrl, venue: source.venue, city: source.city, now: new Date() });
      const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = calendarFileName(source.board.tournament.name);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCalendar("ready");
    } catch {
      setCalendar("failed");
    }
  };

  return (
    <section aria-labelledby="mes-matchs" className="flex flex-col gap-3 rounded-[20px] border-2 border-accent bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="mes-matchs" className="font-display text-xl">
          {t("title")}
        </h2>
        {data.board.tournament.playerScoreEntry && (
          <Link href="/mon-espace/mes-matchs" className="text-[13px] font-semibold text-accent hover:underline">
            {t("validate")} →
          </Link>
        )}
      </div>
      {teams.map((s) => (
        <div key={s.team.id} className="flex flex-col gap-2.5">
          <span className="text-sm font-semibold">{t("team", { team: s.teamName, draw: s.drawName })}</span>
          {s.champion && <span className="rounded-xl bg-accent px-3 py-2 font-display text-on-accent">🏆 {t("champion")}</span>}
          {[...(s.live ? [s.live] : []), ...s.upcoming].map((u) => (
            <div key={u.match.id} className={`flex items-center gap-3 rounded-[14px] px-3 py-2.5 ${u.match.status === "in_progress" ? "bg-live/10" : "bg-background"}`}>
              <span className="w-[76px] shrink-0 font-display text-[15px] leading-tight">
                {u.match.status === "in_progress" ? <span className="text-live">●</span> : when(u.match)}
              </span>
              <span className="flex min-w-0 flex-col text-sm">
                <strong className={`truncate ${u.opponentKnown ? "" : "font-normal text-muted"}`}>{t("versus", { team: u.opponent })}</strong>
                <span className="truncate text-xs text-muted">{[courtName(data.board, u.match), u.stage].filter(Boolean).join(" · ")}</span>
              </span>
            </div>
          ))}
          {!s.live && s.upcoming.length === 0 && !s.champion && <span className="text-sm text-muted">{t("none")}</span>}
          {s.journey.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted">{t("journey")}</span>
              <ol className="flex flex-wrap gap-1.5">
                {s.journey.map((step, i) => (
                  <li key={i} className={`flex flex-col rounded-xl px-3 py-1.5 text-xs ${step.done ? "bg-glow" : "border border-dashed border-field"}`}>
                    <strong>{step.label}</strong>
                    <span className="text-muted">{step.detail}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {(() => {
            const palmares = share.palmares(s.team.drawId);
            return s.champion && palmares ? <ShareLink href={palmares.href} label={palmares.label} className="self-start" /> : null;
          })()}
        </div>
      ))}
      <div className="flex flex-col gap-1.5 border-t border-line-subtle pt-3 sm:flex-row sm:items-center sm:gap-3">
        <button
          type="button"
          onClick={download}
          disabled={calendar === "busy"}
          className="min-h-11 shrink-0 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent transition hover:brightness-110 disabled:opacity-60"
        >
          {t("calendar")}
        </button>
        <span className="text-xs text-muted" role="status">
          {calendar === "ready" ? t("calendarReady") : calendar === "empty" ? t("calendarEmpty") : calendar === "failed" ? t("calendarFailed") : t("calendarHint")}
        </span>
      </div>
    </section>
  );
}
