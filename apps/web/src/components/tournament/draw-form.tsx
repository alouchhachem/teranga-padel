"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  CONSOLATION_MODES,
  SPORTS,
  consolationModeLabel,
  scoreFormatLabel,
  applyPreset,
  applyRulesPreset,
  criteriaRows,
  customFormatFields,
  customFormatStart,
  drawInputFrom,
  drawKindLabel,
  drawKindsFor,
  drawPeriodOptions,
  drawPreview,
  drawSchema,
  drawStepperRows,
  formatDateRange,
  formatOptions,
  isKnockoutPhase,
  matchingPreset,
  matchingRulesPreset,
  moveCriterion,
  needsDrawGoldenPoint,
  normalizeDrawValues,
  officialRulesReminder,
  rulesFields,
  rulesPresetOptions,
  setPhaseFormat,
  stepDrawValue,
  tiebreakField,
  toggleCriterion,
  updateCustomFormat,
  updateRules,
  validateFields,
  type ConsolationMode,
  type CriterionRow,
  type CustomFormatField,
  type DrawFormValues,
  type DrawKind,
  type DrawPhase,
  type ScoreFormat,
  type SportId,
  type StandingCriterion,
} from "@tournois/core";
import { Link, useRouter } from "@/i18n/navigation";
import { useCoreI18n, useErrorText } from "@/lib/i18n";
import { deleteDrawAction, saveDrawAction } from "@/lib/tournament-actions";
import { CheckRow, Chip, Field, Segmented, StepperRow } from "./controls";
import { CloseIcon, FieldError, bigPrimaryButton, card, selectClass } from "./ui";

export type DrawFormTournament = {
  id: string;
  name: string;
  sport: SportId;
  startsOn: string;
  endsOn: string;
  courtCount: number;
};

/** Nouveau tableau / Modifier (maquette Creation-3-Format), adapté au sport du tournoi. */
export function DrawForm({
  tournament,
  drawId,
  initial,
  registeredTeams = 0,
}: {
  tournament: DrawFormTournament;
  drawId: string | null;
  initial: DrawFormValues;
  registeredTeams?: number;
}) {
  const t = useTranslations("draws.form");
  const common = useTranslations("common");
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const sport = tournament.sport;
  const sheet = SPORTS[sport];
  const context = { sport, startsOn: tournament.startsOn, endsOn: tournament.endsOn };
  const [values, setValues] = useState(initial);
  const [customPhases, setCustomPhases] = useState<Set<DrawPhase>>(
    () => new Set((Object.keys(initial.formats) as DrawPhase[]).filter((p) => matchingPreset(sport, p, initial.formats[p]) < 0)),
  );
  const periods = drawPeriodOptions(i18n, context);
  const [customDates, setCustomDates] = useState(
    () => !periods.some((p) => p.start === initial.startsOn && p.end === initial.endsOn),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  const update = (patch: Partial<DrawFormValues>) => setValues((v) => normalizeDrawValues({ ...v, ...patch }, sport));
  const setFormat = (phase: DrawPhase, format: ScoreFormat, presetIndex?: number) => setValues((v) => setPhaseFormat(v, sport, phase, format, presetIndex));
  const [customRules, setCustomRules] = useState(() => matchingRulesPreset(initial, sport) < 0);
  const rulesIndex = customRules ? -1 : matchingRulesPreset(values, sport);

  const rows = drawStepperRows(i18n, values, sport);
  const preview = drawPreview(i18n, values, sport, tournament.courtCount);
  const kinds = drawKindsFor(sport);
  const back = `/mon-espace/tournois/${tournament.id}/tableaux`;

  const submit = () => {
    setServerError(null);
    const input = drawInputFrom(values);
    const check = validateFields(drawSchema(context), input);
    if (!check.success) {
      setErrors(check.errors);
      setServerError(t("checkFields"));
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await saveDrawAction(tournament.id, drawId, input);
        if (result.ok) {
          router.push(drawId ? back : `/mon-espace/tournois/${tournament.id}/tableaux/${result.data}/equipes`);
          return;
        }
        if (result.fieldErrors) setErrors(result.fieldErrors);
        setServerError(result.error ? errorText(result.error) : t("checkFields"));
      } catch {
        setServerError(errorText("errors.data.network"));
      }
    });
  };

  const remove = () =>
    startTransition(async () => {
      try {
        const result = await deleteDrawAction(drawId!);
        if (result.ok) router.push(back);
        else setServerError(result.error ? errorText(result.error) : t("deleteFailed"));
      } catch {
        setServerError(errorText("errors.data.network"));
      }
    });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col">
      <div className="flex flex-col gap-3.5 px-5 pt-8 pb-6 sm:px-8">
        <div className="flex items-center gap-2.5">
          <Link
            href={back}
            aria-label={common("close")}
            className="grid size-11 shrink-0 place-items-center rounded-full border border-field transition hover:bg-foreground/5"
          >
            <CloseIcon />
          </Link>
          <div className="flex min-w-0 grow flex-col">
            <span className="truncate text-xs font-semibold uppercase tracking-[1px] text-muted">{tournament.name}</span>
            <h1 className="font-display text-2xl leading-[1.1]">{drawId ? t("editTitle") : t("newTitle")}</h1>
          </div>
        </div>

        <Field
          label={t("name")}
          value={values.name}
          onChange={(e) => update({ name: e.target.value })}
          error={errors.name}
          placeholder={sheet.participants === "players" ? t("namePlaceholderPlayers") : t("namePlaceholderTeams")}
        />

        {kinds.length > 1 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">{t("kind")}</span>
            <Segmented<DrawKind>
              label={t("kindLabel")}
              value={values.kind}
              options={kinds.map((k) => ({ value: k, label: drawKindLabel(i18n, k) }))}
              onChange={(kind) => update({ kind })}
            />
            {drawId && registeredTeams > 0 && (
              <span className="text-xs text-muted">{t("singleHint")}</span>
            )}
            <FieldError message={errors.kind} />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t("period")}</span>
          <div className="flex flex-wrap gap-2">
            {periods.map((p) => (
              <Chip
                key={p.label}
                selected={!customDates && values.startsOn === p.start && values.endsOn === p.end}
                onClick={() => {
                  setCustomDates(false);
                  update({ startsOn: p.start, endsOn: p.end });
                }}
              >
                {p.label}
              </Chip>
            ))}
            <Chip selected={customDates} onClick={() => setCustomDates(true)}>
              {t("customDates")}
            </Chip>
          </div>
          {customDates && (
            <div className="grid grid-cols-2 gap-2.5">
              <Field label={t("from")} type="date" min={tournament.startsOn} max={tournament.endsOn} value={values.startsOn} onChange={(e) => update({ startsOn: e.target.value })} />
              <Field label={t("to")} type="date" min={values.startsOn} max={tournament.endsOn} value={values.endsOn} onChange={(e) => update({ endsOn: e.target.value })} />
            </div>
          )}
          <span className="text-[13px] text-muted">{formatDateRange(i18n, values.startsOn, values.endsOn, false)}</span>
          <FieldError message={errors.startsOn ?? errors.endsOn} />
        </div>

        <h2 className="mt-1.5 font-display text-[22px]">{t("formatTitle")}</h2>
        <div className={card}>
          {[...rows.format, ...rows.timing].map((row, i, all) => (
            <StepperRow
              key={row.key}
              label={row.label}
              hint={row.hint}
              value={row.value}
              min={row.min}
              max={row.max}
              last={i === all.length - 1}
              onStep={(dir) => setValues((v) => stepDrawValue(v, sport, row.key, dir))}
            />
          ))}
        </div>
        <FieldError message={errors.poolCount ?? errors.qualifiedCount ?? errors.matchMinutes} />

        <div className="flex flex-col gap-1.5 rounded-[18px] bg-accent px-4 py-3.5 text-on-accent" aria-live="polite">
          <span className="text-xs font-semibold tracking-[1px] uppercase opacity-80">{t("thisDraw")}</span>
          <span className="font-display text-lg leading-tight">{preview.summary}</span>
          <span className="text-sm">{preview.knockout}</span>
          <span className="text-[13px] opacity-80">{preview.estimate}</span>
        </div>

        <h2 className="mt-1.5 font-display text-[22px]">{t("phaseFormatsTitle")}</h2>
        <span className="-mt-2 text-[13px] text-muted">{t("phaseFormatsHint")}</span>
        <div className={card}>
          {preview.phases.map((p) => {
            const format = values.formats[p.phase];
            const presetIndex = customPhases.has(p.phase) ? -1 : matchingPreset(sport, p.phase, format);
            const knockout = isKnockoutPhase(p.phase);
            const tiebreak = tiebreakField(i18n, format, sport, knockout);
            return (
              <div key={p.phase} className="flex flex-col gap-2 border-b border-line-subtle px-4 py-3">
                <span className="flex items-baseline justify-between gap-2">
                  <label htmlFor={`format-${p.phase}`} className="text-[15px] font-semibold">
                    {p.label}
                  </label>
                  <span className="text-xs text-muted">{p.matches}</span>
                </span>
                <select
                  id={`format-${p.phase}`}
                  value={presetIndex < 0 ? "custom" : String(presetIndex)}
                  onChange={(e) => {
                    const next = new Set(customPhases);
                    if (e.target.value === "custom") {
                      next.add(p.phase);
                      setFormat(p.phase, customFormatStart(sport, format));
                    } else {
                      next.delete(p.phase);
                      setFormat(p.phase, applyPreset(sport, p.phase, Number(e.target.value), format), Number(e.target.value));
                    }
                    setCustomPhases(next);
                  }}
                  className={selectClass}
                >
                  {formatOptions(i18n, sport, p.phase).map((o) => (
                    <option key={o.index} value={o.index}>
                      {o.label}
                    </option>
                  ))}
                  <option value="custom">{t("custom")}</option>
                </select>
                {presetIndex < 0 && format && (
                  <CustomFormatEditor
                    fields={customFormatFields(i18n, format, sport, knockout)}
                    onChange={(key, value) => setFormat(p.phase, updateCustomFormat(format, key, value))}
                    label={p.label}
                  />
                )}
                {tiebreak && format && (
                  <FormatFieldControl field={tiebreak} label={p.label} onChange={(key, value) => setFormat(p.phase, updateCustomFormat(format, key, value))} />
                )}
                <FieldError message={errors[`formats.${p.phase}`]} />
              </div>
            );
          })}
          {sheet.participants === "players" ? (
            needsDrawGoldenPoint(values, sport) && (
              <CheckRow
                label={t("goldenPointLegacy")}
                hint={t("goldenPointHint")}
                checked={values.goldenPoint}
                onChange={(goldenPoint) => update({ goldenPoint })}
                last
              />
            )
          ) : sheet.scoring === "sets_points" ? null : (
            <p className="px-4 py-3 text-[13px] text-muted">
              {sheet.allowsDraw ? t("drawAllowed") : t("drawNotAllowed")}
            </p>
          )}
        </div>

        <h2 className="mt-1.5 font-display text-[22px]">{t("rankingTitle")}</h2>
        <span className="-mt-2 text-[13px] text-muted">{t("rankingHint")}</span>
        <div className={card}>
          <div className="flex flex-col gap-2 border-b border-line-subtle px-4 py-3">
            <label htmlFor="rules-preset" className="text-[15px] font-semibold">
              {t("rulesLabel")}
            </label>
            <select
              id="rules-preset"
              value={rulesIndex < 0 ? "custom" : String(rulesIndex)}
              onChange={(e) => {
                if (e.target.value === "custom") {
                  setCustomRules(true);
                  // Tableau d'origine : ses règles deviennent explicites pour être modifiées.
                  setValues((v) => updateRules(v, sport, "win", v.pointsWin));
                } else {
                  setCustomRules(false);
                  setValues((v) => applyRulesPreset(v, sport, Number(e.target.value)));
                }
              }}
              className={selectClass}
            >
              {rulesPresetOptions(i18n, sport).map((o) => (
                <option key={o.index} value={o.index}>
                  {o.label}
                </option>
              ))}
              <option value="custom">{t("rulesCustom")}</option>
            </select>
            <span className="text-[13px] text-muted">{officialRulesReminder(i18n, sport)}</span>
            {rulesIndex < 0 && (
              <div className="flex flex-col gap-1 rounded-xl bg-background p-1">
                {rulesFields(i18n, values, sport).map((field) => (
                  <FormatFieldControl key={field.key} field={field} label={t("rulesLabel")} compact onChange={(key, value) => setValues((v) => updateRules(v, sport, key, value))} />
                ))}
              </div>
            )}
            <FieldError message={errors.pointsWin ?? errors.pointsDraw ?? errors.standing} />
          </div>
          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="text-[15px] font-semibold">{t("criteriaTitle")}</span>
            <span className="text-[13px] text-muted">{t("criteriaHint")}</span>
            <CriteriaEditor
              rows={criteriaRows(i18n, values, sport)}
              onMove={(criterion, dir) => setValues((v) => moveCriterion(v, sport, criterion, dir))}
              onToggle={(criterion) => setValues((v) => toggleCriterion(v, sport, criterion))}
            />
          </div>
        </div>

        <h2 className="mt-1.5 font-display text-[22px]">{i18n.t("core.consolation.title")}</h2>
        <span className="-mt-2 text-[13px] text-muted">{t("consolationHint")}</span>
        <div className={card}>
          <div className="flex flex-col gap-2 border-b border-line-subtle px-4 py-3">
            <label htmlFor="consolation" className="text-[15px] font-semibold">
              {t("consolationLabel")}
            </label>
            <select
              id="consolation"
              value={values.consolation ?? "none"}
              onChange={(e) => update({ consolation: e.target.value as ConsolationMode })}
              className={selectClass}
            >
              {CONSOLATION_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {consolationModeLabel(i18n, mode)}
                </option>
              ))}
            </select>
            {values.consolation !== "none" && !preview.consolationPhases.length && <span className="text-[13px] text-warning">{t("consolationEmpty")}</span>}
          </div>
          {preview.consolationPhases.map((p) => {
            const format = values.consolationFormats?.[p.phase];
            const presetIndex = matchingPreset(sport, p.phase, format);
            return (
              <div key={p.phase} className="flex flex-col gap-2 border-b border-line-subtle px-4 py-3 last:border-b-0">
                <label htmlFor={`consolation-${p.phase}`} className="text-[15px] font-semibold">
                  {i18n.t("core.consolation.match", { match: p.label })}
                </label>
                <select
                  id={`consolation-${p.phase}`}
                  value={presetIndex < 0 ? "current" : String(presetIndex)}
                  onChange={(e) =>
                    e.target.value !== "current" &&
                    setValues((v) =>
                      normalizeDrawValues({ ...v, consolationFormats: { ...v.consolationFormats, [p.phase]: applyPreset(sport, p.phase, Number(e.target.value), format) } }, sport),
                    )
                  }
                  className={selectClass}
                >
                  {presetIndex < 0 && format && <option value="current">{scoreFormatLabel(i18n, format, sport)}</option>}
                  {formatOptions(i18n, sport, p.phase).map((o) => (
                    <option key={o.index} value={o.index}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <FieldError message={errors[`consolationFormats.${p.phase}`]} />
              </div>
            );
          })}
        </div>

        <h2 id="inscriptions" className="mt-1.5 scroll-mt-6 font-display text-[22px]">{t("registrationsTitle")}</h2>
        <div className={card}>
          <CheckRow label={t("manualEntry")} hint={t("manualEntryHint")} checked disabled />
          <CheckRow
            label={t("registrationLink")}
            hint={t("registrationLinkHint")}
            checked={values.registrationLink}
            onChange={(registrationLink) => update({ registrationLink })}
            last
          />
        </div>

        {drawId && (
          <div className="flex flex-col gap-2 pt-2">
            {confirmDelete ? (
              <div className="flex flex-col gap-2 rounded-[14px] border border-danger bg-card p-3.5 text-sm">
                <span>{t("deleteConfirm", { teams: registeredTeams })}</span>
                <span className="flex gap-2">
                  <button type="button" onClick={remove} disabled={pending} className="min-h-11 rounded-full bg-danger px-4 font-semibold text-card">
                    {common("delete")}
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="min-h-11 rounded-full px-4 font-semibold hover:bg-foreground/5">
                    {common("cancel")}
                  </button>
                </span>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="self-start text-sm font-semibold text-danger hover:underline">
                {t("delete")}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="sticky bottom-24 border-t border-line-subtle bg-background px-5 pt-3 pb-6 sm:px-8 lg:bottom-0">
        {serverError && (
          <p role="alert" className="mb-2 text-sm text-danger">
            {serverError}
          </p>
        )}
        <button type="button" onClick={submit} disabled={pending} aria-busy={pending} className={bigPrimaryButton}>
          {pending ? t("saving") : drawId ? t("save") : t("create")}
        </button>
      </div>
    </div>
  );
}

/** Ordre de départage : critères retenus (monter, descendre, retirer), puis ceux à ajouter. */
function CriteriaEditor({
  rows,
  onMove,
  onToggle,
}: {
  rows: CriterionRow[];
  onMove: (criterion: StandingCriterion, direction: -1 | 1) => void;
  onToggle: (criterion: StandingCriterion) => void;
}) {
  const t = useTranslations("draws.form");
  const active = rows.filter((r) => r.active);
  const unused = rows.filter((r) => !r.active);
  const small = "grid size-9 shrink-0 place-items-center rounded-full border border-field bg-card text-sm font-semibold disabled:opacity-30";
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1.5">
        {active.map((r, i) => (
          <li key={r.criterion} className="flex items-center gap-2 rounded-xl bg-background py-1.5 pr-1.5 pl-3">
            <span className="w-5 shrink-0 font-display text-accent">{r.position}</span>
            <span className="min-w-0 grow text-sm font-semibold">{r.label}</span>
            <button type="button" className={small} disabled={i === 0} aria-label={t("moveUp", { criterion: r.label })} onClick={() => onMove(r.criterion, -1)}>
              ↑
            </button>
            <button type="button" className={small} disabled={i === active.length - 1} aria-label={t("moveDown", { criterion: r.label })} onClick={() => onMove(r.criterion, 1)}>
              ↓
            </button>
            <button type="button" className={small} disabled={active.length === 1} aria-label={t("criterionRemoveLabel", { criterion: r.label })} onClick={() => onToggle(r.criterion)}>
              ✕
            </button>
          </li>
        ))}
      </ol>
      {unused.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold tracking-[1px] text-muted uppercase">{t("criteriaUnused")}</span>
          <div className="flex flex-wrap gap-2">
            {unused.map((r) => (
              <button
                key={r.criterion}
                type="button"
                aria-label={t("criterionAddLabel", { criterion: r.label })}
                onClick={() => onToggle(r.criterion)}
                className="min-h-9 rounded-full border border-field bg-card px-3 text-sm font-semibold hover:bg-foreground/5"
              >
                + {r.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CustomFormatEditor({
  fields,
  onChange,
  label,
}: {
  fields: CustomFormatField[];
  onChange: (key: string, value: number | string | boolean) => void;
  label: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-background p-1">
      {fields.map((field) => (
        <FormatFieldControl key={field.key} field={field} label={label} onChange={onChange} compact />
      ))}
    </div>
  );
}

function FormatFieldControl({
  field,
  label,
  onChange,
  compact,
}: {
  field: CustomFormatField;
  label: string;
  onChange: (key: string, value: number | string | boolean) => void;
  compact?: boolean;
}) {
  const id = `${label}-${field.key}`.replace(/\s+/g, "-");
  if (field.kind === "stepper") {
    return (
      <StepperRow
        label={field.label}
        value={field.value}
        suffix={field.suffix}
        min={field.min}
        max={field.max}
        last
        onStep={(dir) => onChange(field.key, Math.min(field.max, Math.max(field.min, field.value + dir * field.step)))}
      />
    );
  }
  if (field.kind === "toggle") {
    return <CheckRow label={field.label} checked={field.value} onChange={(v) => onChange(field.key, v)} last />;
  }
  return (
    <div className={`flex items-center justify-between gap-3 ${compact ? "py-1.5 pr-2 pl-4" : ""}`}>
      <label htmlFor={id} className="min-w-0 text-sm font-semibold">
        {field.label}
      </label>
      <select id={id} value={field.value} onChange={(e) => onChange(field.key, e.target.value)} className={`${selectClass} max-w-xs`}>
        {field.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
