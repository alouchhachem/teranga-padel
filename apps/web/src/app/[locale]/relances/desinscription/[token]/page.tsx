import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { isReminderToken } from "@tournois/core";
import { getPaymentReminderOptout, toDataError, type PaymentReminderOptout } from "@tournois/supabase";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/landing/logo";
import { ReminderOptoutButton } from "@/components/payments/reminder-optout";
import { LoadError, Skeleton, card } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("reminderOptout");
  // Lien personnel (e-mail de relance) : jamais indexé.
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/**
 * « Ne plus recevoir les relances », par le lien d'un e-mail de relance de paiement (sans compte). Ouvrir la page ne
 * change rien (les messageries ouvrent parfois les liens) : il faut confirmer.
 */
export default function ReminderOptoutPage({ params }: PageProps<"/[locale]/relances/desinscription/[token]">) {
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
  const t = await getTranslations("reminderOptout");
  let info: PaymentReminderOptout = { found: false };
  if (isReminderToken(token)) {
    try {
      info = await getPaymentReminderOptout(await createClient(), token);
    } catch (error) {
      return <LoadError message={toDataError(error).message} />;
    }
  }
  if (!info.found) {
    return (
      <div className={`${card} flex flex-col items-center gap-3 p-6 text-center`}>
        <span aria-hidden className="text-4xl">🔗</span>
        <p className="text-[15px]">{t("unknown")}</p>
        <Link href="/" className="font-semibold text-accent hover:underline">
          {t("home")}
        </Link>
      </div>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold uppercase tracking-[1px] text-muted">{t("kicker")}</span>
        <h1 className="font-display text-[30px] leading-[1.05] break-words">{t("title")}</h1>
        <span className="text-[15px] text-muted">{info.tournament}</span>
      </div>
      <div className={`${card} flex flex-col gap-3 p-5`}>
        <p className="text-[15px]">{t("text", { team: info.team, tournament: info.tournament })}</p>
        <ReminderOptoutButton token={token} team={info.team} already={info.optedOut} />
      </div>
      <Link href="/" className="self-center text-sm font-semibold text-accent hover:underline">
        {t("home")}
      </Link>
    </>
  );
}
