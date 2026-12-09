"use server";

import { getLocale } from "next-intl/server";
import { cookies, headers } from "next/headers";
import { redirect as redirectExternal } from "next/navigation";
import {
  NEXT_PATH_COOKIE,
  safeNextPath,
  forgotPasswordSchema,
  newPasswordSchema,
  signInSchema,
  signUpSchema,
  validateForm,
} from "@tournois/core";
import {
  AUTH_ERROR_MESSAGES,
  OAUTH_ERROR_MESSAGES,
  OAUTH_PROVIDER,
  getAuthError,
  isExistingUserSignUp,
  type AuthErrorInfo,
} from "@tournois/supabase";
import { isLocale, type Locale } from "@tournois/i18n";
import { redirect } from "@/i18n/navigation";
import { DEMO_SESSION_ENABLED } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * État renvoyé aux formulaires (useActionState). Les messages sont des clés traduisibles
 * (`translateMessage`), affichées dans la langue de la page.
 */
export type AuthFormState = {
  fieldErrors?: Record<string, string>;
  error?: AuthErrorInfo;
  /** Message de réussite (ex. lien renvoyé) */
  notice?: string;
} | null;

/** Langue de la page qui a envoyé le formulaire (champ caché), sinon celle de la requête. */
async function formLocale(formData?: FormData): Promise<Locale> {
  const value = formData?.get("locale");
  if (isLocale(value)) return value;
  return (await getLocale()) as Locale;
}

/** Redirige vers une page du site, dans la langue du formulaire (« /de/mon-espace »). */
function go(href: string, locale: Locale): never {
  return redirect({ href, locale });
}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/**
 * Adresse de la route qui vérifie les liens des e-mails, sur le domaine courant.
 * Sans paramètre : le modèle d'e-mail y ajoute « ?token_hash=… ».
 */
async function requestOrigin() {
  const h = await headers();
  return (
    h.get("origin") ??
    (h.get("host") ? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}` : null) ??
    "http://127.0.0.1:3000"
  );
}

async function confirmUrl(recovery = false) {
  const origin = await requestOrigin();
  // Chemin sans paramètre : Supabase (ou nos modèles d'e-mail) ajoute « ?code=… » / « ?token_hash=… ».
  return `${origin}/auth/confirm${recovery ? "/recuperation" : ""}`;
}

/** Cookie de retour (« ?suivant= ») : rouvert par /auth/confirm après la confirmation de l'e-mail ou le retour de Google. */
const NEXT_COOKIE_OPTIONS = { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 7 } as const;

const emailSentUrl =(email: string, type: "inscription" | "recuperation") =>
  `/email-envoye?${new URLSearchParams({ email, type })}`;

export async function signIn(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = validateForm(signInSchema, {
    email: text(formData, "email"),
    password: text(formData, "password"),
  });
  if (!result.success) return { fieldErrors: result.errors };

  const locale = await formLocale(formData);
  const supabase = await createClient();
  try {
    const { data, error } = await supabase.auth.signInWithPassword(result.data);
    if (error) return { error: getAuthError(error) };
    // La langue de la connexion devient celle du compte (e-mails) ; sans effet bloquant si l'écriture échoue.
    if (data.user) await supabase.from("profiles").update({ locale }).eq("id", data.user.id);
  } catch (error) {
    return { error: getAuthError(error) };
  }
  // Retour à la page d'origine (ex. formulaire d'inscription à un tournoi).
  go(safeNextPath(formData.get("suivant")) ?? "/mon-espace", locale);
}

export async function signUp(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = validateForm(signUpSchema, {
    displayName: text(formData, "displayName"),
    email: text(formData, "email"),
    password: text(formData, "password"),
    acceptTerms: formData.get("acceptTerms") === "on",
  });
  if (!result.success) return { fieldErrors: result.errors };

  const locale = await formLocale(formData);
  const supabase = await createClient();
  let needsConfirmation = true;
  try {
    const { data, error } = await supabase.auth.signUp({
      email: result.data.email,
      password: result.data.password,
      options: {
        // `locale` : langue du profil et des e-mails (modèles de supabase/templates).
        data: { display_name: result.data.displayName, locale },
        emailRedirectTo: await confirmUrl(),
      },
    });
    if (error) return { error: getAuthError(error) };
    if (isExistingUserSignUp(data.user)) {
      return { error: { kind: "user_already_exists", message: AUTH_ERROR_MESSAGES.user_already_exists } };
    }
    needsConfirmation = !data.session;
  } catch (error) {
    return { error: getAuthError(error) };
  }
  const next = safeNextPath(formData.get("suivant"));
  if (needsConfirmation && next) {
    // Après le clic sur le lien de confirmation, /auth/confirm rouvrira cette page.
    (await cookies()).set(NEXT_PATH_COOKIE, next, NEXT_COOKIE_OPTIONS);
  }
  go(needsConfirmation ? emailSentUrl(result.data.email, "inscription") : (next ?? "/mon-espace"), locale);
}

/**
 * « Continuer avec Google » (PKCE) : Supabase prépare l'adresse de l'écran Google et garde le vérificateur PKCE
 * dans un cookie (`sb-…-auth-token-code-verifier`), puis le navigateur part vers Google. Retour sur /auth/confirm
 * avec `?code=…` (adresses autorisées dans Supabase : `<site>/**`), où `fournisseur=google` choisit le traitement
 * et `langue` la langue du profil ; la page d'origine (`suivant`) est gardée dans le cookie de retour.
 */
export async function signInWithGoogle(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const locale = await formLocale(formData);
  let url: string;
  try {
    const supabase = await createClient();
    const query = new URLSearchParams({ fournisseur: OAUTH_PROVIDER, langue: locale });
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: OAUTH_PROVIDER,
      options: {
        redirectTo: `${await requestOrigin()}/auth/confirm?${query}`,
        skipBrowserRedirect: true,
        // Choix du compte Google à chaque fois (appareil partagé, plusieurs comptes).
        queryParams: { prompt: "select_account" },
      },
    });
    if (error) return { error: getAuthError(error) };
    if (!data.url) return { error: { kind: "unknown", message: OAUTH_ERROR_MESSAGES.failed } };
    url = data.url;
  } catch (error) {
    return { error: getAuthError(error) };
  }
  const next = safeNextPath(formData.get("suivant"));
  const jar = await cookies();
  // Sans page d'origine, un ancien cookie (inscription par e-mail commencée ailleurs) ne doit pas servir ici.
  if (next) jar.set(NEXT_PATH_COOKIE, next, NEXT_COOKIE_OPTIONS);
  else jar.delete(NEXT_PATH_COOKIE);
  redirectExternal(url);
}

export async function requestPasswordReset(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = validateForm(forgotPasswordSchema, { email: text(formData, "email") });
  if (!result.success) return { fieldErrors: result.errors };

  const locale = await formLocale(formData);
  const supabase = await createClient();
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(result.data.email, {
      redirectTo: await confirmUrl(true),
    });
    if (error) return { error: getAuthError(error) };
  } catch (error) {
    return { error: getAuthError(error) };
  }
  go(emailSentUrl(result.data.email, "recuperation"), locale);
}

/** Renvoie le lien de confirmation (inscription) ou de nouveau mot de passe (récupération). */
export async function resendLink(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = validateForm(forgotPasswordSchema, { email: text(formData, "email") });
  if (!result.success) return { error: { kind: "unknown", message: "errors.auth.missingEmail" } };
  const recovery = text(formData, "type") === "recuperation";
  const locale = await formLocale(formData);

  const supabase = await createClient();
  try {
    const redirectTo = await confirmUrl(recovery);
    const { error } = recovery
      ? await supabase.auth.resetPasswordForEmail(result.data.email, { redirectTo })
      : await supabase.auth.resend({
          type: "signup",
          email: result.data.email,
          options: { emailRedirectTo: redirectTo },
        });
    if (error) return { error: getAuthError(error) };
  } catch (error) {
    return { error: getAuthError(error) };
  }
  // Depuis la page de connexion (e-mail non confirmé) : on affiche l'écran « E-mail envoyé ».
  if (text(formData, "from") === "connexion") go(emailSentUrl(result.data.email, "inscription"), locale);
  return { notice: "auth.emailSent.resent" };
}

export async function updatePassword(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const result = validateForm(newPasswordSchema, {
    password: text(formData, "password"),
    confirmPassword: text(formData, "confirmPassword"),
  });
  if (!result.success) return { fieldErrors: result.errors };

  const locale = await formLocale(formData);
  const supabase = await createClient();
  try {
    // Revérifie la session dans l'action : on ne se fie pas au client.
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims) {
      return { error: { kind: "session_missing", message: AUTH_ERROR_MESSAGES.session_missing } };
    }
    const { error } = await supabase.auth.updateUser({ password: result.data.password });
    if (error) return { error: getAuthError(error) };
  } catch (error) {
    return { error: getAuthError(error) };
  }
  go("/mon-espace", locale);
}

export async function signOut(formData?: FormData) {
  const locale = await formLocale(formData);
  if (!DEMO_SESSION_ENABLED) {
    const supabase = await createClient();
    // scope « local » : supprime les cookies même si le serveur est injoignable.
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  }
  go("/", locale);
}
