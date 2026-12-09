import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { memberRoleLabel, roleAccess } from "@tournois/core";
import { getTeamLinks, toDataError } from "@tournois/supabase";
import { TeamLinksPanel } from "@/components/tournament/team-links-panel";
import { LoadError, ScreenHeader, Skeleton, card } from "@/components/tournament/ui";
import { SITE_URL, getCoreI18n, getErrorText } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";
import { loadTournament } from "@/lib/tournaments";

export async function generateMetadata() {
  const t = await getTranslations("tournament.meta");
  return { title: t("organizers") };
}

/** Équipe d'organisation (lot 8) : liens arbitre / co-organisateur et personnes entrées ; organisateur seulement. */
export default function OrganizersPage({ params }: PageProps<"/[locale]/mon-espace/tournois/[id]/equipe">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8">
          <Skeleton className="h-11 w-64" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ data: t, error }, i18n, errorText, tr] = await Promise.all([
    loadTournament(id),
    getCoreI18n(),
    getErrorText(),
    getTranslations("staff.settings"),
  ]);
  if (error || !t) return <div className="p-6"><LoadError message={errorText(error ?? "errors.data.tournamentNotFound")} /></div>;
  if (!roleAccess(t.myRole).team) notFound();
  let links;
  try {
    links = await getTeamLinks(await createClient(), t.id);
  } catch (e) {
    return <div className="p-6"><LoadError message={errorText(toDataError(e).message)} /></div>;
  }
  const accounts = t.members.filter((m) => !m.viaLink);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-8 sm:px-8">
      <ScreenHeader href={`/mon-espace/tournois/${t.id}`} label={tr("back")} kicker={t.name} title={tr("title")} />
      <TeamLinksPanel tournamentId={t.id} tournamentName={t.name} siteBase={SITE_URL} data={links} />
      <section className={`${card} flex flex-col px-4 py-3`}>
        <h2 className="pb-1 font-semibold">{tr("accounts")}</h2>
        <ul>
          {accounts.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 border-b border-line-subtle py-2.5 last:border-0">
              <span aria-hidden className="grid size-9 place-items-center rounded-full bg-accent font-display text-on-accent">
                {m.displayName.charAt(0).toUpperCase()}
              </span>
              <span className="flex flex-col">
                <span className="font-semibold">{m.displayName}</span>
                <span className="text-[13px] text-muted">{memberRoleLabel(i18n, m.role)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
