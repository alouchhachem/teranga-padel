import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { NewPasswordForm } from "@/components/auth/forms";
import { AuthHeading } from "@/components/auth/ui";
import { requireUser } from "@/lib/auth";

export async function generateMetadata() {
  const t = await getTranslations("auth.meta");
  return { title: t("newPassword") };
}

/**
 * Choix d'un nouveau mot de passe, ouvert par le lien de récupération (/auth/confirm a
 * déjà ouvert la session). Protégé par le proxy, et revérifié ici côté serveur.
 */
export default function NewPasswordPage() {
  const t = useTranslations("auth.newPassword");
  return (
    <div className="flex flex-1 flex-col gap-[22px]">
      <AuthHeading title={t("title")} subtitle={t("subtitle")} />
      <Suspense fallback={<NewPasswordForm />}>
        <Guarded />
      </Suspense>
    </div>
  );
}

async function Guarded() {
  await requireUser();
  return <NewPasswordForm />;
}
