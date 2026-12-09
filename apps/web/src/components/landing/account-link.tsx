import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth";

const className =
  "rounded-full bg-accent px-4 py-2 text-sm font-semibold whitespace-nowrap text-on-accent transition hover:brightness-110";

/** Lien du visiteur : « Se connecter ». Aussi affiché pendant la lecture de la session. */
export function SignInLink() {
  const t = useTranslations("common");
  return (
    <Link href="/connexion" className={className}>
      {t("signIn")}
    </Link>
  );
}

/**
 * « Mon espace » si l'utilisateur est connecté, sinon « Se connecter ».
 * Lit les cookies : à placer sous un <Suspense> pour que la vitrine reste statique.
 */
export async function AccountLink() {
  const user = await getCurrentUser();
  if (!user) return <SignInLink />;
  const t = await getTranslations("common");
  return (
    <Link href="/mon-espace" className={className}>
      {t("mySpace")}
    </Link>
  );
}
