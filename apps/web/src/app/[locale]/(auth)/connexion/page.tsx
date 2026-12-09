import { getTranslations } from "next-intl/server";
import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { safeNextPath } from "@tournois/core";
import { OAUTH_ERROR_MESSAGES, isOAuthErrorKind } from "@tournois/supabase";
import { SignInForm } from "@/components/auth/forms";
import { GoogleSignIn, OrSeparator } from "@/components/auth/google";
import { AuthFooter, AuthHeading, BackLink } from "@/components/auth/ui";
import { pageMetadata } from "@/lib/i18n-server";

export async function generateMetadata() {
  const t = await getTranslations("auth.meta");
  return pageMetadata("/connexion", t("signIn"));
}

/**
 * Connexion (maquette Auth-Connexion). Déjà connecté : le proxy redirige vers /mon-espace.
 * `?suivant=/t/…` : retour à cette page après la connexion (inscription à un tournoi par lien), par e-mail ou par
 * Google ; `?erreur=` : retour de Google en échec.
 */
export default function SignInPage({ searchParams }: PageProps<"/[locale]/connexion">) {
  const t = useTranslations("auth.signIn");
  return (
    <div className="flex flex-1 flex-col gap-[22px]">
      <BackLink href="/" />
      <Suspense
        fallback={
          <>
            <AuthHeading title={t("title")} subtitle={t("subtitle")} />
            <GoogleSignIn />
            <OrSeparator />
            <SignInForm />
          </>
        }
      >
        <SignIn searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SignIn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("auth.signIn");
  const params = await searchParams;
  const next = safeNextPath(params.suivant);
  // Retour de Google en échec (annulation, compte désactivé…) : message sous le bouton Google.
  const oauthError = isOAuthErrorKind(params.erreur) ? OAUTH_ERROR_MESSAGES[params.erreur] : null;
  return (
    <>
      <AuthHeading title={t("title")} subtitle={next ? t("subtitleNext") : t("subtitle")} />
      <GoogleSignIn next={next} error={oauthError} />
      <OrSeparator />
      <SignInForm next={next} />
      <AuthFooter
        text={t("noAccount")}
        href={next ? `/inscription?${new URLSearchParams({ suivant: next })}` : "/inscription"}
        linkLabel={t("createAccount")}
      />
    </>
  );
}
