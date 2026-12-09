import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ResendLinkForm } from "@/components/auth/forms";
import { MailIcon, StatusBadge, bigButtonPrimary } from "@/components/auth/ui";
import { Link } from "@/i18n/navigation";

export async function generateMetadata() {
  const t = await getTranslations("auth.meta");
  return { title: t("emailSent") };
}

/**
 * « Confirmez votre e-mail » (maquette Auth-EmailEnvoye), après l'inscription
 * (`?type=inscription`) ou une demande de nouveau mot de passe (`?type=recuperation`).
 * Les paramètres d'URL sont lus sous un <Suspense> : le reste de la page reste statique.
 */
export default function EmailSentPage({ searchParams }: PageProps<"/[locale]/email-envoye">) {
  return (
    <div className="relative flex flex-1 flex-col">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            "radial-gradient(circle at 50% 40%, var(--brand-glow) 0, color-mix(in srgb, var(--brand-glow) 60%, transparent) 150px, transparent 340px)",
        }}
      />
      <div className="flex flex-1 flex-col items-center justify-center gap-[18px] py-10 text-center">
        <StatusBadge>
          <MailIcon />
        </StatusBadge>
        <Suspense fallback={<EmailSentContent email="" recovery={false} />}>
          <EmailSentFromParams searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

async function EmailSentFromParams({ searchParams }: Pick<PageProps<"/[locale]/email-envoye">, "searchParams">) {
  const { email, type } = await searchParams;
  return <EmailSentContent email={typeof email === "string" ? email : ""} recovery={type === "recuperation"} />;
}

function EmailSentContent({ email, recovery }: { email: string; recovery: boolean }) {
  const t = useTranslations("auth.emailSent");
  const nowrap = (chunks: React.ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;
  const address = (chunks: React.ReactNode) => (email ? <strong className="font-semibold text-foreground">{chunks}</strong> : chunks);
  const values = { email: email || t("yourAddress"), address };
  return (
    <>
      <h1 className="font-display text-[30px] leading-[1.1] sm:text-[32px]">
        {recovery ? t.rich("titleRecovery", { nowrap }) : t.rich("titleSignup", { nowrap })}
      </h1>
      <p className="max-w-[300px] text-base text-muted">{recovery ? t.rich("recoveryText", values) : t.rich("signupText", values)}</p>
      <p className="text-sm text-muted">{t("spam")}</p>
      <div className="mt-6 flex w-full flex-col gap-3">
        <Link href="/connexion" className={bigButtonPrimary}>
          {t("backToSignIn")}
        </Link>
        {email && <ResendLinkForm email={email} type={recovery ? "recuperation" : "inscription"} />}
      </div>
    </>
  );
}
