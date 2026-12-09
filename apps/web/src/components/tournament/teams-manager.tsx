"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  emptyTeamForm,
  formatMoney,
  formatNumber,
  teamFormFrom,
  teamFormLabels,
  teamFormReady,
  teamFormWeight,
  teamSchema,
  validateFields,
  type Currency,
  type DrawKind,
  type PaymentStatus,
  type TeamContact,
  type TeamFormValues,
} from "@tournois/core";
import type { RankedTeam } from "@tournois/supabase";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { addWaitlistTeamAction, deleteTeamAction, saveTeamAction, setTeamsPublicAction } from "@/lib/tournament-actions";
import { StatusPill } from "@/components/payments/status-pill";
import { Switch } from "./controls";
import { ContactLine, OriginBadge } from "./team-origin";
import { FieldError, bigPrimaryButton, card, smallFieldClass } from "./ui";

/** Saisie des équipes d'un tableau (maquette Equipes-Saisie), selon le type : simple, double ou équipe. */
export function TeamsManager({
  draw,
  teams,
  canEdit,
  tournamentPublished,
  payments,
  contacts,
}: {
  /** reservedTeams : places réservées (sorties de la liste d'attente, à valider) */
  draw: { id: string; kind: DrawKind; teamCount: number; teamsPublic: boolean; reservedTeams?: number };
  teams: RankedTeam[];
  canEdit: boolean;
  tournamentPublished: boolean;
  /** Statut de paiement par équipe (organisation seulement, tableau payant) */
  payments?: { currency: Currency; byTeam: Record<string, { status: PaymentStatus; paid: number }> };
  /** Origine et contact par équipe (organisateur et co-organisateurs seulement) */
  contacts?: Record<string, TeamContact>;
}) {
  const t = useTranslations("teams.manager");
  const pt = useTranslations("payments");
  const wt = useTranslations("waitlist.manager");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const NETWORK = errorText("errors.data.network");
  const kind = draw.kind;
  const labels = teamFormLabels(i18n, kind);
  const [form, setForm] = useState<TeamFormValues>(() => emptyTeamForm(kind));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [teamsPublic, setTeamsPublic] = useState(draw.teamsPublic);
  const [pending, startTransition] = useTransition();

  // Tableau complet : la saisie ajoute l'équipe à la fin de la liste d'attente.
  const full = teams.length + (draw.reservedTeams ?? 0) >= draw.teamCount && !editingId;
  const weight = teamFormWeight(i18n, kind, form);
  const ready = teamFormReady(kind, form);

  const reset = () => {
    setForm(emptyTeamForm(kind));
    setEditingId(null);
    setShowRoster(false);
    setErrors({});
  };

  const submit = () => {
    setMessage(null);
    const check = validateFields(teamSchema(kind), form);
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = full ? await addWaitlistTeamAction(draw.id, form) : await saveTeamAction(draw.id, editingId, form);
        if (result.ok) {
          setMessage({ tone: "success", text: full ? wt("added", { kind }) : editingId ? t("updated", { kind }) : t("added", { kind }) });
          reset();
        } else {
          if (result.fieldErrors) setErrors(result.fieldErrors);
          setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("checkFields") });
        }
      } catch {
        setMessage({ tone: "error", text: NETWORK });
      }
    });
  };

  const edit = (team: RankedTeam) => {
    setEditingId(team.id);
    setForm(teamFormFrom(kind, team));
    setShowRoster(kind === "team" && team.players.length > 0);
    setErrors({});
    setMessage(null);
    document.getElementById("formulaire-equipe")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const remove = (teamId: string) =>
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await deleteTeamAction(teamId, draw.id);
        if (result.ok) {
          setConfirmDelete(null);
          if (editingId === teamId) reset();
          setMessage({ tone: "success", text: t("deleted", { kind }) });
        } else setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("deleteFailed") });
      } catch {
        setMessage({ tone: "error", text: NETWORK });
      }
    });

  const togglePublic = (value: boolean) => {
    setTeamsPublic(value);
    startTransition(async () => {
      try {
        const result = await setTeamsPublicAction(draw.id, value);
        if (!result.ok) {
          setTeamsPublic(!value);
          setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("updateFailed") });
        }
      } catch {
        setTeamsPublic(!value);
        setMessage({ tone: "error", text: NETWORK });
      }
    });
  };

  const setPlayer = (index: number, patch: Partial<{ name: string; seed: string }>) =>
    setForm((f) => ({ ...f, players: f.players.map((p, i) => (i === index ? { ...p, ...patch } : p)) }));

  const publicHint = teamsPublic ? t("publicHint", { kind, published: tournamentPublished ? "yes" : "no" }) : t("hiddenHint");

  return (
    <div className="flex flex-col gap-3.5">
      <Switch checked={teamsPublic} onChange={togglePublic} label={t("publicLabel")} hint={publicHint} disabled={!canEdit} />

      {canEdit && (
        <div id="formulaire-equipe" className={`${card} flex scroll-mt-6 flex-col gap-2.5 p-4`}>
          <span className="font-display text-lg">{editingId ? t("editTitle", { kind }) : labels.title}</span>
          {full && (
            <p className="rounded-xl border border-warning-line bg-warning-surface px-3 py-2 text-sm text-warning">
              {wt("fullHint")}
            </p>
          )}
          <>
              {kind === "team" ? (
                <>
                  <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2 text-[13px] font-semibold text-muted">
                    <span>{t("teamName")}</span>
                    <span>
                      {t("seed")} <span className="font-normal">{t("optionalShort")}</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      aria-label={t("teamName")}
                      aria-invalid={!!errors.name || undefined}
                      placeholder={t("teamNamePlaceholder")}
                      className={smallFieldClass}
                    />
                    <SeedInput value={form.seed} onChange={(seed) => setForm({ ...form, seed })} label={t("teamSeed")} error={!!errors.seed} />
                  </div>
                  <FieldError message={errors.name ?? errors.seed} />
                  {showRoster ? (
                    <div className="flex flex-col gap-2">
                      <span className="text-[13px] font-semibold text-muted">{t("roster")}</span>
                      {form.players.map((p, i) => (
                        <div key={i} className="flex gap-2">
                          <input
                            value={p.name}
                            onChange={(e) => setPlayer(i, { name: e.target.value })}
                            aria-label={labels.playerLabel(i)}
                            placeholder={t("playerPlaceholder")}
                            className={smallFieldClass}
                          />
                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, players: f.players.filter((_, j) => j !== i) }))}
                            aria-label={t("removePlayer", { number: i + 1 })}
                            className="w-11 shrink-0 rounded-xl text-lg text-muted hover:text-danger"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, players: [...f.players, { name: "", seed: "" }] }))}
                        className="h-11 rounded-xl border-2 border-dashed border-field text-sm font-semibold text-accent"
                      >
                        + {t("addPlayer")}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowRoster(true);
                        if (!form.players.length) setForm((f) => ({ ...f, players: [{ name: "", seed: "" }] }));
                      }}
                      className="self-start text-sm font-semibold text-accent hover:underline"
                    >
                      + {t("addPlayers")}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2 text-[13px] font-semibold text-muted">
                    <span>{labels.playerLabel(0)}</span>
                    <span>
                      {t("seed")} <span className="font-normal">{t("optionalShort")}</span>
                    </span>
                  </div>
                  {form.players.map((p, i) => (
                    <div key={i} className="flex flex-col gap-1">
                      <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
                        <input
                          value={p.name}
                          onChange={(e) => setPlayer(i, { name: e.target.value })}
                          aria-label={labels.playerLabel(i)}
                          aria-invalid={!!errors[`players.${i}.name`] || undefined}
                          placeholder={t("playerPlaceholder")}
                          className={smallFieldClass}
                        />
                        <SeedInput value={p.seed} onChange={(seed) => setPlayer(i, { seed })} label={t("playerSeed", { number: i + 1 })} error={!!errors[`players.${i}.seed`]} />
                      </div>
                      <FieldError message={errors[`players.${i}.name`] ?? errors[`players.${i}.seed`]} />
                    </div>
                  ))}
                </>
              )}
              <div className="flex items-center justify-between gap-3 rounded-xl bg-glow px-3 py-2.5">
                <span className="text-[13px] font-semibold">{weight.title}</span>
                <span className="font-display text-lg text-accent">{weight.label}</span>
              </div>
              <button type="button" onClick={submit} disabled={pending || !ready} aria-busy={pending} className={`${bigPrimaryButton} h-[52px]`}>
                {pending ? common("busy") : full ? wt("add") : editingId ? labels.save : labels.add}
              </button>
              {editingId && (
                <button type="button" onClick={reset} className="text-sm font-semibold text-muted hover:underline">
                  {t("cancelEdit")}
                </button>
              )}
              <span className="text-xs text-muted">
                {kind === "team" ? t("seedHelpTeam") : t("seedHelpPlayers", { example: formatNumber(i18n.locale, 1250) })}
              </span>
          </>
        </div>
      )}

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}

      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-xl">{t("rankedTitle", { kind })}</h2>
        <span className="text-right text-[13px] text-muted">{t("seedLegend")}</span>
      </div>
      {teams.length === 0 ? (
        <p className={`${card} p-4 text-sm text-muted`}>{t("empty", { kind })}</p>
      ) : (
        <ul className={card}>
          {teams.map((team, i) => (
            <li key={team.id} className={`flex flex-col gap-2 px-3.5 py-3 ${i < teams.length - 1 ? "border-b border-line-subtle" : ""} ${editingId === team.id ? "bg-glow/50" : ""}`}>
              <div className="flex items-center gap-3">
                <span className="min-w-11 shrink-0 rounded-[10px] bg-accent px-1 py-1 text-center font-display text-sm text-on-accent">{i18n.t("core.seedBadge", { rank: team.ts })}</span>
                <span className="flex min-w-0 grow flex-col gap-0.5 text-sm">
                  {kind === "team" ? (
                    <>
                      <span>
                        <strong>{team.name}</strong> <span className="text-muted">· {team.seed === null ? t("noSeed") : t("seedValue", { seed: formatNumber(i18n.locale, team.seed) })}</span>
                      </span>
                      {team.players.length > 0 && <span className="truncate text-xs text-muted">{team.players.map((p) => p.fullName).join(", ")}</span>}
                    </>
                  ) : (
                    <>
                      {team.name && <strong className="truncate">{team.name}</strong>}
                      {team.players.map((p) => (
                        <span key={p.id} className="truncate">
                          {team.name ? p.fullName : <strong>{p.fullName}</strong>} <span className="text-muted">· {p.seed === null ? t("noSeed") : formatNumber(i18n.locale, p.seed)}</span>
                        </span>
                      ))}
                    </>
                  )}
                  {contacts?.[team.id] && contacts[team.id].origin !== "manual" && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <OriginBadge origin={contacts[team.id].origin} />
                      <ContactLine contact={contacts[team.id]} />
                    </span>
                  )}
                </span>
                {payments?.byTeam[team.id] && (
                  <StatusPill status={payments.byTeam[team.id].status} small label={pt("teamBadge", { status: i18n.t(`core.payments.status.${payments.byTeam[team.id].status}`) })} />
                )}
                <span className="flex shrink-0 flex-col items-end">
                  <span className="text-[11px] text-muted">{t("weight")}</span>
                  <span className={`font-display text-[17px] ${team.weight === null ? "text-muted" : "text-accent"}`}>{formatNumber(i18n.locale, team.weight)}</span>
                </span>
              </div>
              {canEdit &&
                (confirmDelete === team.id ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span>
                      {t("deleteConfirm", { team: team.displayName })}
                      {payments && (payments.byTeam[team.id]?.paid ?? 0) > 0 &&
                        ` ${pt("deleteKeepsPayments", { amount: formatMoney(i18n.locale, payments.byTeam[team.id].paid, payments.currency) })}`}
                    </span>
                    <button type="button" onClick={() => remove(team.id)} disabled={pending} className="min-h-9 rounded-full bg-danger px-3 font-semibold text-card">
                      {common("delete")}
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)} className="min-h-9 rounded-full px-3 font-semibold hover:bg-foreground/5">
                      {common("cancel")}
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-4 pl-14 text-sm font-semibold">
                    <button type="button" onClick={() => edit(team)} className="text-accent hover:underline" aria-label={t("editTeam", { team: team.displayName })}>
                      {common("edit")}
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(team.id)} className="text-danger hover:underline" aria-label={t("deleteTeam", { team: team.displayName })}>
                      {common("delete")}
                    </button>
                  </div>
                ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SeedInput({ value, onChange, label, error }: { value: string; onChange: (v: string) => void; label: string; error?: boolean }) {
  return (
    <input
      inputMode="numeric"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      aria-invalid={error || undefined}
      placeholder="—"
      className={`${smallFieldClass} text-center font-semibold`}
    />
  );
}
