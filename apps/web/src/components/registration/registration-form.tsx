"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  emptyTeamForm,
  formatNumber,
  GUEST_LIMITS,
  myRegistrationState,
  myRegistrationText,
  teamFormLabels,
  teamFormReady,
  teamFormWeight,
  validateGuestRegistration,
  validateRegistration,
  type DrawKind,
  type GuestRegistrationFormValues,
} from "@tournois/core";
import { deviceId, registerTeamGuest, toDataError, type Registration } from "@tournois/supabase";
import { Checkbox } from "@/components/auth/fields";
import { FieldError, bigPrimaryButton, card, smallFieldClass } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { sendGuestConfirmationAction } from "@/lib/guest-registration-actions";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { webStorage } from "@/lib/live";
import { createClient } from "@/lib/supabase/client";
import { cancelRegistrationAction, registerTeamAction } from "@/lib/tournament-actions";
import { GuestSent, type GuestSentInfo } from "./guest-sent";
import { StatusPill } from "./my-registrations";

/**
 * Formulaire public d'inscription : joueur(s) + seed en tennis/padel (nom facultatif d'une paire), nom
 * d'équipe + seed + joueurs facultatifs en sport collectif, téléphone de contact facultatif. Tableau complet :
 * même formulaire pour « Rejoindre la liste d'attente ».
 * - Avec une session : demande rattachée au compte, puis suivi des demandes (position dans la liste d'attente,
 *   place obtenue, retrait).
 * - Sans compte (`guest`) : e-mail de contact obligatoire, conditions à accepter, champ piège ; la demande part
 *   du navigateur vers la base (limites par adresse IP), puis le site envoie l'e-mail de confirmation et
 *   l'écran « Demande envoyée » propose de créer un compte.
 */
export function RegistrationForm({
  drawId,
  kind,
  open,
  waitlist = false,
  generated = false,
  waitlistedCount = 0,
  closedText,
  mine,
  guest,
}: {
  drawId: string;
  kind: DrawKind;
  open: boolean;
  /** Tableau complet : inscription en liste d'attente */
  waitlist?: boolean;
  /** Poules générées (plus de promotion automatique, pas de retrait d'une équipe placée) */
  generated?: boolean;
  waitlistedCount?: number;
  closedText: string;
  mine: Registration[];
  /** Sans compte : formulaire avec contact, lien de connexion, écran « Demande envoyée » */
  guest?: { signInHref: string; tournamentPath: string; drawName: string };
}) {
  const t = useTranslations("publicRegistration.form");
  const wt = useTranslations("waitlist");
  const teamsT = useTranslations("teams.manager");
  const common = useTranslations("common");
  const gt = useTranslations("publicRegistration.guest");
  const auth = useTranslations("auth");
  const locale = useLocale();
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const NETWORK = errorText("errors.data.network");
  const labels = teamFormLabels(i18n, kind);
  const [form, setForm] = useState<GuestRegistrationFormValues>(() => ({ ...emptyTeamForm(kind), contactPhone: "", email: "", acceptTerms: false, website: "" }));
  const [sent, setSent] = useState<GuestSentInfo | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const weight = teamFormWeight(i18n, kind, form);
  const pendingCount = mine.filter((r) => r.status === "pending" || r.status === "waitlisted").length;
  const [confirmWithdraw, setConfirmWithdraw] = useState<string | null>(null);

  const submitGuest = () => {
    setMessage(null);
    const check = validateGuestRegistration(kind, form);
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const supabase = createClient();
        const result = await registerTeamGuest(supabase, drawId, check.data, {
          locale,
          device: await deviceId(webStorage),
          website: form.website,
          waitlist,
          acceptTerms: form.acceptTerms,
        });
        const mail = result.mailToken ? await sendGuestConfirmationAction(result.mailToken).catch(() => ({ sent: false })) : { sent: true };
        const team = check.data.name ?? check.data.players.map((p) => p.name).join(" / ");
        setSent({ team, email: check.data.email, waitlisted: result.status === "waitlisted", mailSent: mail.sent });
        setForm({ ...emptyTeamForm(kind), contactPhone: form.contactPhone, email: form.email, acceptTerms: form.acceptTerms, website: "" });
        setShowRoster(false);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (error) {
        setMessage({ tone: "error", text: errorText(toDataError(error).message) });
      }
    });
  };

  const submit = () => {
    if (guest) return submitGuest();
    setMessage(null);
    const check = validateRegistration(kind, form);
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await registerTeamAction(drawId, kind, form, waitlist);
        if (result.ok) {
          setMessage({ tone: "success", text: waitlist ? wt("form.joined") : t("sent") });
          setForm({ ...form, ...emptyTeamForm(kind) });
          setShowRoster(false);
        } else {
          if (result.fieldErrors) setErrors(result.fieldErrors);
          setMessage({ tone: "error", text: result.error ? errorText(result.error) : t("checkFields") });
        }
      } catch {
        setMessage({ tone: "error", text: NETWORK });
      }
    });
  };

  const cancel = (r: Registration) =>
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await cancelRegistrationAction(r.id);
        setConfirmWithdraw(null);
        setMessage(
          result.ok
            ? { tone: "success", text: r.status === "pending" && !r.promotedAt ? t("cancelled") : wt("mine.withdrawn") }
            : { tone: "error", text: result.error ? errorText(result.error) : wt("mine.withdrawFailed") },
        );
      } catch {
        setMessage({ tone: "error", text: NETWORK });
      }
    });

  const setPlayer = (index: number, name: string, seed?: string) =>
    setForm((f) => ({ ...f, players: f.players.map((p, i) => (i === index ? { name, seed: seed ?? p.seed } : p)) }));

  if (guest && sent) {
    return <GuestSent info={sent} drawName={guest.drawName} tournamentPath={guest.tournamentPath} onAnother={() => setSent(null)} />;
  }

  return (
    <div className="flex flex-col gap-4">
      {guest && open && (
        <p className="flex gap-2 rounded-[14px] bg-glow px-3.5 py-3 text-sm">
          <span aria-hidden className="font-bold text-accent">✓</span>
          <span>{gt.rich("noAccount", { strong: (chunks) => <strong>{chunks}</strong> })}</span>
        </p>
      )}
      {open ? (
        <div className={`${card} relative flex flex-col gap-2.5 p-4`}>
          {waitlist && (
            <div className="flex flex-col gap-1.5 rounded-xl bg-glow px-3 py-2.5">
              <span className="font-display text-base">{wt("form.title")}</span>
              <span className="text-[13px]">{generated ? wt("form.generated") : wt("form.text")}</span>
              <span className="text-[13px] font-semibold text-accent">{wt("form.count", { count: waitlistedCount })}</span>
            </div>
          )}
          <span className="font-display text-lg">{t("title", { kind })}</span>
          {kind === "double" && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-muted">{gt("pairName")}</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={80}
                aria-invalid={!!errors.name || undefined}
                placeholder={gt("pairNamePlaceholder")}
                className={smallFieldClass}
              />
              <FieldError message={errors.name} />
            </label>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2 text-[13px] font-semibold text-muted">
            <span>{kind === "team" ? teamsT("teamName") : labels.playerLabel(0)}</span>
            <span>
              {teamsT("seed")} <span className="font-normal">{teamsT("optionalShort")}</span>
            </span>
          </div>
          {kind === "team" ? (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  aria-label={teamsT("teamName")}
                  aria-invalid={!!errors.name || undefined}
                  placeholder={teamsT("teamNamePlaceholder")}
                  className={smallFieldClass}
                />
                <input
                  inputMode="numeric"
                  value={form.seed}
                  onChange={(e) => setForm({ ...form, seed: e.target.value })}
                  aria-label={teamsT("teamSeed")}
                  placeholder="—"
                  className={`${smallFieldClass} text-center font-semibold`}
                />
              </div>
              <FieldError message={errors.name ?? errors.seed} />
              {showRoster ? (
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-semibold text-muted">{teamsT("roster")}</span>
                  {form.players.map((p, i) => (
                    <div key={i} className="flex gap-2">
                      <input value={p.name} onChange={(e) => setPlayer(i, e.target.value)} aria-label={labels.playerLabel(i)} placeholder={teamsT("playerPlaceholder")} className={smallFieldClass} />
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, players: f.players.filter((_, j) => j !== i) }))}
                        aria-label={teamsT("removePlayer", { number: i + 1 })}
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
                    + {teamsT("addPlayer")}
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
                  + {teamsT("addPlayers")}
                </button>
              )}
            </>
          ) : (
            <>
            {form.players.map((p, i) => (
              <div key={i} className="flex flex-col gap-1">
                <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
                  <input
                    value={p.name}
                    onChange={(e) => setPlayer(i, e.target.value)}
                    aria-label={labels.playerLabel(i)}
                    aria-invalid={!!errors[`players.${i}.name`] || undefined}
                    placeholder={teamsT("playerPlaceholder")}
                    className={smallFieldClass}
                  />
                  <input
                    inputMode="numeric"
                    value={p.seed}
                    onChange={(e) => setPlayer(i, p.name, e.target.value)}
                    aria-label={teamsT("playerSeed", { number: i + 1 })}
                    aria-invalid={!!errors[`players.${i}.seed`] || undefined}
                    placeholder="—"
                    className={`${smallFieldClass} text-center font-semibold`}
                  />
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
          {guest && (
            <>
              <span className="mt-1 font-display text-lg">{gt("contact")}</span>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-muted">{gt("email")}</span>
                <input
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  aria-invalid={!!errors.email || undefined}
                  aria-describedby="email-aide"
                  placeholder={gt("emailPlaceholder")}
                  className={smallFieldClass}
                />
                <span id="email-aide" className="text-xs text-muted">{gt("emailHint")}</span>
                <FieldError message={errors.email} />
              </label>
              {/* Champ piège : invisible et ignoré par les personnes (lecteurs d'écran compris). */}
              <div aria-hidden className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden">
                <label>
                  {gt("honeypot")}
                  <input
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })}
                  />
                </label>
              </div>
            </>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-muted">
              {guest ? gt("phone") : <>{t("phone")} <span className="font-normal">{t("phoneHint")}</span></>}
            </span>
            <input
              type="tel"
              autoComplete="tel"
              value={form.contactPhone}
              onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              aria-invalid={!!errors.contactPhone || undefined}
              placeholder={t("phonePlaceholder")}
              className={smallFieldClass}
            />
            <FieldError message={errors.contactPhone} />
          </label>
          {guest && (
            <Checkbox
              name="acceptTerms"
              checked={form.acceptTerms}
              onChange={(value) => setForm({ ...form, acceptTerms: value })}
              error={errors.acceptTerms ? errorText(errors.acceptTerms) : undefined}
            >
              {auth.rich("signUp.terms", {
                terms: (chunks) => (
                  <Link href="/conditions" target="_blank" className="text-accent underline">
                    {chunks}
                  </Link>
                ),
                privacy: (chunks) => (
                  <Link href="/confidentialite" target="_blank" className="text-accent underline">
                    {chunks}
                  </Link>
                ),
              })}
            </Checkbox>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={pending || !teamFormReady(kind, form) || (!!guest && (!form.email.trim() || !form.acceptTerms))}
            aria-busy={pending}
            className={`${bigPrimaryButton} h-[52px]`}
          >
            {pending ? t("sending") : waitlist ? wt("form.join") : t("submit")}
          </button>
          <span className="text-xs text-muted">
            {kind === "team" ? t("seedHelpTeam") : t("seedHelpPlayers", { example: formatNumber(i18n.locale, 1250) })}{" "}
            {guest ? gt("rules", { count: GUEST_LIMITS.pendingPerEmail }) : t("rules", { count: 3 })}
          </span>
        </div>
      ) : (
        <p className={`${card} p-4 text-[15px]`}>{closedText}</p>
      )}

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm ${message.tone === "error" ? "text-danger" : "text-accent"}`}>
          {message.text}
        </p>
      )}

      {guest && (
        <p className="text-center text-[13px] text-muted">
          {gt.rich("haveAccount", {
            signIn: (chunks) => (
              <Link href={guest.signInHref} className="font-semibold text-accent hover:underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      )}

      {mine.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-xl">{t("mine")}</h2>
            <span className="text-[13px] text-muted">{t("pendingCount", { count: pendingCount })}</span>
          </div>
          <ul className={card}>
            {mine.map((r, i) => {
              const state = myRegistrationState(r);
              const canWithdraw = r.status === "pending" || r.status === "waitlisted" || (r.status === "confirmed" && !generated);
              return (
                <li key={r.id} className={`flex flex-col gap-2 px-3.5 py-3 ${i < mine.length - 1 ? "border-b border-line-subtle" : ""}`}>
                  <div className="flex items-center gap-3">
                    <span className="flex min-w-0 grow flex-col gap-0.5 text-sm">
                      <strong className="truncate">{r.displayName}</strong>
                      <span className="text-xs text-muted">
                        {kind === "team"
                          ? r.seed === null ? teamsT("noSeed") : teamsT("seedValue", { seed: formatNumber(i18n.locale, r.seed) })
                          : r.players.map((p) => (p.seed === null ? teamsT("noSeed") : formatNumber(i18n.locale, p.seed))).join(" + ")}
                      </span>
                    </span>
                    {state.kind === "waitlisted" ? (
                      <span className="shrink-0 rounded-[10px] bg-warning-surface px-2 py-1 text-center font-display text-sm text-warning">{wt("manager.rank", { rank: state.rank })}</span>
                    ) : null}
                    {canWithdraw && confirmWithdraw !== r.id && (
                      <button type="button" onClick={() => setConfirmWithdraw(r.id)} disabled={pending} className="shrink-0 text-sm font-semibold text-danger hover:underline">
                        {r.status === "pending" && !r.promotedAt ? common("cancel") : wt("mine.withdraw")}
                      </button>
                    )}
                  </div>
                  <span className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={state.kind === "confirmed" || (state.kind === "promoted" && state.confirmed) ? "accent" : state.kind === "rejected" ? "neutral" : "warning"}>
                      {myRegistrationText(i18n, state)}
                    </StatusPill>
                  </span>
                  {confirmWithdraw === r.id && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span>{wt("mine.confirmWithdraw", { team: r.displayName, confirmed: r.status === "confirmed" || !!r.promotedAt ? "yes" : "no" })}</span>
                      <button type="button" onClick={() => cancel(r)} disabled={pending} className="min-h-9 rounded-full bg-danger px-3 font-semibold text-card">
                        {wt("mine.withdraw")}
                      </button>
                      <button type="button" onClick={() => setConfirmWithdraw(null)} className="min-h-9 rounded-full px-3 font-semibold hover:bg-foreground/5">
                        {common("cancel")}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
