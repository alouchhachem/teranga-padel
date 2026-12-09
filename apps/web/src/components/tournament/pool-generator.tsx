"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import {
  POOL_METHODS,
  buildDrawGeneration,
  formatNumber,
  poolLabel,
  poolMatchCount,
  poolMethodLabel,
  poolName,
  poolWeight,
  randomSeed,
  shortTeamName,
  type ConsolationMode,
  type DrawKind,
  type PoolMethod,
} from "@tournois/core";
import type { DrawGeneration, RankedTeam } from "@tournois/supabase";
import { Link } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { clearDrawGenerationAction, generateDrawAction, swapPoolTeamsAction } from "@/lib/tournament-actions";
import { Switch } from "./controls";
import { InfoBox, bigPrimaryButton, card, outlineButton } from "./ui";

type PoolView = { key: string; name: string; teams: RankedTeam[] };

/** Génération des poules (maquette Poules-Generation) puis poules enregistrées, avec échange d'équipes. */
export function PoolGenerator({
  draw,
  teams,
  generation,
  canEdit,
  matchesHref,
  teamsHref,
}: {
  draw: { id: string; kind: DrawKind; poolCount: number; qualifiedCount: number; consolation: ConsolationMode };
  teams: RankedTeam[];
  generation: DrawGeneration;
  canEdit: boolean;
  matchesHref: string;
  teamsHref: string;
}) {
  const t = useTranslations("pools.generator");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const kind = draw.kind;
  const generated = generation.pools.length > 0;
  const [editing, setEditing] = useState(!generated);
  const [method, setMethod] = useState<PoolMethod>("serpentin");
  const [protect, setProtect] = useState(true);
  // Graine fixe au premier rendu (pas d'écart serveur / navigateur) ; « Relancer le tirage » la change.
  const [seed, setSeed] = useState(7);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const enough = teams.length >= draw.poolCount * 2;
  const preview = useMemo(
    () => (enough ? buildDrawGeneration(teams, { pools: draw.poolCount, qualified: draw.qualifiedCount, consolation: draw.consolation }, { method, protectSeeds: protect, seed }) : null),
    [teams, draw.poolCount, draw.qualifiedCount, draw.consolation, method, protect, seed, enough],
  );
  const byId = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const saved: PoolView[] = generation.pools.map((p) => ({
    key: p.id,
    name: poolLabel(i18n, p.position),
    teams: p.teamIds.map((id) => byId.get(id)).filter((t): t is RankedTeam => !!t),
  }));
  const placed = new Set(generation.pools.flatMap((p) => p.teamIds));
  const missing = teams.filter((t) => !placed.has(t.id));
  const heads = method === "serpentin" || protect;
  const poolMatches = preview ? poolMatchCount(preview.pools.map((p) => p.length)) : 0;
  const locked = generation.hasResults;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await fn();
        if (result.ok) {
          setMessage({ tone: "success", text: success });
          after?.();
        } else setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("failed") });
      } catch {
        setMessage({ tone: "error", text: errorText("errors.data.network") });
      }
    });

  const generate = () =>
    run(
      () => generateDrawAction(draw.id, { method, protectSeeds: protect, seed }),
      generated ? t("regenerated") : t("generated"),
      () => {
        setEditing(false);
        setConfirmRegen(false);
      },
    );

  const pick = (team: RankedTeam, poolKey: string) => {
    if (!canEdit || locked || editing) return;
    if (!selected) return setSelected(team.id);
    if (selected === team.id) return setSelected(null);
    const fromPool = saved.find((p) => p.teams.some((t) => t.id === selected));
    if (fromPool?.key === poolKey) return setSelected(team.id);
    const a = selected;
    setSelected(null);
    run(() => swapPoolTeamsAction(a, team.id), t("swapped", { a: byId.get(a)?.displayName ?? i18n.t("core.team.unnamed"), b: team.displayName }));
  };

  return (
    <div className="flex flex-col gap-3.5">
      {generated && !editing && (
        <>
          {locked ? (
            <InfoBox>{t("locked")}</InfoBox>
          ) : canEdit ? (
            <InfoBox>
              {selected ? t("selectedHint", { team: byId.get(selected)?.displayName ?? "" }) : t("swapHint")}
            </InfoBox>
          ) : null}
          {missing.length > 0 && (
            <div className="rounded-[18px] border border-warning-line bg-warning-surface px-4 py-3 text-sm">
              <strong>{t("missingTitle", { kind, count: missing.length })}</strong>{" "}
              {t("missingText", { list: missing.map((team) => team.displayName).join(", ") })}
            </div>
          )}
        </>
      )}

      {editing && canEdit && (
        <>
          <div role="radiogroup" aria-label={t("methodLabel")} className="flex flex-col gap-2">
            {POOL_METHODS.map((m) => {
              const on = method === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setMethod(m)}
                  className={`flex items-center gap-3 rounded-[18px] border-2 bg-card px-4 py-3.5 text-left transition focus-visible:outline-2 focus-visible:outline-accent ${on ? "border-accent" : "border-transparent"}`}
                >
                  <span className={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${on ? "border-accent" : "border-field"}`}>
                    {on && <span className="size-3 rounded-full bg-accent" />}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="font-semibold">{poolMethodLabel(i18n, m).name}</span>
                    <span className="text-[13px] text-muted">{poolMethodLabel(i18n, m).hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {method === "random" && (
            <div className="flex flex-col gap-2">
              <Switch
                checked={protect}
                onChange={setProtect}
                label={t("protectSeeds")}
                hint={t("protectSeedsHint", { count: draw.poolCount })}
              />
              <button type="button" onClick={() => setSeed(randomSeed())} className={outlineButton}>
                ↻ {t("redraw")}
              </button>
            </div>
          )}
        </>
      )}

      {editing && !enough ? (
        <p className={`${card} p-4 text-sm text-muted`}>
          {t("notEnough", { kind, needed: draw.poolCount * 2, pools: draw.poolCount, current: teams.length })}{" "}
          <Link href={teamsHref} className="font-semibold text-accent hover:underline">
            {t("addTeams", { kind })}
          </Link>
        </p>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-xl">{editing ? t("preview") : t("pools")}</h2>
            <span className="text-right text-[13px] text-muted">
              {editing ? (method === "serpentin" ? t("serpentinHint") : t("randomHint")) : t("matchesGenerated", { count: generation.matches.length })}
            </span>
          </div>
          <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {(editing && preview
              ? preview.pools.map((teamsOfPool, i) => ({ key: String(i), name: poolName(i18n, i), teams: teamsOfPool }))
              : saved
            ).map((pool) => {
              const w = poolWeight(pool.teams);
              return (
                <li key={pool.key} className={`${card} flex min-w-0 flex-col gap-1.5 p-3`}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-[17px]">{pool.name}</span>
                    <span className="text-[11px] text-muted">{t("weight", { weight: `${formatNumber(i18n.locale, w.total)}${w.complete ? "" : "+"}` })}</span>
                  </span>
                  {pool.teams.map((team) => {
                    const head = (editing ? heads : true) && team.ts <= draw.poolCount;
                    const isSelected = selected === team.id;
                    const swappable = !editing && canEdit && !locked;
                    const content = (
                      <>
                        <span
                          className={`min-w-[34px] shrink-0 rounded-lg py-0.5 text-center font-display text-[11px] ${head ? "bg-accent text-on-accent" : "bg-background text-foreground"}`}
                        >
                          {i18n.t("core.seedBadge", { rank: team.ts })}
                        </span>
                        <span className="truncate">{shortTeamName(i18n, team)}</span>
                      </>
                    );
                    return swappable ? (
                      <button
                        key={team.id}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={t(isSelected ? "teamInPoolSelected" : "teamInPool", { team: team.displayName, pool: pool.name })}
                        onClick={() => pick(team, pool.key)}
                        disabled={pending}
                        className={`-mx-1 flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-left text-[13px] transition hover:bg-foreground/5 ${isSelected ? "bg-glow ring-2 ring-accent" : ""}`}
                      >
                        {content}
                      </button>
                    ) : (
                      <span key={team.id} className="flex items-center gap-1.5 text-[13px]">
                        {content}
                      </span>
                    );
                  })}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}

      {editing && canEdit && enough && (
        <>
          {generated && !confirmRegen ? (
            <button type="button" onClick={() => setConfirmRegen(true)} disabled={pending} className={bigPrimaryButton}>
              {t("regenerate")}
            </button>
          ) : generated ? (
            <div className="flex flex-col gap-2 rounded-[14px] border border-danger bg-card p-3.5 text-sm">
              <span>{t("regenerateConfirm", { count: generation.matches.length })}</span>
              <span className="flex flex-wrap gap-2">
                <button type="button" onClick={generate} disabled={pending} aria-busy={pending} className="min-h-11 rounded-full bg-danger px-4 font-semibold text-card">
                  {pending ? common("busy") : t("regenerateYes")}
                </button>
                <button type="button" onClick={() => setConfirmRegen(false)} className="min-h-11 rounded-full px-4 font-semibold hover:bg-foreground/5">
                  {common("cancel")}
                </button>
              </span>
            </div>
          ) : (
            <button type="button" onClick={generate} disabled={pending} aria-busy={pending} className={bigPrimaryButton}>
              {pending ? t("generating") : t("generate")}
            </button>
          )}
          <span className="text-center text-xs text-muted">
            {t("willCreate", { pool: poolMatches, knockout: preview ? preview.matches.length - poolMatches : 0 })}
          </span>
          {generated && (
            <button type="button" onClick={() => { setEditing(false); setConfirmRegen(false); }} className="self-center text-sm font-semibold text-muted hover:underline">
              {t("keep")}
            </button>
          )}
        </>
      )}

      {generated && !editing && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link href={matchesHref} className={`${bigPrimaryButton} sm:w-auto sm:grow`}>
            {t("viewMatches", { count: generation.matches.length })}
          </Link>
          {canEdit && !locked && (
            <button type="button" onClick={() => { setEditing(true); setSelected(null); setMessage(null); }} className={`${outlineButton} h-14 sm:grow`}>
              {t("regenerateEllipsis")}
            </button>
          )}
        </div>
      )}
      {generated && !editing && canEdit && !locked && (
        confirmClear ? (
          <div className="flex flex-col gap-2 rounded-[14px] border border-danger bg-card p-3.5 text-sm">
            <span>{t("clearConfirm", { count: generation.matches.length })}</span>
            <span className="flex gap-2">
              <button
                type="button"
                onClick={() => run(() => clearDrawGenerationAction(draw.id), t("cleared"), () => { setConfirmClear(false); setEditing(true); })}
                disabled={pending}
                className="min-h-11 rounded-full bg-danger px-4 font-semibold text-card"
              >
                {common("delete")}
              </button>
              <button type="button" onClick={() => setConfirmClear(false)} className="min-h-11 rounded-full px-4 font-semibold hover:bg-foreground/5">
                {common("cancel")}
              </button>
            </span>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmClear(true)} className="self-start text-sm font-semibold text-danger hover:underline">
            {t("clear")}
          </button>
        )
      )}
    </div>
  );
}
