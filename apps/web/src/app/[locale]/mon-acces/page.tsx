import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { formatDateShort, memberRoleLabel } from "@tournois/core";
import { listMyLinkAccess, toDataError } from "@tournois/supabase";
import { Logo } from "@/components/landing/logo";
import { LeaveDeviceButton } from "@/components/team/leave-device-button";
import { LoadError, Skeleton, card, outlineButton, primaryButton } from "@/components/tournament/ui";
import { Link, redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getCoreI18n } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("staff.meta");
  return { title: t("access"), robots: { index: false, follow: false } };
}

/**
 * Page de la personne entrée par lien sans compte (session anonyme) : ses tournois, « Quitter cet appareil »,
 * créer un compte ou se connecter. Remplace « Mon espace », que la session anonyme n'ouvre pas.
 */
export default function LinkAccessPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
        <Logo />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pb-12">
        <Suspense fallback={<Skeleton className="h-40" />}>
          <Content />
        </Suspense>
      </main>
    </div>
  );
}

async function Content() {
  const [user, locale, t, i18n] = await Promise.all([getCurrentUser(), getLocale(), getTranslations("staff.access"), getCoreI18n()]);
  if (!user) return redirect({ href: "/connexion", locale });
  if (!user.anonymous) return redirect({ href: "/mon-espace", locale });
  let access;
  try {
    access = await listMyLinkAccess(await createClient());
  } catch (error) {
    return <LoadError message={toDataError(error).message} />;
  }
  const name = access.find((a) => a.displayName)?.displayName ?? null;
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[30px] leading-[1.05]">{name ? t("hello", { name }) : t("title")}</h1>
        <p className="text-[15px] text-muted">{access.length ? t("intro") : t("none")}</p>
      </div>
      {access.length > 0 && (
        <ul className={card}>
          {access.map((a) => {
            const base = `/mon-espace/tournois/${a.tournamentId}`;
            return (
              <li key={a.tournamentId} className="flex items-center gap-3 border-b border-line-subtle px-4 py-3.5 last:border-0">
                <span className="flex min-w-0 grow flex-col">
                  <span className="truncate font-semibold">{a.tournamentName}</span>
                  <span className="text-[13px] text-muted">
                    {memberRoleLabel(i18n, a.role)} · {formatDateShort(i18n.locale, a.validUntil, false)}
                  </span>
                </span>
                {a.open ? (
                  <Link href={a.role === "referee" ? `${base}/matchs` : base} className={primaryButton}>
                    {t("open")}
                  </Link>
                ) : (
                  <span className="text-[13px] text-muted">{t("ended")}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[13px] text-muted">{t("accountHint")}</p>
      <div className="flex flex-wrap gap-2">
        <Link href="/inscription" className={outlineButton}>
          {t("createAccount")}
        </Link>
        <Link href="/connexion" className={outlineButton}>
          {t("signIn")}
        </Link>
      </div>
      <LeaveDeviceButton label={t("leave")} confirm={t("leaveConfirm")} />
    </>
  );
}
