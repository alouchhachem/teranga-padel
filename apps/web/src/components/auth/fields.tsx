"use client";

import { useTranslations } from "next-intl";
import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { bigButtonPrimary } from "./ui";

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> & {
  label: string;
  error?: string;
  type?: "text" | "email" | "password";
};

/** Champ des maquettes : libellé, champ arrondi, message d'erreur dessous. */
export function TextField({ label, error, type = "text", ...input }: TextFieldProps) {
  const id = useId();
  const errorId = `${id}-erreur`;
  const t = useTranslations("auth.fields");
  const [visible, setVisible] = useState(false);
  const password = type === "password";
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <span className="relative flex">
        <input
          id={id}
          type={password && visible ? "text" : type}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          className={`h-[52px] w-full rounded-[14px] border bg-card px-4 text-base text-foreground outline-none transition placeholder:text-placeholder focus:border-accent ${password ? "pr-28" : ""} ${error ? "border-danger" : "border-field"}`}
          {...input}
        />
        {password && (
          <button
            type="button"
            onClick={() => setVisible((value) => !value)}
            aria-label={visible ? t("hidePassword") : t("showPassword")}
            className="absolute top-1 right-1 h-11 rounded-[10px] px-3 text-sm font-semibold text-accent hover:bg-accent/5 focus-visible:outline-2 focus-visible:outline-accent"
          >
            {visible ? t("hide") : t("show")}
          </button>
        )}
      </span>
      {error && (
        <p id={errorId} className="text-[13px] leading-[18px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Case à cocher (conditions d'utilisation). */
export function Checkbox({
  name,
  checked,
  onChange,
  error,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  children: ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-erreur`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex items-start gap-2.5 py-1 text-sm text-muted">
        <input
          id={id}
          name={name}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          className="size-[22px] shrink-0 accent-accent"
        />
        <span>{children}</span>
      </label>
      {error && (
        <p id={errorId} className="text-[13px] leading-[18px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Bouton d'envoi : désactivé pendant l'action. */
export function SubmitButton({ children, pending: forcedPending }: { children: ReactNode; pending?: boolean }) {
  const t = useTranslations("common");
  const { pending } = useFormStatus();
  const busy = pending || !!forcedPending;
  return (
    <button type="submit" disabled={busy} aria-busy={busy} className={bigButtonPrimary}>
      {busy ? t("busy") : children}
    </button>
  );
}

/** Message global du formulaire (erreur du serveur ou réussite). */
export function FormMessage({
  message,
  tone = "error",
  children,
}: {
  message?: string;
  tone?: "error" | "success";
  children?: ReactNode;
}) {
  if (!message) return null;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex flex-col gap-1.5 rounded-[14px] border bg-card p-3.5 text-sm ${tone === "error" ? "border-danger text-danger" : "border-accent text-accent"}`}
    >
      <p>{message}</p>
      {children}
    </div>
  );
}
