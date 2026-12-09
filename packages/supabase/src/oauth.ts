import type { User } from "@supabase/supabase-js";
import type { TypedSupabaseClient } from "./client";

/**
 * Connexion par un fournisseur d'identité (« Continuer avec Google »), commune au site et à l'app.
 *
 * Le fournisseur est configuré dans le projet Supabase (identifiant client et secret saisis dans le tableau de bord,
 * jamais dans le code). Supabase Auth renvoie vers l'adresse de retour avec `?code=…` (PKCE) ou, en cas d'échec,
 * `?error=…&error_code=…&error_description=…` (vérifié sur le projet : paramètres de l'adresse, recopiés dans le
 * fragment).
 */
export const OAUTH_PROVIDER = "google" as const;

export type OAuthErrorKind = "cancelled" | "disabled" | "unverified" | "signup_disabled" | "failed";

/** Message de chaque erreur : clé traduisible de `@tournois/i18n` (`errors.oauth.<catégorie>`). */
export const OAUTH_ERROR_MESSAGES: Record<OAuthErrorKind, string> = {
  cancelled: "errors.oauth.cancelled",
  disabled: "errors.oauth.disabled",
  unverified: "errors.oauth.unverified",
  signup_disabled: "errors.oauth.signup_disabled",
  failed: "errors.oauth.failed",
};

const OAUTH_ERROR_KINDS = Object.keys(OAUTH_ERROR_MESSAGES) as OAuthErrorKind[];

export function isOAuthErrorKind(value: unknown): value is OAuthErrorKind {
  return typeof value === "string" && (OAUTH_ERROR_KINDS as string[]).includes(value);
}

type ParamValue = string | string[] | null | undefined;
const first = (value: ParamValue) => (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * Classe l'erreur renvoyée par Supabase Auth à l'adresse de retour :
 * - `error_code=user_banned` : compte désactivé (banni dans Supabase) ;
 * - `error_code=signup_disabled` : inscriptions fermées (nouveau compte refusé) ;
 * - `error_code=provider_email_needs_verification` : adresse Google non vérifiée ;
 * - `error=access_denied` sans code : la personne a annulé sur l'écran Google ;
 * - le reste (échange du code impossible, configuration…) : échec générique.
 */
export function getOAuthErrorKind(params: { error?: ParamValue; error_code?: ParamValue; error_description?: ParamValue }): OAuthErrorKind {
  const code = first(params.error_code);
  const description = first(params.error_description).toLowerCase();
  if (code === "user_banned" || description.includes("banned")) return "disabled";
  if (code === "signup_disabled" || description.includes("signups not allowed")) return "signup_disabled";
  if (code === "provider_email_needs_verification" || description.includes("unverified email")) return "unverified";
  if (first(params.error) === "access_denied" && !code) return "cancelled";
  return "failed";
}

const MAX_NAME = 50;

/** Nom donné par Google (`full_name`, sinon `name`), ramené aux règles du profil (2 à 50 caractères). */
export function providerDisplayName(user: Pick<User, "user_metadata">): string | null {
  const meta = user.user_metadata ?? {};
  const raw = [meta.full_name, meta.name].find((value) => typeof value === "string" && value.trim());
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ").slice(0, MAX_NAME).trim();
  return name.length >= 2 ? name : null;
}

/** Noms donnés par la base à un compte créé sans nom (`handle_new_user`) : début de l'e-mail, sinon « Joueur ». */
const DEFAULT_NAMES = ["Joueur", "Player", "Jugador", "Spieler", "Gracz", "Speler"];

export function isDefaultDisplayName(displayName: string, email: string | null | undefined): boolean {
  const local = (email ?? "").split("@")[0]?.trim().slice(0, MAX_NAME).trim() ?? "";
  return displayName === local || DEFAULT_NAMES.includes(displayName);
}

/**
 * Le nom affiché doit-il prendre le nom Google ? Seulement s'il est « vide », c'est-à-dire celui que la base
 * a donné faute de nom : aucun nom saisi à l'inscription (`display_name` des métadonnées), pas d'identité
 * e-mail / mot de passe, et le profil porte encore le nom par défaut. Un nom choisi n'est jamais remplacé.
 */
export function shouldUseProviderName(user: Pick<User, "user_metadata" | "identities" | "email">, profileName: string): boolean {
  const meta = user.user_metadata ?? {};
  if (typeof meta.display_name === "string" && meta.display_name.trim()) return false;
  if ((user.identities ?? []).some((identity) => identity.provider === "email")) return false;
  return isDefaultDisplayName(profileName, user.email);
}

/**
 * Après une connexion par Google : la langue du profil devient celle du site / de l'app (comme pour une connexion
 * par mot de passe ; Google ne la choisit pas) et le nom affiché prend le nom Google s'il était vide.
 * Sans effet bloquant : une écriture refusée laisse la connexion se poursuivre.
 */
export async function completeOAuthProfile(supabase: TypedSupabaseClient, user: User, locale: string | null): Promise<void> {
  try {
    const { data: profile } = await supabase.from("profiles").select("display_name, locale").eq("id", user.id).maybeSingle();
    if (!profile) return;
    const update: { locale?: string; display_name?: string } = {};
    if (locale && profile.locale !== locale) update.locale = locale;
    const name = providerDisplayName(user);
    if (name && name !== profile.display_name && shouldUseProviderName(user, profile.display_name)) update.display_name = name;
    if (Object.keys(update).length) await supabase.from("profiles").update(update).eq("id", user.id);
  } catch {
    // Réseau ou règles d'accès : le profil garde ses valeurs.
  }
}
