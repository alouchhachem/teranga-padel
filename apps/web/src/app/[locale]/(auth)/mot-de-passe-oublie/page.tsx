import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { ForgotPasswordForm } from "@/components/auth/forms";
import { AuthFooter, AuthHeading, BackLink } from "@/components/auth/ui";
import { pageMetadata } from "@/lib/i18n-server";

export async function generateMetadata() {
  const t = await getTranslations("auth.meta");
  return pageMetadata("/mot-de-passe-oublie", t("forgot"));
}

/** Demande de lien pour un nouveau mot de passe (maquette Auth-MotDePasse). */
export default function ForgotPasswordPage() {
  const t = useTranslations("auth.forgot");
  return (
    <div className="flex flex-1 flex-col gap-[22px]">
      <BackLink href="/connexion" />
      <AuthHeading title={t("title")} subtitle={t("subtitle")} />
      <ForgotPasswordForm />
      <AuthFooter text={t("remember")} href="/connexion" linkLabel={t("signIn")} />
    </div>
  );
}
