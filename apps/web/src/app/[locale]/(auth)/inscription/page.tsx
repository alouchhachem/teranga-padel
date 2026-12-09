import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { safeNextPath } from "@tournois/core";
import { SignUpForm } from "@/components/auth/forms";
import { GoogleSignIn, OrSeparator } from "@/components/auth/google";
import { AuthFooter, AuthHeading, BackLink } from "@/components/auth/ui";
import { pageMetadata } from "@/lib/i18n-server";

export async function generateMetadata() {
  const t = await getTranslations("auth.meta");
  return pageMetadata("/inscription", t("signUp"));
}

/**
 * Inscription (maquette Auth-Inscription). `?suivant=` : page rouverte une fois le compte confirmé ; `?email=` :
 * adresse pré-remplie (« Créer mon compte » après une inscription à un tournoi sans compte).
 */
export default function SignUpPage({ searchParams }: PageProps<"/[locale]/inscription">) {
  const t = useTranslations("auth.signUp");
  return (
    <div className="flex flex-1 flex-col gap-[18px]">
      <BackLink href="/connexion" />
      <AuthHeading title={t("title")} subtitle={t("subtitle")} />
      <Suspense
        fallback={
          <>
            <GoogleSignIn terms />
            <OrSeparator />
            <SignUpForm />
          </>
        }
      >
        <SignUp searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SignUp({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("auth.signUp");
  const params = await searchParams;
  const next = safeNextPath(params.suivant);
  const email = typeof params.email === "string" && params.email.length <= 254 ? params.email : "";
  return (
    <>
      <GoogleSignIn next={next} terms />
      <OrSeparator />
      <SignUpForm next={next} email={email} />
      <AuthFooter
        text={t("hasAccount")}
        href={next ? `/connexion?${new URLSearchParams({ suivant: next })}` : "/connexion"}
        linkLabel={t("signIn")}
      />
    </>
  );
}
