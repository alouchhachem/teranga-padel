import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  closingDateLabel,
  drawKindLabel,
  entryFeeLabel,
  formatDateDay,
  formatDateRange,
  freePlaces,
  publicTournamentPath,
  registrationPath,
  registrationState,
  registrationStateText,
  sportLabel,
} from "@tournois/core";
import { getEntryFees, getRegistrationForm, listMyRegistrations, toDataError, type PublicEntryFees, type Registration } from "@tournois/supabase";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/landing/logo";
import { RegistrationForm } from "@/components/registration/registration-form";
import { Badge, LoadError, Skeleton, card } from "@/components/tournament/ui";
import { getAccountUser } from "@/lib/auth";
import { getCoreI18n } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("registration") };
}

/**
 * Formulaire public d'inscription d'un tableau (lien partagé par l'organisateur).
 * Sans compte : formulaire avec e-mail de contact (maquette Inscription-SansCompte), « Se connecter » pour
 * rattacher la demande à un compte. Avec une session : formulaire rattaché au compte et suivi des demandes.
 */
export default function RegistrationPage({ params }: PageProps<"/[locale]/t/[slug]/inscription/[drawId]">) {
  return (
    <div className="relative flex flex-1 flex-col">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-linear-to-b from-background to-background-deep" />
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Logo />
        <LanguageSwitcher compact />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-5 pt-2 pb-12 sm:pt-6">
        <Suspense
          fallback={
            <>
              <Skeleton className="h-24" />
              <Skeleton className="h-72" />
            </>
          }
        >
          <Registration params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function Registration({ params }: { params: Promise<{ slug: string; drawId: string }> }) {
  const { slug, drawId } = await params;
  await connection();
  const supabase = await createClient();
  let form;
  try {
    form = await getRegistrationForm(supabase, slug, drawId);
  } catch (error) {
    return <LoadError message={toDataError(error).message} />;
  }
  if (!form) notFound();
  const [user, i18n, tr, gr] = await Promise.all([
    getAccountUser(),
    getCoreI18n(),
    getTranslations("publicRegistration"),
    getTranslations("publicRegistration.guest"),
  ]);
  const wt = await getTranslations("waitlist");
  let fees: PublicEntryFees | null = null;
  try {
    fees = await getEntryFees(supabase, slug);
  } catch {
    fees = null;
  }
  let mine: Registration[] = [];
  if (user) {
    try {
      mine = await listMyRegistrations(supabase, drawId);
    } catch {
      mine = [];
    }
  }
  const { tournament: t, draw: d } = form;
  // Places réservées (sorties de la liste d'attente, à valider) : comptées comme prises.
  const state = registrationState({ ...d, confirmedTeams: d.confirmedTeams + d.reservedTeams }, true);
  const places = freePlaces({ teamCount: d.teamCount, confirmed: d.confirmedTeams, reserved: d.reservedTeams });
  const path = registrationPath(slug, drawId);
  const kind = drawKindLabel(i18n, d.kind);

  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold uppercase tracking-[1px] text-muted">
          {sportLabel(i18n, t.sport)} · {t.city} · {formatDateRange(i18n, t.startsOn, t.endsOn, false)}
        </span>
        <h1 className="font-display text-[30px] leading-[1.05] break-words">
          {tr.rich("title", { draw: d.name, accent: (chunks) => <span className="text-accent">{chunks}</span> })}
        </h1>
        <span className="text-[15px] text-muted">
          {t.name}
          {t.organizerName ? ` · ${tr("organizedBy", { organizer: t.organizerName })}` : ""}
        </span>
      </div>

      <div className={`${card} grid grid-cols-3 gap-2 p-3`}>
        {[
          { key: "kind", value: kind, label: tr("draw") },
          { key: "places", value: `${places}`, label: tr("freePlaces", { count: places }) },
          { key: "registered", value: `${d.confirmedTeams}/${d.teamCount}`, label: tr("registered", { kind: d.kind, count: d.teamCount }) },
        ].map((s) => (
          <div key={s.key} className="flex min-w-0 flex-col items-center rounded-[14px] bg-background px-1 py-2.5 text-center">
            <span className="font-display text-base leading-tight break-words">{s.value}</span>
            <span className="text-xs text-muted">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <Badge tone={state === "open" ? "accent" : "warning"}>{tr("state", { state })}</Badge>
        {(state === "open" || state === "full") && <span>{closingDateLabel(i18n, d.registrationClosesAt)}</span>}
        {(state === "full" || d.waitlistedTeams > 0) && <span>· {wt("form.count", { count: d.waitlistedTeams })}</span>}
      </div>
      {fees?.fees[drawId] && (
        <p className="rounded-[14px] bg-glow px-3.5 py-2.5 text-sm font-semibold">
          {gr("feePlaces", { fee: entryFeeLabel(i18n, fees.fees[drawId], fees.currency), count: places })}
        </p>
      )}
      {fees?.fees[drawId] && (fees.instructions || fees.deadline) && (
        <div className="flex flex-col gap-1 rounded-[14px] border border-line-subtle px-3.5 py-3 text-sm">
          {fees.instructions && (
            <>
              <span className="font-semibold">{tr("howToPay")}</span>
              <span className="whitespace-pre-wrap">{fees.instructions}</span>
            </>
          )}
          {fees.deadline && <span className="text-muted">{tr("payBefore", { date: formatDateDay(i18n.locale, fees.deadline) })}</span>}
        </div>
      )}

      {user && (
        <p className="text-sm text-muted">
          {tr.rich("signedInAs", { name: user.displayName, strong: (chunks) => <strong className="text-foreground">{chunks}</strong> })}
        </p>
      )}
      <RegistrationForm
        drawId={drawId}
        kind={d.kind}
        open={state === "open" || state === "full"}
        waitlist={state === "full"}
        generated={d.generated}
        waitlistedCount={d.waitlistedTeams}
        closedText={registrationStateText(i18n, state, d.kind)}
        mine={mine}
        guest={
          user
            ? undefined
            : { signInHref: `/connexion?${new URLSearchParams({ suivant: path })}`, tournamentPath: publicTournamentPath(slug), drawName: d.name }
        }
      />
    </>
  );
}
