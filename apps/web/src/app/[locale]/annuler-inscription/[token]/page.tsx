import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { formatDateRange, isCancelToken, publicTournamentPath, teamStatusLabel } from "@tournois/core";
import { getGuestRegistration, toDataError, type GuestRegistrationInfo } from "@tournois/supabase";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/landing/logo";
import { CancelGuestRegistration } from "@/components/registration/cancel-guest-registration";
import { LoadError, Skeleton, card } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { getCoreI18n } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  // Lien personnel (e-mail de confirmation) : jamais indexé.
  return { title: t("registrationCancel"), robots: { index: false, follow: false } };
}

/**
 * Annulation d'une demande d'inscription sans compte, par le lien de l'e-mail de confirmation (jeton à usage
 * unique). L'ouverture de la page n'annule rien (les logiciels de messagerie ouvrent parfois les liens) : il
 * faut confirmer.
 */
export default function CancelRegistrationPage({ params }: PageProps<"/[locale]/annuler-inscription/[token]">) {
  return (
    <div className="relative flex flex-1 flex-col">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-linear-to-b from-background to-background-deep" />
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Logo />
        <LanguageSwitcher compact />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-5 pt-2 pb-12 sm:pt-6">
        <Suspense fallback={<Skeleton className="h-56" />}>
          <Content params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function Content({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await connection();
  const [t, i18n] = await Promise.all([getTranslations("publicRegistration.cancel"), getCoreI18n()]);
  let info: GuestRegistrationInfo = { status: "unknown" };
  if (isCancelToken(token)) {
    try {
      info = await getGuestRegistration(await createClient(), token);
    } catch (error) {
      return <LoadError message={toDataError(error).message} />;
    }
  }
  if (info.status !== "ok") {
    return (
      <div className={`${card} flex flex-col items-center gap-3 p-6 text-center`}>
        <span aria-hidden className="text-4xl">🔗</span>
        <p className="text-[15px]">{t("unknown")}</p>
        <Link href="/" className="font-semibold text-accent hover:underline">
          Teranga Padel
        </Link>
      </div>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold uppercase tracking-[1px] text-muted">
          {t("kicker")} · {info.city} · {formatDateRange(i18n, info.startsOn, info.endsOn, false)}
        </span>
        <h1 className="font-display text-[30px] leading-[1.05] break-words">{t("title")}</h1>
        <span className="text-[15px] text-muted">{info.tournament}</span>
      </div>
      <div className={`${card} flex flex-col gap-3 p-5`}>
        <p className="text-[15px]">{t("text", { team: info.team, draw: info.draw, tournament: info.tournament })}</p>
        {info.players.length > 0 && <p className="text-sm text-muted">{info.players.join(" · ")}</p>}
        <span className="self-start rounded-full bg-glow px-3 py-1 text-xs font-semibold">{teamStatusLabel(i18n, info.teamStatus)}</span>
        <CancelGuestRegistration
          token={token}
          initial={info.canCancel ? null : info.inPool ? "in_pool" : info.teamStatus === "rejected" ? "rejected" : "unknown"}
        />
      </div>
      <Link href={publicTournamentPath(info.publicSlug)} className="self-center text-sm font-semibold text-accent hover:underline">
        {t("backToTournament")}
      </Link>
    </>
  );
}
