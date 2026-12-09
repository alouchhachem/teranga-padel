import "server-only";
import { getLocale } from "next-intl/server";
import { connection } from "next/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

/** Utilisateur connecté, réduit à ce dont les pages ont besoin. */
export type CurrentUser = {
  id: string;
  email: string;
  displayName: string;
  /** Session ouverte sans compte par un lien d'équipe (arbitre, co-organisateur) */
  anonymous: boolean;
};

/**
 * Mode démo, réservé au développement (`next dev`) : `TERANGA_PADEL_DEMO_SESSION=1` simule un
 * utilisateur connecté pour afficher l'espace connecté sans backend Supabase.
 * Jamais actif en production (NODE_ENV vaut alors « production »).
 */
export const DEMO_SESSION_ENABLED =
  process.env.NODE_ENV === "development" && process.env.TERANGA_PADEL_DEMO_SESSION === "1";

const DEMO_USER: CurrentUser = {
  id: "00000000-0000-4000-8000-000000000000",
  email: "alex@exemple.fr",
  displayName: "Alex Martin",
  anonymous: false,
};

/**
 * Lit la session (cookies) et vérifie le jeton avec getClaims. Renvoie `null` sans session
 * valide, ou si le service d'authentification est injoignable.
 * Lecture de requête : à appeler sous un <Suspense> (cacheComponents).
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  // Lecture au moment de la requête : la vérification du jeton dépend de l'heure (expiration).
  await connection();
  if (DEMO_SESSION_ENABLED) return DEMO_USER;
  const supabase = await createClient();
  let claims;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data) return null;
    claims = data.claims;
  } catch {
    return null;
  }
  const email = typeof claims.email === "string" ? claims.email : "";
  const metaName = claims.user_metadata?.display_name;
  let displayName =
    typeof metaName === "string" && metaName.trim() ? metaName.trim() : email.split("@")[0] || "—";
  try {
    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", claims.sub)
      .maybeSingle();
    if (profile?.display_name) displayName = profile.display_name;
  } catch {
    // Profil indisponible : on garde le nom des métadonnées.
  }
  return { id: claims.sub, email, displayName, anonymous: claims.is_anonymous === true };
}

/**
 * Utilisateur avec un vrai compte : une session anonyme (entrée par un lien d'équipe) n'a pas accès aux
 * fonctions de compte (suivre, pronostics, inscriptions, suggestions) et compte ici comme un visiteur.
 */
export async function getAccountUser(): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  return user && !user.anonymous ? user : null;
}

/** Comme getCurrentUser, mais redirige vers /connexion (dans la langue de la page) sans session. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/connexion", locale: await getLocale() });
  return user;
}
