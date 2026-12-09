import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@tournois/core";
import { DEFAULT_LOCALE, localizedPath, splitLocalePath } from "@tournois/i18n";

/** Pages réservées aux utilisateurs connectés (chemins sans préfixe de langue). */
const PROTECTED_PATHS = ["/mon-espace", "/nouveau-mot-de-passe"];
/** Pages sans intérêt une fois connecté : redirection vers l'espace personnel. */
const GUEST_ONLY_PATHS = ["/connexion", "/inscription", "/mot-de-passe-oublie"];
/** Page de la personne entrée par lien, sans compte (session anonyme) : ses accès, « Quitter ». */
export const LINK_ACCESS_PATH = "/mon-acces";
/** Seules pages de « Mon espace » ouvertes à une session anonyme : le back-office d'un tournoi. */
const ANONYMOUS_ALLOWED = /^\/mon-espace\/tournois\/[0-9a-f-]{36}(\/|$)/;

const matches = (pathname: string, paths: string[]) =>
  paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));

type CookieToSet = { name: string; value: string; options?: Parameters<NextResponse["cookies"]["set"]>[2] };

export type SessionState = {
  signedIn: boolean;
  /** Session ouverte sans compte par un lien d'équipe (arbitre, co-organisateur) */
  anonymous: boolean;
  /** Cookies de session rafraîchis, à reposer sur la réponse finale (redirection ou page). */
  cookies: CookieToSet[];
};

/**
 * Rafraîchit le jeton de session : les nouveaux cookies sont écrits dans la requête (pour les Server
 * Components de cette même requête) et renvoyés pour être posés sur la réponse.
 */
export async function refreshSession(request: NextRequest): Promise<SessionState> {
  const cookies: CookieToSet[] = [];
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          cookies.push(...cookiesToSet);
        },
      },
    },
  );

  // Ne rien insérer entre createServerClient et getClaims().
  let signedIn = false;
  let anonymous = false;
  try {
    const { data } = await supabase.auth.getClaims();
    signedIn = !!data?.claims;
    anonymous = data?.claims?.is_anonymous === true;
  } catch {
    // Service d'authentification injoignable : on traite la requête comme anonyme.
  }
  if (process.env.NODE_ENV === "development" && process.env.TERANGA_PADEL_DEMO_SESSION === "1") {
    signedIn = true;
  }
  return { signedIn, anonymous, cookies };
}

/** Pose les cookies de session rafraîchis sur une réponse. */
export function applySessionCookies(response: NextResponse, session: SessionState): NextResponse {
  session.cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
  return response;
}

/**
 * Redirections d'accès (vérification optimiste : les pages revérifient côté serveur), dans la langue
 * de l'adresse : « /de/mon-espace » sans session → « /de/connexion ». Une session anonyme (entrée par un
 * lien d'équipe) n'ouvre que le back-office de ses tournois : le reste de « Mon espace » mène à sa page
 * d'accès ; elle peut toujours se connecter ou créer un compte.
 */
export function accessRedirect(request: NextRequest, signedIn: boolean, anonymous = false): NextResponse | null {
  const { locale, path } = splitLocalePath(request.nextUrl.pathname);
  const target = !signedIn && matches(path, PROTECTED_PATHS)
    ? "/connexion"
    : anonymous
      ? matches(path, PROTECTED_PATHS) && !ANONYMOUS_ALLOWED.test(path)
        ? LINK_ACCESS_PATH
        : null
      : signedIn && matches(path, GUEST_ONLY_PATHS)
        ? "/mon-espace"
        : null;
  if (!target) return null;

  const url = request.nextUrl.clone();
  // Déjà connecté sur /connexion?suivant=… : on va directement à la page demandée.
  const next = target === "/mon-espace" ? safeNextPath(request.nextUrl.searchParams.get("suivant")) : null;
  url.pathname = localizedPath(locale ?? DEFAULT_LOCALE, next ? next.split("?")[0] : target);
  url.search = next?.includes("?") ? next.slice(next.indexOf("?")) : "";
  // Page protégée ouverte sans session : retour sur cette page (et ses paramètres) après la connexion.
  if (target === "/connexion" && path.startsWith("/mon-espace/")) {
    url.search = `?${new URLSearchParams({ suivant: `${path}${request.nextUrl.search}` })}`;
  }
  return NextResponse.redirect(url);
}
