import type { EmailOtpType, User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { NEXT_PATH_COOKIE, safeNextPath } from "@tournois/core";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, localeFromAcceptLanguage, localizedPath, type Locale } from "@tournois/i18n";
import { OAUTH_PROVIDER, completeOAuthProfile, getOAuthErrorKind } from "@tournois/supabase";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES: readonly EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

/**
 * Langue de la page où mène le lien : celle choisie sur ce navigateur (cookie), sinon celle du compte
 * (métadonnée `locale` envoyée à l'inscription, comme pour l'e-mail), sinon celle du navigateur.
 */
function linkLocale(request: NextRequest, user?: User | null): Locale {
  const cookie = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(cookie)) return cookie;
  const account = user?.user_metadata?.locale;
  if (isLocale(account)) return account;
  const header = request.headers.get("accept-language");
  return header ? localeFromAcceptLanguage(header) : DEFAULT_LOCALE;
}

/**
 * Traite le lien reçu par e-mail. Deux formats sont acceptés :
 * - lien standard de Supabase (e-mails par défaut) : `?code=…` (PKCE), ou `?error=…` si le lien a expiré ;
 * - lien de nos modèles personnalisés (`supabase/templates`) : `?token_hash=…&type=…`.
 * `recovery` vaut vrai pour /auth/confirm/recuperation (lien « mot de passe oublié »).
 * La route est hors du segment de langue (l'adresse des e-mails ne change pas) : elle redirige vers
 * la page dans la bonne langue (« /de/mon-espace »).
 */
export async function handleEmailLink(request: NextRequest, recovery: boolean) {
  const { searchParams } = request.nextUrl;
  if (!recovery && searchParams.get("fournisseur") === OAUTH_PROVIDER) return handleOAuthReturn(request);
  let user: User | null = null;
  const go = (pathname: string) => {
    const url = request.nextUrl.clone();
    url.pathname = localizedPath(linkLocale(request, user), pathname);
    url.search = "";
    return NextResponse.redirect(url);
  };
  // Inscription commencée depuis un lien (formulaire d'un tournoi) : on y retourne.
  const next = recovery ? null : safeNextPath(request.cookies.get(NEXT_PATH_COOKIE)?.value);
  const success = () => {
    if (!next) return go(recovery ? "/nouveau-mot-de-passe" : "/mon-espace");
    const response = go(next);
    response.cookies.delete(NEXT_PATH_COOKIE);
    return response;
  };

  if (searchParams.get("error")) return go("/lien-invalide");

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");

  try {
    const supabase = await createClient();
    if (tokenHash && type && OTP_TYPES.includes(type)) {
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) return go("/lien-invalide");
      user = data.user;
      return type === "recovery" ? go("/nouveau-mot-de-passe") : success();
    }
    if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        user = data.user;
        return success();
      }
      // Lien ouvert dans un autre navigateur que celui de l'inscription : Supabase a déjà
      // confirmé l'adresse, mais ne peut pas ouvrir la session ici. On invite à se connecter.
      return go(recovery ? "/lien-invalide" : "/email-confirme");
    }
  } catch {
    return go("/lien-invalide");
  }
  return go("/lien-invalide");
}

/**
 * Retour de « Continuer avec Google » (`/auth/confirm?fournisseur=google&langue=…`, ajouté par l'action
 * `signInWithGoogle`). Supabase y ajoute `?code=…` (PKCE, échangé ici avec le vérificateur gardé en cookie) ou
 * `?error=…&error_code=…` (annulation, compte désactivé…). Réussite : profil complété (langue de la page, nom
 * Google s'il était vide) puis page d'origine (cookie de retour) ou Mon espace. Échec : connexion avec le message
 * (`?erreur=<catégorie>`), en gardant la page d'origine.
 */
async function handleOAuthReturn(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const langue = searchParams.get("langue");
  const locale = isLocale(langue) ? langue : linkLocale(request);
  const next = safeNextPath(request.cookies.get(NEXT_PATH_COOKIE)?.value);
  const redirectTo = (target: string) => {
    const [pathname, search = ""] = target.split("?");
    const url = request.nextUrl.clone();
    url.pathname = localizedPath(locale, pathname);
    url.search = search ? `?${search}` : "";
    url.hash = "";
    // Fragment vide : sinon le navigateur garderait celui de Supabase (« #error=… ») sur la page suivante.
    return NextResponse.redirect(`${url}#`);
  };
  const fail = (params: { error?: string | null; error_code?: string | null; error_description?: string | null }) => {
    const query = new URLSearchParams({ erreur: getOAuthErrorKind(params) });
    if (next) query.set("suivant", next);
    return redirectTo(`/connexion?${query}`);
  };

  if (searchParams.get("error")) {
    return fail({
      error: searchParams.get("error"),
      error_code: searchParams.get("error_code"),
      error_description: searchParams.get("error_description"),
    });
  }
  const code = searchParams.get("code");
  if (!code) return fail({});
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) return fail({ error_code: error?.code ?? null });
    await completeOAuthProfile(supabase, data.user, locale);
  } catch {
    return fail({});
  }
  const response = redirectTo(next ?? "/mon-espace");
  if (next) response.cookies.delete(NEXT_PATH_COOKIE);
  return response;
}
