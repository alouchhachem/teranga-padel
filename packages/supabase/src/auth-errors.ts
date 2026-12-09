import { isAuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";

/**
 * Catégorie d'une erreur d'authentification : permet à l'interface de proposer
 * une action adaptée (ex. renvoyer le lien de confirmation).
 */
export type AuthErrorKind =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "user_already_exists"
  | "rate_limited"
  | "weak_password"
  | "same_password"
  | "link_expired"
  | "email_invalid"
  | "email_not_allowed"
  | "signup_disabled"
  | "session_missing"
  | "unavailable"
  | "unknown";

/** `message` : clé traduisible, à afficher avec `translateMessage` (@tournois/core). */
export type AuthErrorInfo = { kind: AuthErrorKind; message: string };

/** Message de chaque catégorie : clé traduisible de `@tournois/i18n` (`errors.auth.<catégorie>`). */
export const AUTH_ERROR_MESSAGES = Object.fromEntries(
  ([
    "invalid_credentials",
    "email_not_confirmed",
    "user_already_exists",
    "rate_limited",
    "weak_password",
    "same_password",
    "link_expired",
    "email_invalid",
    "email_not_allowed",
    "signup_disabled",
    "session_missing",
    "unavailable",
    "unknown",
  ] as const).map((kind) => [kind, `errors.auth.${kind}`]),
) as Record<AuthErrorKind, string>;

const CODE_TO_KIND: Partial<Record<string, AuthErrorKind>> = {
  invalid_credentials: "invalid_credentials",
  email_not_confirmed: "email_not_confirmed",
  user_already_exists: "user_already_exists",
  email_exists: "user_already_exists",
  identity_already_exists: "user_already_exists",
  over_request_rate_limit: "rate_limited",
  over_email_send_rate_limit: "rate_limited",
  weak_password: "weak_password",
  same_password: "same_password",
  otp_expired: "link_expired",
  email_address_invalid: "email_invalid",
  email_address_not_authorized: "email_not_allowed",
  signup_disabled: "signup_disabled",
  email_provider_disabled: "signup_disabled",
  flow_state_expired: "link_expired",
  flow_state_not_found: "link_expired",
  session_not_found: "session_missing",
  session_expired: "session_missing",
  refresh_token_not_found: "session_missing",
  request_timeout: "unavailable",
  hook_timeout: "unavailable",
  hook_timeout_after_retry: "unavailable",
  unexpected_failure: "unavailable",
};

/** Classe une erreur renvoyée par Supabase Auth (ou levée par fetch). */
export function getAuthErrorKind(error: unknown): AuthErrorKind {
  if (!error) return "unknown";
  // Réseau coupé, serveur injoignable, réponse 5xx/0 : AuthRetryableFetchError.
  if (isAuthRetryableFetchError(error)) return "unavailable";
  if (isAuthError(error)) {
    const byCode = error.code ? CODE_TO_KIND[error.code] : undefined;
    if (byCode) return byCode;
    if (error.name === "AuthSessionMissingError") return "session_missing";
    if (error.name === "AuthWeakPasswordError") return "weak_password";
    if (error.status === 429) return "rate_limited";
    if (error.status === 0 || (error.status ?? 0) >= 500) return "unavailable";
    // Anciennes versions du serveur : pas de code, seulement un message anglais.
    const message = error.message.toLowerCase();
    if (message.includes("invalid login credentials")) return "invalid_credentials";
    if (message.includes("email not confirmed")) return "email_not_confirmed";
    if (message.includes("already registered")) return "user_already_exists";
    if (message.includes("rate limit")) return "rate_limited";
    return "unknown";
  }
  // fetch lui-même a échoué (TypeError « Failed to fetch » / « Network request failed »).
  if (error instanceof TypeError) return "unavailable";
  return "unknown";
}

/** Transforme une erreur Supabase Auth en message compréhensible (clé traduisible). */
export function getAuthError(error: unknown): AuthErrorInfo {
  const kind = getAuthErrorKind(error);
  return { kind, message: AUTH_ERROR_MESSAGES[kind] };
}

/**
 * Inscription avec confirmations activées : pour ne pas révéler les adresses existantes,
 * Supabase répond « succès » avec un utilisateur sans identité quand l'e-mail est déjà pris.
 */
export function isExistingUserSignUp(user: { identities?: unknown[] | null } | null | undefined) {
  return !!user && Array.isArray(user.identities) && user.identities.length === 0;
}
