"use client";

import { useTranslations } from "next-intl";
import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { FieldError, fieldClass } from "./ui";

/** Champ libellé + saisie + erreur (maquettes : champ arrondi blanc). */
export function Field({
  label,
  hint,
  error,
  className = "",
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & { label: ReactNode; hint?: ReactNode; error?: string; className?: string }) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label} {hint && <span className="font-normal text-muted">{hint}</span>}
      </label>
      <input
        id={id}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-e` : undefined}
        className={fieldClass}
        {...input}
      />
      <FieldError id={`${id}-e`} message={error} />
    </div>
  );
}

/** Puce de choix (sport, période). */
export function Chip({ selected, onClick, children, disabled }: { selected: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 rounded-full px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${
        selected ? "border-2 border-accent bg-accent text-on-accent" : "border border-field bg-card text-foreground hover:bg-foreground/5"
      }`}
    >
      {children}
    </button>
  );
}

/** Choix segmenté (Simple / Double). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-[26px] bg-foreground/8 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={`h-11 flex-1 rounded-[22px] font-semibold transition focus-visible:outline-2 focus-visible:outline-accent ${
            option.value === value ? "bg-card text-foreground shadow-sm" : "text-foreground hover:bg-card/50"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Ligne « libellé — − valeur + » (maquette Creation-3-Format). */
export function StepperRow({
  label,
  hint,
  value,
  suffix,
  min,
  max,
  onStep,
  last,
}: {
  label: string;
  hint?: string;
  value: number;
  suffix?: string;
  min: number;
  max: number;
  onStep: (direction: 1 | -1) => void;
  last?: boolean;
}) {
  const t = useTranslations("common");
  return (
    <div className={`flex items-center justify-between gap-3 py-1.5 pr-2 pl-4 ${last ? "" : "border-b border-line-subtle"}`}>
      <span className="flex min-w-0 flex-col">
        <span className="text-[15px] font-semibold">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </span>
      <span className="flex shrink-0 items-center">
        <button
          type="button"
          aria-label={t("decrease", { label })}
          disabled={value <= min}
          onClick={() => onStep(-1)}
          className="size-11 rounded-full text-[22px] font-semibold text-accent transition hover:bg-accent/10 disabled:opacity-30"
        >
          −
        </button>
        <span className="min-w-[30px] text-center font-display text-lg" aria-live="polite">
          {value}
          {suffix ? <span className="ml-0.5 font-sans text-xs text-muted">{suffix}</span> : null}
        </span>
        <button
          type="button"
          aria-label={t("increase", { label })}
          disabled={value >= max}
          onClick={() => onStep(1)}
          className="size-11 rounded-full text-[22px] font-semibold text-accent transition hover:bg-accent/10 disabled:opacity-30"
        >
          +
        </button>
      </span>
    </div>
  );
}

/** Interrupteur (maquette Equipes-Saisie). */
export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-[18px] bg-card px-4 py-3.5 text-left transition focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
    >
      <span className="flex grow flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{label}</span>
        {hint && <span className="text-[13px] text-muted">{hint}</span>}
      </span>
      <span aria-hidden className={`flex h-[30px] w-[52px] shrink-0 items-center rounded-full p-[3px] transition ${checked ? "justify-end bg-accent" : "justify-start bg-line"}`}>
        <span className="size-6 rounded-full bg-card" />
      </span>
    </button>
  );
}

/** Ligne de case à cocher (Point décisif, Inscriptions). */
export function CheckRow({
  label,
  hint,
  checked,
  onChange,
  disabled,
  badge,
  last,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  badge?: ReactNode;
  last?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className={`flex items-center gap-3 px-4 py-3 ${last ? "" : "border-b border-line-subtle"} ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <span className="flex grow flex-col">
        <span className="flex items-center gap-2 text-[15px] font-semibold">
          {label} {badge}
        </span>
        {hint && <span className="text-[13px] text-muted">{hint}</span>}
      </span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.checked)}
        className="size-6 shrink-0 accent-accent"
      />
    </label>
  );
}
