"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  PUBLIC_REFRESH_SECONDS,
  canShareMatch,
  canSharePalmares,
  formatDateArrow,
  formatDateRange,
  liveMatches,
  needsLiveRefresh,
  publicTabs,
  sportLabel,
  tournamentDayIndex,
  withLiveStatuses,
  type BoardMatch,
  type PublicTab,
} from "@tournois/core";
import { followTournament, getEntryFees, getPublicTournament, type GalleryData, type PublicEntryFees, type PublicTournamentData } from "@tournois/supabase";
import { shareHref } from "@/components/share/share-link";
import { PresentedBy } from "@/components/sponsors/public-partners";
import { TournamentLogo } from "@/components/tournament-logo";
import { Link } from "@/i18n/navigation";
import { LiveScoresContext } from "@/components/live/live-context";
import { useCoreI18n } from "@/lib/i18n";
import { useLiveScores } from "@/lib/live";
import { createClient } from "@/lib/supabase/client";
import { GalleryTab } from "./gallery-tab";
import { MyMatches } from "./my-matches";
import { PredictionsTab } from "./predictions-tab";
import { DrawsAside, DrawsTab, InfosTab, ProgrammeTab, TeamsTab } from "./public-sections";
import { PublicAnnouncements } from "@/components/calls/public-announcements";
import { ShareDialog } from "./share-dialog";

export type ShareTargets = {
  match: (match: BoardMatch) => { href: string; label: string } | null;
  palmares: (drawId: string) => { href: string; label: string } | null;
};

/**
 * Page publique d'un tournoi (lot 6, maquette Public-Web) : en-tête (direct, jour, suivre, partager),
 * bloc « Mes matchs » du joueur connecté, onglets Programme / Tableaux / Équipes / Infos et, sur grand écran,
 * colonne À propos + Tableaux. Se relit toute seule (comme l'écran TV) quand des matchs sont en direct ou
 * prévus aujourd'hui, sans recharger la page.
 */
export function PublicTournament({
  slug,
  initial,
  today,
  shareUrl,
  initialTab,
}: {
  slug: string;
  initial: PublicTournamentData;
  /** Onglet ouvert par l'adresse (`?onglet=pronostics` : retour après la connexion) */
  initialTab?: PublicTab | null;
  /** Jour du tournoi (Europe/Paris) au moment de la requête */
  today: string;
  /** Adresse à partager (sans langue : chacun l'ouvre dans la sienne) */
  shareUrl: string;
}) {
  const t = useTranslations("publicPage");
  const tShare = useTranslations("share");
  const i18n = useCoreI18n();
  const [rawData, setData] = useState(initial);
  // Direct (lot 5) : score point par point et statut des matchs, en temps réel.
  const { scores } = useLiveScores(rawData.board.tournament.id, { pollAlways: rawData.visibility !== "public" });
  const data = useMemo(() => (scores ? { ...rawData, board: withLiveStatuses(rawData.board, scores.live) } : rawData), [rawData, scores]);
  const [offline, setOffline] = useState(false);
  const [following, setFollowing] = useState(initial.following);
  const [followPending, setFollowPending] = useState(false);
  const [followError, setFollowError] = useState(false);
  const [askSignIn, setAskSignIn] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // Prix d'inscription des tableaux (onglet Infos).
  const [fees, setFees] = useState<PublicEntryFees | null>(null);
  useEffect(() => {
    let cancelled = false;
    getEntryFees(createClient(), slug)
      .then((f) => {
        if (!cancelled) setFees(f);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slug]);
  const tabs = publicTabs(data.page, { predictions: data.predictions.enabled && data.predictions.draws.length > 0, photos: data.gallery.enabled });
  const updateGallery = useCallback((gallery: GalleryData) => setData((d) => ({ ...d, gallery })), []);
  const [tab, setTab] = useState<PublicTab>(initialTab && tabs.includes(initialTab) ? initialTab : tabs[0]);
  const [drawId, setDrawId] = useState<string | null>(null);
  const activeTab = tabs.includes(tab) ? tab : tabs[0];

  const { board, page } = data;
  const refresh = needsLiveRefresh(board, today);

  // Relecture périodique (une requête à la fois, minuterie unique, arrêtée au démontage).
  useEffect(() => {
    if (!refresh) return;
    const supabase = createClient();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await getPublicTournament(supabase, slug);
        if (cancelled) return;
        if (next.status === "ok") setData(next.data);
        setOffline(false);
      } catch {
        if (!cancelled) setOffline(true);
      } finally {
        if (!cancelled) timer = setTimeout(load, PUBLIC_REFRESH_SECONDS * 1000);
      }
    };
    timer = setTimeout(load, PUBLIC_REFRESH_SECONDS * 1000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, refresh]);

  // Page reprise du cache du navigateur après une connexion (« Suivre » → connexion → retour) : les données
  // d'un visiteur sans compte sont relues avec la session, pour « Suivre » et « Mes matchs ».
  useEffect(() => {
    if (initial.userId) return;
    const supabase = createClient();
    let cancelled = false;
    supabase.auth
      .getSession()
      .then(async ({ data: session }) => {
        if (!session.session || cancelled) return;
        const next = await getPublicTournament(supabase, slug);
        if (cancelled || next.status !== "ok") return;
        setData(next.data);
        setFollowing(next.data.following);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initial.userId, slug]);

  const live = liveMatches(board);
  const dayIndex = tournamentDayIndex(board.tournament.startsOn, board.tournament.endsOn, today);
  const teamCount = data.drawList.reduce((sum, d) => sum + d.confirmedTeams, 0);
  const details = [
    sportLabel(i18n, board.tournament.sport),
    [data.venue, data.city].filter(Boolean).join(", "),
    formatDateRange(i18n, board.tournament.startsOn, board.tournament.endsOn, true, true),
    t("drawCount", { count: data.drawList.length }),
    t("teamCount", { count: teamCount }),
  ].join(" · ");
  const shortDetails = [sportLabel(i18n, board.tournament.sport), data.city, formatDateArrow(i18n.locale, board.tournament.startsOn, board.tournament.endsOn)].join(" · ");

  // Visuels à partager : mêmes règles que le back-office (équipe d'organisation, ou joueur de l'équipe) ;
  // un joueur ne lit que les tournois publics (RLS) : rien à partager depuis un tournoi privé.
  const viewer = { role: data.myRole, userId: data.userId };
  const shareAllowed = !!data.userId && (data.visibility === "public" || !!data.myRole);
  const retour = `/t/${slug}`;
  const share = useMemo<ShareTargets>(
    () => ({
      match: (m) =>
        shareAllowed && canShareMatch(board, m, viewer) ? { href: shareHref(board.tournament.id, { match: m.id }, retour), label: t("shareResult") } : null,
      palmares: (id) =>
        shareAllowed && canSharePalmares(board, id, viewer) ? { href: shareHref(board.tournament.id, { tableau: id }, retour), label: tShare("openPalmares") } : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [board, shareAllowed, data.myRole, data.userId, retour],
  );

  const toggleFollow = async () => {
    setFollowError(false);
    if (!data.userId) {
      setAskSignIn((v) => !v);
      return;
    }
    setFollowPending(true);
    try {
      setFollowing(await followTournament(createClient(), slug, !following));
    } catch {
      setFollowError(true);
    } finally {
      setFollowPending(false);
    }
  };

  const openDraw = (id: string) => {
    setDrawId(id);
    setTab("draws");
    document.getElementById("onglets")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const signInPath = `?${new URLSearchParams({ suivant: `/t/${slug}` })}`;

  return (
    <LiveScoresContext.Provider value={{ scores, slug }}>
      {data.preview && (
        <p role="status" className="border-b border-warning-line bg-warning-surface px-4 py-2.5 text-center text-sm text-warning sm:px-16">
          {t("preview")}
        </p>
      )}
      <header className="bg-[radial-gradient(circle_at_80%_20%,var(--brand-glow)_0,transparent_480px)] bg-background-deep px-4 py-6 sm:px-8 lg:px-16 lg:py-10">
        <div className="mx-auto flex w-full max-w-[1312px] flex-col gap-5 lg:flex-row lg:items-center lg:gap-8">
          <div className="flex min-w-0 grow items-center gap-4 lg:gap-8">
            <TournamentLogo name={board.tournament.name} logoUrl={data.media.logoUrl} className="size-16 text-xl lg:size-28 lg:text-[32px]" />
            <div className="flex min-w-0 flex-col gap-2">
              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                {page.sections.results && live.length > 0 && (
                  <span className="flex items-center gap-1.5 rounded-full bg-live/15 px-3 py-1.5 text-xs font-semibold text-live sm:text-[13px]">
                    <span aria-hidden className="size-[7px] rounded-full bg-live" />
                    {t("liveBadge", { count: live.length })}
                  </span>
                )}
                {dayIndex && <span className="text-[13px] text-muted sm:text-sm">{i18n.t("core.dates.dayOf", dayIndex)}</span>}
              </span>
              <h1 className="font-display text-[26px] leading-[1.05] break-words sm:text-4xl lg:text-[52px] lg:leading-none">{board.tournament.name}</h1>
              <span className="hidden text-sm text-muted md:inline lg:text-[17px]">{details}</span>
              <span className="text-sm text-muted md:hidden">{shortDetails}</span>
              {data.sponsorDisplay.header && <PresentedBy sponsors={data.sponsors} />}
              {data.visibility === "private" && <span className="text-xs text-muted">{t("privateNote")}</span>}
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2.5 lg:w-[260px]">
            <button
              type="button"
              onClick={toggleFollow}
              disabled={followPending}
              aria-pressed={following}
              aria-expanded={!data.userId ? askSignIn : undefined}
              className={`h-[52px] rounded-full font-display text-[15px] tracking-[1px] transition disabled:opacity-60 ${
                following ? "border-2 border-accent bg-card text-accent hover:bg-foreground/5" : "bg-accent text-on-accent hover:brightness-110"
              }`}
            >
              {following ? t("following") : t("follow")}
            </button>
            <span className="text-center text-xs text-muted">{following ? t("followingHint") : t("followHint")}</span>
            {following && (
              <button type="button" onClick={toggleFollow} disabled={followPending} className="text-center text-xs font-semibold text-muted underline-offset-2 hover:underline">
                {t("unfollow")}
              </button>
            )}
            {followError && (
              <p role="alert" className="text-center text-[13px] text-danger">
                {t("followFailed")}
              </p>
            )}
            {askSignIn && !data.userId && (
              <div className="flex flex-col gap-2 rounded-[18px] bg-card p-4">
                <span className="font-semibold">{t("followSignInTitle")}</span>
                <span className="text-[13px] text-muted">{t("followSignInText")}</span>
                <Link href={`/connexion${signInPath}`} className="flex h-11 items-center justify-center rounded-full bg-accent text-sm font-semibold text-on-accent hover:brightness-110">
                  {i18n.t("common.signIn")}
                </Link>
                <Link href={`/inscription${signInPath}`} className="flex h-11 items-center justify-center rounded-full border border-field text-sm font-semibold hover:bg-foreground/5">
                  {i18n.t("common.signUp")}
                </Link>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="h-12 rounded-full border border-field bg-card font-semibold transition hover:bg-foreground/5"
            >
              {t("shareQr")}
            </button>
            {data.myRole && (
              <span className="flex justify-center gap-3 text-[13px] font-semibold">
                <Link href={`/mon-espace/tournois/${board.tournament.id}`} className="text-accent hover:underline">
                  {t("manage")}
                </Link>
                {(data.myRole === "organizer" || data.myRole === "co_organizer") && (
                  <Link href={`/mon-espace/tournois/${board.tournament.id}/page-publique`} className="text-accent hover:underline">
                    {t("settings")}
                  </Link>
                )}
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-8 px-4 py-6 sm:px-8 lg:flex-row lg:px-16 lg:py-7">
        <main className="flex min-w-0 grow flex-col gap-[18px]">
          <PublicAnnouncements items={data.announcements ?? []} />
          <MyMatches data={data} today={today} slug={slug} shareUrl={shareUrl} share={share} />
          <nav id="onglets" role="tablist" aria-label={t("tabsLabel")} className="-mx-4 flex scroll-mt-4 gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
            {tabs.map((key) => {
              const on = key === activeTab;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`onglet-${key}`}
                  aria-selected={on}
                  aria-controls={`panneau-${key}`}
                  onClick={() => setTab(key)}
                  className={`h-11 min-w-0 shrink-0 grow rounded-full px-3 text-sm font-semibold whitespace-nowrap transition sm:flex-none sm:px-5 sm:text-base ${on ? "bg-foreground text-background" : "hover:bg-foreground/5"}`}
                >
                  {t(`tabs.${key}`)}
                </button>
              );
            })}
          </nav>
          <section role="tabpanel" id={`panneau-${activeTab}`} aria-labelledby={`onglet-${activeTab}`} className="flex min-w-0 flex-col gap-[18px]">
            {activeTab === "programme" && <ProgrammeTab data={data} today={today} share={share} />}
            {activeTab === "draws" && <DrawsTab data={data} drawId={drawId} onDraw={setDrawId} share={share} />}
            {activeTab === "predictions" && (
              <PredictionsTab data={data} slug={slug} today={today} onUpdate={(predictions) => setData((d) => ({ ...d, predictions }))} />
            )}
            {activeTab === "teams" && <TeamsTab data={data} />}
            {activeTab === "photos" && data.gallery.enabled && (
              <GalleryTab slug={slug} tournamentName={board.tournament.name} signedIn={!!data.userId} initial={data.gallery} onUpdate={updateGallery} />
            )}
            {activeTab === "infos" && <InfosTab data={data} fees={fees} />}
          </section>
          {offline ? (
            <p role="status" className="text-xs text-muted">
              {t("offline")}
            </p>
          ) : (
            refresh && <p className="text-xs text-muted">{t("autoRefresh")}</p>
          )}
        </main>

        <aside className="flex w-full flex-col gap-4 lg:w-[360px] lg:shrink-0">
          {(page.description || page.sections.infos) && (
            <div className="hidden lg:block">
              <AboutCard data={data} />
            </div>
          )}
          {page.sections.draws && <DrawsAside data={data} onOpen={openDraw} />}
          <div className="flex flex-col gap-2 rounded-[20px] bg-accent p-5 text-on-accent">
            <span className="font-display text-lg">{t("appTitle")}</span>
            <span className="text-sm opacity-80">{t("appText")}</span>
            <span className="text-[13px]">{t("appSoon")}</span>
          </div>
        </aside>
      </div>

      <footer className="mx-auto w-full max-w-[1440px] px-4 pt-3 pb-8 text-[13px] text-muted sm:px-8 lg:px-16">
        {t("poweredBy")} ·{" "}
        <Link href="/mon-espace/tournois/nouveau" className="font-semibold text-accent hover:underline">
          {t("createOwn")}
        </Link>
      </footer>

      {shareOpen && <ShareDialog url={shareUrl} title={board.tournament.name} onClose={() => setShareOpen(false)} />}
    </LiveScoresContext.Provider>
  );
}

function AboutCard({ data }: { data: PublicTournamentData }) {
  const t = useTranslations("publicPage");
  const { page } = data;
  return (
    <div className="flex flex-col gap-2.5 rounded-[20px] bg-card p-5">
      <span className="font-display text-lg">{t("about")}</span>
      {page.description && <p className="text-[15px] leading-normal whitespace-pre-line">{page.description}</p>}
      {page.sections.infos && <InfosTab data={data} compact />}
    </div>
  );
}
