import { Suspense } from "react";
import { memberRoleLabel } from "@tournois/core";
import { LinkAccessBanner } from "@/components/tournament/link-access-banner";
import { TournamentNav, TournamentNavFallback } from "@/components/tournament/tournament-nav";
import { requireUser } from "@/lib/auth";
import { getCoreI18n } from "@/lib/i18n-server";
import { loadTournament } from "@/lib/tournaments";

/**
 * Back-office d'un tournoi : menu latéral (grand écran) ou barre d'onglets (téléphone).
 * Les paramètres de route et la session sont lus sous <Suspense> (cacheComponents).
 */
export default function TournamentLayout({ children, params }: LayoutProps<"/[locale]/mon-espace/tournois/[id]">) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col lg:flex-row">
      <Suspense fallback={<TournamentNavFallback />}>
        <Nav params={params} />
      </Suspense>
      <main className="flex min-w-0 grow flex-col pb-24 lg:pb-0">
        <Suspense>
          <Banner params={params} />
        </Suspense>
        {children}
      </main>
    </div>
  );
}

async function Nav({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, tournament, i18n] = await Promise.all([requireUser(), loadTournament(id), getCoreI18n()]);
  const data = tournament.data;
  return (
    <TournamentNav
      tournamentId={id}
      tournamentName={data?.name ?? i18n.t("tournament.fallbackName")}
      userName={data?.myName ?? user.displayName}
      roleLabel={data?.myRole ? memberRoleLabel(i18n, data.myRole) : ""}
      role={data?.myRole ?? null}
      anonymous={user.anonymous}
    />
  );
}

/** Personne entrée par lien : bannière « Accès … par lien · sur cet appareil » et « Quitter ». */
async function Banner({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, tournament] = await Promise.all([requireUser(), loadTournament(id)]);
  const data = tournament.data;
  if (!data?.myViaLink || !data.myRole) return null;
  return <LinkAccessBanner tournamentId={id} role={data.myRole} name={data.myName} anonymous={user.anonymous} />;
}
