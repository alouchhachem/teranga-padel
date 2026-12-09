import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { capitalize, drawKindLabel, participantNoun } from "@tournois/core";
import { RegistrationLinkCard, RegistrationRequests } from "@/components/tournament/registration-panel";
import { TeamsManager } from "@/components/tournament/teams-manager";
import { WaitlistMailFlush, WaitlistPanel } from "@/components/tournament/waitlist-panel";
import { LoadError, ScreenHeader, Skeleton, outlineButton, primaryPill } from "@/components/tournament/ui";
import { Link } from "@/i18n/navigation";
import { getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { emailEnabled } from "@/lib/email";
import { loadDraw, loadDrawGeneration, loadDrawTeams, loadPayments, loadRegistrationRequests, loadTeamContacts, loadTournament, loadWaitlist } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("drawTeams") };
}

/** Équipes d'un tableau (maquette Equipes-Saisie). */
export default function DrawTeamsPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/tableaux/[drawId]/equipes">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-20" />
          <Skeleton className="h-72" />
        </div>
      }
    >
      <DrawTeams params={params} />
    </Suspense>
  );
}

async function DrawTeams({ params }: { params: Promise<{ id: string; drawId: string }> }) {
  const { id, drawId } = await params;
  const [{ data: d, error }, { data: t }, i18n, errorText, tr] = await Promise.all([
    loadDraw(drawId),
    loadTournament(id),
    getCoreI18n(),
    getErrorText(),
    getTranslations("teams.page"),
  ]);
  if (error || !d) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.drawNotFound")} /></div>;
  if (d.tournament.id !== id) notFound();
  const canManage = t?.myRole === "organizer" || t?.myRole === "co_organizer";
  const [teams, requests, generation, waitlist, payments, contacts] = await Promise.all([
    loadDrawTeams(drawId, d.kind),
    d.registrationLink ? loadRegistrationRequests(drawId) : Promise.resolve(null),
    loadDrawGeneration(drawId),
    loadWaitlist(drawId, d.kind),
    // Statut de paiement (indicateur discret) : organisateur et co-organisateurs seulement.
    canManage ? loadPayments(id) : Promise.resolve(null),
    // Origine et contact des équipes : organisateur et co-organisateurs seulement (jamais les arbitres).
    canManage ? loadTeamContacts(drawId) : Promise.resolve(undefined),
  ]);
  const paymentRows = payments?.data?.board.rows.filter((r) => r.drawId === drawId) ?? [];
  const teamPayments = paymentRows.length
    ? {
        currency: payments!.data!.currency,
        byTeam: Object.fromEntries(paymentRows.map((r) => [r.teamId, { status: r.status, paid: r.paid }])),
      }
    : undefined;
  const generated = (generation.data?.pools.length ?? 0) > 0;
  const base = `/mon-espace/tournois/${id}/tableaux/${drawId}`;
  const title = capitalize(participantNoun(i18n, d.kind), i18n.locale);
  const canEdit = t?.myRole === "organizer" || t?.myRole === "co_organizer";
  const kindLabel = drawKindLabel(i18n, d.kind, "short");

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3.5 px-5 py-8 sm:px-8">
      <ScreenHeader
        href={`/mon-espace/tournois/${id}/tableaux`}
        label={tr("back")}
        kicker={`${d.name} · ${kindLabel}`}
        title={
          <>
            {title}{" "}
            <span className="text-accent">
              {teams.data?.length ?? d.registeredTeams}/{d.teamCount}
            </span>
          </>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Link href={`${base}/poules`} className={primaryPill}>
          {generated ? tr("viewPools") : canEdit ? tr("generatePools") : tr("pools")}
        </Link>
        {generated && (
          <Link href={`${base}/matchs`} className={outlineButton}>
            {tr("drawMatches")}
          </Link>
        )}
      </div>
      {d.registrationLink && t && (
        <RegistrationLinkCard
          draw={{ id: d.id, kind: d.kind, teamCount: d.teamCount, registeredTeams: d.registeredTeams, registrationOpen: d.registrationOpen, registrationClosesAt: d.registrationClosesAt }}
          publicSlug={t.publicSlug}
          published={t.status === "published"}
          canEdit={canEdit}
        />
      )}
      {requests &&
        (requests.error || !requests.data ? (
          <LoadError message={errorText(requests.error ?? "errors.data.requestsUnavailable")} />
        ) : (
          <RegistrationRequests drawId={d.id} kind={d.kind} requests={requests.data} canEdit={canEdit} full={d.registeredTeams + d.reservedTeams >= d.teamCount} />
        ))}
      {waitlist.error || !waitlist.data ? (
        <LoadError message={errorText(waitlist.error ?? "errors.data.teamsUnavailable")} />
      ) : (
        (waitlist.data.length > 0 || d.registeredTeams + d.reservedTeams >= d.teamCount) && (
          <WaitlistPanel
            draw={{
              id: d.id,
              kind: d.kind,
              teamCount: d.teamCount,
              confirmed: d.registeredTeams,
              reserved: d.reservedTeams,
              autoAccept: d.waitlistAutoAccept,
              generated,
            }}
            teams={waitlist.data}
            canEdit={canEdit}
          />
        )
      )}
      {canEdit && emailEnabled() && <WaitlistMailFlush drawId={d.id} />}
      {teams.error || !teams.data ? (
        <LoadError message={errorText(teams.error ?? "errors.data.teamsUnavailable")} />
      ) : (
        <TeamsManager
          draw={{ id: d.id, kind: d.kind, teamCount: d.teamCount, teamsPublic: d.teamsPublic, reservedTeams: d.reservedTeams }}
          teams={teams.data}
          canEdit={canEdit}
          tournamentPublished={t?.status === "published"}
          payments={teamPayments}
          contacts={contacts}
        />
      )}
    </div>
  );
}
