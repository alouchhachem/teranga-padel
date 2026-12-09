import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { FALLBACK_LOCALE } from "@tournois/i18n";
import { routing } from "@/i18n/routing";
import { accessRedirect, applySessionCookies, refreshSession } from "@/lib/supabase/proxy";

const handleI18nRouting = createMiddleware(routing);

/**
 * Langue non prise en charge par le navigateur → anglais (et non le français, langue par défaut des
 * adresses) : l'anglais est ajouté en dernier choix à l'en-tête Accept-Language. Sans en-tête
 * (robots d'indexation), on garde les pages françaises sans préfixe.
 */
function withEnglishFallback(request: NextRequest): NextRequest {
  const header = request.headers.get("accept-language");
  if (header && header.trim()) request.headers.set("accept-language", `${header}, ${FALLBACK_LOCALE};q=0.001`);
  return request;
}

/**
 * À chaque requête :
 * 1. rafraîchit la session Supabase (cookies) ;
 * 2. applique les redirections d'accès (/mon-espace protégé…) dans la langue de l'adresse ;
 * 3. choisit la langue (préfixe d'adresse, cookie NEXT_LOCALE, puis Accept-Language) avec next-intl.
 * Les liens d'e-mail (/auth/confirm…) et les routes d'API (/api/…) ne passent pas par l'étape 3.
 */
export async function proxy(request: NextRequest) {
  const session = await refreshSession(request);
  if (request.nextUrl.pathname.startsWith("/auth/") || request.nextUrl.pathname.startsWith("/api/")) {
    return applySessionCookies(NextResponse.next({ request }), session);
  }
  const redirect = accessRedirect(request, session.signedIn, session.anonymous);
  if (redirect) return applySessionCookies(redirect, session);
  return applySessionCookies(handleI18nRouting(withEnglishFallback(request)), session);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest)$).*)"],
};
