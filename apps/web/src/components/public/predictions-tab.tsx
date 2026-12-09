"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import {
  boardTeamName,
  cleanPicks,
  isPredictionComplete,
  leaderboardPreview,
  minutesToTime,
  pickCount,
  pickOutcome,
  predictedChampion,
  predictionBracket,
  predictionClosesAt,
  predictionOptions,
  predictionPoints,
  predictionRounds,
  scorePrediction,
  setPick,
  type DrawPhase,
  type PickStatus,
  type Picks,
  type PredictionMatch,
} from "@tournois/core";
import { getPredictions, savePrediction, type DrawPredictions, type LeaderboardRow, type PredictionsData, type PublicTournamentData } from "@tournois/supabase";
import { Link } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { shortDay } from "./public-ui";

/*
 * Onglet « Pronostics » de la page publique (maquettes Prono-Choix et Prono-Classement) : état (ouverture,
 * clôture, barème, lot), choix tour par tour (compte requis), « Ma place » et « Mes choix » avec leur
 * statut, classement public. La base vérifie l'ouverture, la clôture et la cohérence à l'enregistrement.
 */

type Props = {
  data: PublicTournamentData;
  slug: string;
  today: string;
  onUpdate: (predictions: PredictionsData) => void;
};

export function PredictionsTab({ data, slug, today, onUpdate }: Props) {
  const t = useTranslations("predictions");
  const pred = data.predictions;
  const [drawId, setDrawId] = useState<string | null>(null);
  const draw = pred.draws.find((d) => d.drawId === drawId) ?? pred.draws[0];
  if (!draw) return <p className="rounded-[20px] bg-card p-5 text-muted">{t("noDraws")}</p>;
  return (
    <div className="flex flex-col gap-4">
      {pred.draws.length > 1 && (
        <div role="tablist" aria-label={t("drawsLabel")} className="flex flex-wrap gap-2">
          {pred.draws.map((d) => {
            const on = d.drawId === draw.drawId;
            return (
              <button
                key={d.drawId}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setDrawId(d.drawId)}
                className={`h-10 rounded-full px-4 text-sm font-semibold transition ${on ? "bg-accent text-on-accent" : "border border-field bg-card hover:bg-foreground/5"}`}
              >
                {d.name}
              </button>
            );
          })}
        </div>
      )}
      <DrawPanel key={draw.drawId} data={data} draw={draw} prize={pred.prize} slug={slug} today={today} onUpdate={onUpdate} />
    </div>
  );
}

function DrawPanel({ data, draw, prize, slug, today, onUpdate }: Omit<Props, "data"> & { data: PublicTournamentData; draw: DrawPredictions; prize: string }) {
  const t = useTranslations("predictions");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const { board } = data;
  const bracket = useMemo(() => predictionBracket(board.matches, draw.drawId), [board.matches, draw.drawId]);
  const rounds = useMemo(() => predictionRounds(bracket), [bracket]);
  const saved = draw.mine?.picks ?? null;
  const savedValid = !!saved && isPredictionComplete(bracket, saved);
  const open = draw.state === "open";
  const [editing, setEditing] = useState(open && !savedValid);
  const [picks, setPicks] = useState<Picks>(() => (saved ? cleanPicks(bracket, saved) : {}));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const signedIn = !!data.userId;
  const closesAt = predictionClosesAt(bracket);
  const closesText = closesAt ? (closesAt.day === today ? t("today", { time: minutesToTime(closesAt.start) }) : t("onDay", { day: shortDay(i18n.locale, closesAt.day), time: minutesToTime(closesAt.start) })) : null;
  const total = bracket.length;
  const count = pickCount(bracket, picks);
  const complete = isPredictionComplete(bracket, picks);
  const champion = predictedChampion(bracket, picks);
  const name = (id: string | null) => (id ? boardTeamName(i18n, board, id) : "…");
  const nextPath = `/t/${slug}?onglet=pronostics`;
  const signInQuery = `?${new URLSearchParams({ suivant: nextPath })}`;

  const save = async () => {
    if (!complete || pending) return;
    setPending(true);
    setMessage(null);
    const supabase = createClient();
    try {
      await savePrediction(supabase, draw.drawId, picks);
      onUpdate(await getPredictions(supabase, slug));
      setEditing(false);
      setMessage({ tone: "ok", text: closesText ? t("savedUntil", { time: closesText }) : t("saved") });
    } catch (error) {
      setMessage({ tone: "error", text: errorText(error instanceof Error ? error.message : "predictions.saveFailed") });
      // État relu : une clôture entre-temps passe l'onglet en lecture seule.
      getPredictions(supabase, slug).then(onUpdate, () => {});
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <StateCard draw={draw} rounds={rounds.map((r) => r.phase)} closesText={closesText} closesPhase={closesAt?.phase ?? null} />
      {prize && <p className="rounded-[16px] bg-glow px-4 py-3 text-sm font-semibold">🎁 {t("prize", { prize })}</p>}

      {open && !signedIn && (
        <div className="flex flex-col gap-2 rounded-[18px] border-2 border-accent bg-card p-4 sm:flex-row sm:items-center sm:gap-4">
          <span className="flex grow flex-col">
            <span className="font-semibold">{t("signInTitle")}</span>
            <span className="text-[13px] text-muted">{t("signInText")}</span>
          </span>
          <span className="flex shrink-0 gap-2">
            <Link href={`/connexion${signInQuery}`} className="flex h-11 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-on-accent hover:brightness-110">
              {i18n.t("common.signIn")}
            </Link>
            <Link href={`/inscription${signInQuery}`} className="flex h-11 items-center justify-center rounded-full border border-field px-5 text-sm font-semibold hover:bg-foreground/5">
              {i18n.t("common.signUp")}
            </Link>
          </span>
        </div>
      )}

      {open && signedIn && editing ? (
        <section aria-label={t("myTitle")} className="flex flex-col gap-3">
          {saved && !savedValid && (
            <p role="status" className="rounded-[14px] border border-warning-line bg-warning-surface px-3 py-2 text-sm text-warning">
              {t("changed")}
            </p>
          )}
          <p className="text-[13px] text-muted">{t("completeHint")}</p>
          {rounds.map((round) => (
            <div key={round.phase} className="flex flex-col gap-2">
              <h3 className="font-display text-[15px]">{i18n.t(`core.phases.${round.phase}`)}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {round.matches.map((p) => (
                  <PickCard key={p.match.id} bracket={bracket} p={p} picks={picks} name={name} onPick={(team) => setPicks((x) => setPick(bracket, x, p.match.id, team))} />
                ))}
              </div>
            </div>
          ))}
          <div className="flex items-center gap-3 rounded-[16px] bg-glow px-4 py-3">
            <span aria-hidden className="text-2xl">
              🏆
            </span>
            <span className="flex flex-col">
              <span className="text-xs text-muted">{t("myChampion")}</span>
              <span className="font-display text-lg">{champion ? name(champion) : "—"}</span>
            </span>
          </div>
          <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-1.5 border-t border-line-subtle bg-background px-4 pt-3 pb-4 sm:mx-0 sm:rounded-[18px] sm:border sm:px-4">
            {message && (
              <p role={message.tone === "error" ? "alert" : "status"} className={`text-center text-[13px] font-semibold ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
                {message.text}
              </p>
            )}
            <button
              type="button"
              onClick={save}
              disabled={!complete || pending}
              className="h-[54px] rounded-full bg-accent font-display text-[15px] tracking-[1px] text-on-accent uppercase transition hover:brightness-110 disabled:bg-foreground/20 disabled:text-background"
            >
              {pending ? t("saving") : t("validate", { count, total })}
            </button>
            {savedValid && (
              <button
                type="button"
                onClick={() => {
                  setPicks(cleanPicks(bracket, saved));
                  setEditing(false);
                  setMessage(null);
                }}
                className="text-center text-[13px] font-semibold text-muted hover:underline"
              >
                {t("cancelEdit")}
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          {savedValid && saved && (
            <MyPrediction bracket={bracket} picks={saved} draw={draw} name={name} />
          )}
          {message?.tone === "ok" && (
            <p role="status" className="text-center text-[13px] font-semibold text-accent">
              ✓ {message.text}
            </p>
          )}
          {open && signedIn && savedValid && (
            <button type="button" onClick={() => setEditing(true)} className="h-12 rounded-full border border-field bg-card font-semibold hover:bg-foreground/5 sm:max-w-xs">
              {t("edit")}
            </button>
          )}
          {draw.state === "closed" && signedIn && !saved && <p className="text-sm text-muted">{t("notPlayed")}</p>}
        </>
      )}

      <Leaderboard draw={draw} />
    </div>
  );
}

/** En-tête sombre : clôture (ou attente / clos) à gauche, barème à droite. */
function StateCard({ draw, rounds, closesText, closesPhase }: { draw: DrawPredictions; rounds: DrawPhase[]; closesText: string | null; closesPhase: DrawPhase | null }) {
  const t = useTranslations("predictions");
  return (
    <div className="flex flex-col gap-3 rounded-[18px] bg-foreground p-4 text-background sm:flex-row sm:items-center sm:justify-between">
      <span className="flex flex-col">
        {draw.state === "open" ? (
          <>
            <span className="text-xs opacity-75">{closesPhase ? t("closesFirst", { phase: closesPhase }) : t("closesUnplanned")}</span>
            <span className="font-display text-xl text-glow">{closesText ?? t("notPlanned")}</span>
          </>
        ) : (
          <>
            <span className="font-display text-xl">{draw.state === "closed" ? t("closedTitle") : t("waitingTitle")}</span>
            <span className="text-xs opacity-75">{draw.state === "closed" ? t("closedText") : t("waitingText")}</span>
          </>
        )}
        <span className="pt-1 text-xs opacity-75">
          {draw.name} · {t("participants", { count: draw.participants })}
        </span>
      </span>
      <span className="text-[13px] sm:max-w-[45%] sm:text-right">{rounds.map((phase) => t("phasePoints", { phase, points: predictionPoints(phase) })).join(" · ")}</span>
    </div>
  );
}

/** Un match à pronostiquer : ses deux équipes (réelles ou issues de ses choix précédents). */
function PickCard({
  bracket,
  p,
  picks,
  name,
  onPick,
}: {
  bracket: PredictionMatch[];
  p: PredictionMatch;
  picks: Picks;
  name: (id: string | null) => string;
  onPick: (team: string) => void;
}) {
  const t = useTranslations("predictions");
  const options = predictionOptions(bracket, picks, p.match.id);
  const label = t("pickLabel", { phase: p.match.phase, slot: p.match.slot });
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1 rounded-[14px] bg-card p-2">
      <span className="pl-1 text-[11px] font-semibold text-muted">{label}</span>
      {options.map((team, i) => {
        const on = !!team && picks[p.match.id] === team;
        return (
          <button
            key={i}
            type="button"
            disabled={!team}
            aria-pressed={on}
            aria-label={team ? t("choose", { team: name(team), match: label }) : t("unknownTeam")}
            onClick={() => team && onPick(team)}
            className={`flex h-10 items-center justify-between gap-2 rounded-[10px] border px-3 text-left text-sm font-semibold transition ${
              on ? "border-accent bg-accent text-on-accent" : team ? "border-line-subtle hover:bg-foreground/5" : "border-dashed border-line-subtle text-muted"
            }`}
          >
            <span className="truncate">{team ? name(team) : "…"}</span>
            {on && <span aria-hidden>✓</span>}
          </button>
        );
      })}
    </div>
  );
}

const STATUS_CLASS: Record<PickStatus, string> = { won: "text-accent", lost: "text-danger", live: "text-warning", upcoming: "text-muted" };

/** « Ma place » et « Mes choix » (✓ / ✗ / en cours / à venir). */
function MyPrediction({
  bracket,
  picks,
  draw,
  name,
}: {
  bracket: PredictionMatch[];
  picks: Picks;
  draw: DrawPredictions;
  name: (id: string | null) => string;
}) {
  const t = useTranslations("predictions");
  const score = scorePrediction(bracket, picks);
  const me = draw.leaderboard.find((r) => r.me);
  const champion =
    score.championAlive === true ? t("championAlive") : score.championAlive === false ? t("championOut") : score.championOk ? t("championOk") : t("championMissed");
  return (
    <>
      <div className="flex items-center gap-4 rounded-[18px] bg-foreground p-4 text-background">
        {me && (
          <span className="font-display text-[44px] leading-none text-glow">{t("rank", { rank: me.rank })}</span>
        )}
        <span className="flex flex-col">
          {me && <span className="font-semibold">{t("placeOf", { count: draw.participants })}</span>}
          <span className="text-[13px] opacity-75">
            {score.decided > 0 ? t("summary", { points: score.points, won: score.won, decided: score.decided }) : t("points", { points: score.points })} · {champion}
          </span>
        </span>
      </div>
      <div className="flex flex-col rounded-[18px] bg-card px-4 py-2.5">
        <h3 className="pb-1 font-display text-[15px]">{t("myPicks")}</h3>
        {bracket.map((p) => {
          const outcome = pickOutcome(bracket, picks, p.match.id);
          return (
            <span key={p.match.id} className="flex items-center justify-between gap-3 border-b border-line-subtle py-1.5 text-sm last:border-0">
              <span className="min-w-0 truncate">
                <span className="text-muted">{t("pickLabel", { phase: p.match.phase, slot: p.match.slot })} · </span>
                <strong>{name(picks[p.match.id] ?? null)}</strong>
              </span>
              <span className={`shrink-0 font-semibold ${STATUS_CLASS[outcome.status]}`} title={t("statusLabel", { status: outcome.status })}>
                {outcome.status === "won" ? "✓ " : outcome.status === "lost" ? "✗ " : ""}
                {t("status", { status: outcome.status, points: outcome.points })}
              </span>
            </span>
          );
        })}
      </div>
    </>
  );
}

/** Classement public : les premiers, sa propre ligne mise en avant, « Voir tout ». */
function Leaderboard({ draw }: { draw: DrawPredictions }) {
  const t = useTranslations("predictions");
  const [all, setAll] = useState(false);
  const rows = all ? draw.leaderboard : leaderboardPreview(draw.leaderboard);
  return (
    <section className="overflow-hidden rounded-[18px] bg-card" aria-label={t("leaderboard")}>
      <h3 className="px-4 pt-3 pb-1 font-display text-[15px]">{t("leaderboard")}</h3>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted">{t("emptyLeaderboard")}</p>
      ) : (
        <ol>
          {rows.map((r: LeaderboardRow) => (
            <li key={r.rank} className={`flex items-center gap-3 border-b border-line-subtle px-4 py-2.5 last:border-0 ${r.me ? "bg-glow" : ""}`} aria-current={r.me ? "true" : undefined}>
              <span className={`w-7 font-display ${r.rank <= 3 ? "text-accent" : ""}`}>{r.rank}</span>
              <span className="grow truncate font-semibold">{r.me ? t("you", { name: r.name }) : r.name}</span>
              <span className="font-display">{t("points", { points: r.points })}</span>
            </li>
          ))}
        </ol>
      )}
      {draw.leaderboard.length > rows.length || all ? (
        <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="block w-full px-4 py-2.5 text-left text-sm font-semibold text-accent hover:underline">
          {all ? t("seeLess") : t("seeAll", { count: draw.participants })}
        </button>
      ) : null}
      <p className="px-4 pb-3 text-xs text-muted">{t("tieRule")}</p>
    </section>
  );
}
