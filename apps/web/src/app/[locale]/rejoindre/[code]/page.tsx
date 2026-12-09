import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { appJoinUrl, formatLinkCode, joinPath, memberRoleLabel, normalizeLinkCode } from "@tournois/core";
import { getTeamLinkInfo, toDataError } from "@tournois/supabase";
import { Logo } from "@/components/landing/logo";
import { JoinForm } from "@/components/team/join-form";
import { TournamentLogo } from "@/components/tournament-logo";
import { LoadError, Skeleton, bigPrimaryButton } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getCoreI18n } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("staff.meta");
  // Lien privé : jamais indexé.
  return { title: t("join"), robots: { index: false, follow: false } };
}

/**
 * Arrivée par un lien d'équipe (maquette Equipe-Arrivee) : `/rejoindre/<code>`. Sans compte, l'appareil ouvre
 * une session anonyme au clic sur « Commencer » ; avec un compte connecté, le rôle est rattaché au compte.
 */
export default function JoinPage({ params }: PageProps<"/[locale]/rejoindre/[code]">) {
  return (
    <div className="relative flex flex-1 flex-col">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_50%_22%,var(--color-glow)_0,transparent_320px)] bg-background" />
      <header className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">
        <Logo />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 pt-2 pb-10 sm:pt-8">
        <Suspense
          fallback={
            <div className="flex flex-col items-center gap-4">
              <Skeleton className="size-21 rounded-full" />
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-14 w-full" />
            </div>
          }
        >
          <Content params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function Content({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  await connection();
  const [t, i18n] = await Promise.all([getTranslations("staff.join"), getCoreI18n()]);
  const code = normalizeLinkCode(decodeURIComponent(raw));
  const failure = (text: string) => (
    <div className="flex flex-col items-center gap-4 pt-10 text-center">
      <span aria-hidden className="text-4xl">🔗</span>
      <p className="text-[15px]">{text}</p>
      <Link href="/" className="font-semibold text-accent hover:underline">
        {t("home")}
      </Link>
    </div>
  );
  if (!code) return failure(t("invalid"));
  let info;
  try {
    info = await getTeamLinkInfo(await createClient(), code);
  } catch (error) {
    return <LoadError message={toDataError(error).message} />;
  }
  if (info.status !== "ok") return failure(t(`errors.${info.status}`));
  const user = await getCurrentUser();
  const account = user && !user.anonymous ? user : null;
  const base = `/mon-espace/tournois/${info.tournamentId}`;

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <TournamentLogo name={info.tournamentName} logoUrl={info.logoUrl} className="size-21 text-[26px]" />
      <span className="text-sm font-semibold tracking-[1px] text-accent uppercase">{t("invited", { role: info.role })}</span>
      <h1 className="font-display text-[28px] leading-[1.1] break-words">{info.tournamentName}</h1>
      {info.myRole ? (
        <>
          <p className="text-[15px] text-muted">{t("already", { role: memberRoleLabel(i18n, info.myRole) })}</p>
          <Link href={info.myRole === "referee" ? `${base}/matchs` : base} className={bigPrimaryButton}>
            {t("open")}
          </Link>
        </>
      ) : (
        <>
          <p className="text-[15px] text-muted">{t("can", { role: info.role })}</p>
          <JoinForm
            code={code}
            pinRequired={info.pinRequired}
            accountName={account?.displayName ?? null}
            appUrl={appJoinUrl(code)}
          />
          {!account && (
            <Link href={`/connexion?${new URLSearchParams({ suivant: joinPath(formatLinkCode(code)) })}`} className="text-[13px] font-semibold text-accent hover:underline">
              {t("signIn")} ›
            </Link>
          )}
        </>
      )}
    </div>
  );
}
