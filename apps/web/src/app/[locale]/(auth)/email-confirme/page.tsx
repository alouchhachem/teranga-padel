import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { MailIcon, StatusBadge, bigButtonPrimary } from "@/components/auth/ui";
import { Link } from "@/i18n/navigation";

export async function generateMetadata() {
  const t = await getTranslations("auth.meta");
  return { title: t("emailConfirmed") };
}

/** Adresse confirmée, mais lien ouvert sur un autre appareil : il reste à se connecter. */
export default function EmailConfirmedPage() {
  const t = useTranslations("auth.emailConfirmed");
  const common = useTranslations("common");
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[18px] py-10 text-center">
      <StatusBadge>
        <MailIcon className="text-accent" />
      </StatusBadge>
      <h1 className="font-display text-[32px] leading-[1.05]">{t("title")}</h1>
      <p className="max-w-[300px] text-base text-muted">{t("text")}</p>
      <div className="mt-6 flex w-full flex-col gap-3">
        <Link href="/connexion" className={bigButtonPrimary}>
          {common("signIn")}
        </Link>
      </div>
    </div>
  );
}
