"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState, type FormEvent } from "react";
import {
  forgotPasswordSchema,
  newPasswordSchema,
  signInSchema,
  signUpSchema,
  validateForm,
} from "@tournois/core";
import {
  requestPasswordReset,
  resendLink,
  signIn,
  signUp,
  updatePassword,
  type AuthFormState,
} from "@/lib/auth-actions";
import { Link } from "@/i18n/navigation";
import { useErrorText } from "@/lib/i18n";
import { Checkbox, FormMessage, SubmitButton, TextField } from "./fields";
import { bigButtonOutline } from "./ui";

type Schema = Parameters<typeof validateForm>[0];

/**
 * Valide le formulaire côté client (mêmes schémas zod que le serveur) avant d'appeler
 * l'action : en cas d'erreur, l'envoi est annulé et les messages s'affichent sous les champs.
 */
function useFormValidation(
  schema: Schema,
  toValues: (data: FormData) => Record<string, unknown>,
  state: AuthFormState,
) {
  const errorText = useErrorText();
  const [clientErrors, setClientErrors] = useState<Record<string, string> | null>(null);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    const result = validateForm(schema, toValues(new FormData(event.currentTarget)));
    if (result.success) {
      setClientErrors(null);
    } else {
      event.preventDefault();
      setClientErrors(result.errors as Record<string, string>);
    }
  };
  // Erreurs du client tant qu'elles existent, sinon celles renvoyées par le serveur (clés traduites ici).
  const keys: Record<string, string> = clientErrors ?? state?.fieldErrors ?? {};
  const errors = Object.fromEntries(Object.entries(keys).map(([name, key]) => [name, errorText(key)])) as Record<string, string>;
  const error = clientErrors ? undefined : state?.error;
  const serverError = error ? { kind: error.kind, message: errorText(error.message) } : undefined;
  return { onSubmit, errors, serverError };
}

const field = (data: FormData, name: string) => String(data.get(name) ?? "");

/** Langue courante, envoyée aux actions (inscription, redirections). */
function LocaleField() {
  return <input type="hidden" name="locale" value={useLocale()} />;
}

export function SignInForm({ next, email: initialEmail = "" }: { next?: string | null; email?: string }) {
  const t = useTranslations("auth");
  const [state, action] = useActionState(signIn, null);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const { onSubmit, errors, serverError } = useFormValidation(
    signInSchema,
    (data) => ({ email: field(data, "email"), password: field(data, "password") }),
    state,
  );

  return (
    <>
      <form action={action} onSubmit={onSubmit} noValidate className="flex flex-col gap-3.5">
        {next && <input type="hidden" name="suivant" value={next} />}
        <LocaleField />
        <TextField
          label={t("fields.email")}
          name="email"
          type="email"
          autoComplete="email"
          placeholder={t("fields.emailPlaceholder")}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
        />
        <TextField
          label={t("fields.password")}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <Link
          href="/mot-de-passe-oublie"
          className="self-end py-1 text-sm font-semibold text-accent hover:underline"
        >
          {t("signIn.forgot")}
        </Link>
        {serverError?.kind !== "email_not_confirmed" && <FormMessage message={serverError?.message} />}
        <SubmitButton>{t("signIn.submit")}</SubmitButton>
      </form>
      {serverError?.kind === "email_not_confirmed" && (
        <div className="mt-3.5">
          <ResendConfirmation email={email} message={serverError.message} />
        </div>
      )}
    </>
  );
}

/** E-mail non confirmé (page de connexion) : proposer de renvoyer le lien. */
function ResendConfirmation({ email, message }: { email: string; message: string }) {
  const t = useTranslations("auth.emailSent");
  const errorText = useErrorText();
  const [state, action, pending] = useActionState(resendLink, null);
  return (
    <form action={action} className="flex flex-col gap-3.5">
      <input type="hidden" name="email" value={email.trim()} />
      <input type="hidden" name="type" value="inscription" />
      <input type="hidden" name="from" value="connexion" />
      <LocaleField />
      <FormMessage message={state?.error ? errorText(state.error.message) : message} />
      <button type="submit" disabled={pending} className={bigButtonOutline}>
        {pending ? t("sending") : t("resend")}
      </button>
    </form>
  );
}

/** `email` : adresse pré-remplie (inscription sans compte → « Créer mon compte »). */
export function SignUpForm({ next, email = "" }: { next?: string | null; email?: string }) {
  const t = useTranslations("auth");
  const common = useTranslations("common");
  const [state, action] = useActionState(signUp, null);
  const [values, setValues] = useState({ displayName: "", email, password: "" });
  const [acceptTerms, setAcceptTerms] = useState(false);
  const { onSubmit, errors, serverError } = useFormValidation(
    signUpSchema,
    (data) => ({
      displayName: field(data, "displayName"),
      email: field(data, "email"),
      password: field(data, "password"),
      acceptTerms: data.get("acceptTerms") === "on",
    }),
    state,
  );
  const bind = (name: keyof typeof values) => ({
    name,
    value: values[name],
    onChange: (event: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [name]: event.target.value })),
    error: errors[name],
  });

  return (
    <form action={action} onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      {next && <input type="hidden" name="suivant" value={next} />}
      <LocaleField />
      <TextField label={t("fields.displayName")} autoComplete="name" placeholder={t("fields.displayNamePlaceholder")} maxLength={50} {...bind("displayName")} />
      <TextField label={t("fields.email")} type="email" autoComplete="email" placeholder={t("fields.emailPlaceholder")} {...bind("email")} />
      <TextField label={t("fields.password")} type="password" autoComplete="new-password" placeholder={t("fields.passwordPlaceholder")} {...bind("password")} />
      <Checkbox name="acceptTerms" checked={acceptTerms} onChange={setAcceptTerms} error={errors.acceptTerms}>
        {t.rich("signUp.terms", {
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
      <FormMessage message={serverError?.message}>
        {serverError?.kind === "user_already_exists" && (
          <span className="flex gap-4 font-semibold">
            <Link href="/connexion" className="text-accent hover:underline">{common("signIn")}</Link>
            <Link href="/mot-de-passe-oublie" className="text-accent hover:underline">{t("forgot.title")}</Link>
          </span>
        )}
      </FormMessage>
      <SubmitButton>{t("signUp.submit")}</SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm() {
  const t = useTranslations("auth");
  const [state, action] = useActionState(requestPasswordReset, null);
  const [email, setEmail] = useState("");
  const { onSubmit, errors, serverError } = useFormValidation(
    forgotPasswordSchema,
    (data) => ({ email: field(data, "email") }),
    state,
  );
  return (
    <form action={action} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <LocaleField />
      <TextField
        label={t("fields.email")}
        name="email"
        type="email"
        autoComplete="email"
        placeholder={t("fields.emailPlaceholder")}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        error={errors.email}
      />
      <FormMessage message={serverError?.message} />
      <SubmitButton>{t("forgot.submit")}</SubmitButton>
    </form>
  );
}

export function NewPasswordForm() {
  const t = useTranslations("auth");
  const [state, action] = useActionState(updatePassword, null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const { onSubmit, errors, serverError } = useFormValidation(
    newPasswordSchema,
    (data) => ({ password: field(data, "password"), confirmPassword: field(data, "confirmPassword") }),
    state,
  );
  return (
    <form action={action} onSubmit={onSubmit} noValidate className="flex flex-col gap-3.5">
      <LocaleField />
      <TextField
        label={t("fields.newPassword")}
        name="password"
        type="password"
        autoComplete="new-password"
        placeholder={t("fields.passwordPlaceholder")}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        error={errors.password}
      />
      <TextField
        label={t("fields.confirmPassword")}
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        placeholder={t("fields.confirmPlaceholder")}
        value={confirmPassword}
        onChange={(event) => setConfirmPassword(event.target.value)}
        error={errors.confirmPassword}
      />
      <FormMessage message={serverError?.message} />
      <SubmitButton>{t("newPassword.submit")}</SubmitButton>
    </form>
  );
}

/** Bouton « Renvoyer le lien » de l'écran E-mail envoyé. */
export function ResendLinkForm({ email, type }: { email: string; type: "inscription" | "recuperation" }) {
  const t = useTranslations("auth.emailSent");
  const errorText = useErrorText();
  const [state, action, pending] = useActionState(resendLink, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="type" value={type} />
      <LocaleField />
      <button type="submit" disabled={pending} className={bigButtonOutline}>
        {pending ? t("sending") : t("resend")}
      </button>
      <FormMessage message={state?.error ? errorText(state.error.message) : undefined} />
      <FormMessage message={state?.notice ? errorText(state.notice) : undefined} tone="success" />
    </form>
  );
}
