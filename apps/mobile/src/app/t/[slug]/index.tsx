import {
  withLiveStatuses,
  BRAND_NAME,
  canShareMatch,
  canSharePalmares,
  formatDateArrow,
  liveMatches,
  minutesToTime,
  myTeamSummaries,
  publicTabs,
  qrCode,
  sportLabel,
  tournamentDayIndex,
  displayableUrl,
  withAlpha,
  type PublicTab,
} from '@tournois/core';
import { followTournament, getDataErrorMessage, getPublicTournamentStatus, type GalleryData, type PredictionsData, type PublicTournamentData } from '@tournois/supabase';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Image, Linking, Modal, Pressable, ScrollView, Share, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { PublicAnnouncements } from '@/components/calls/public-announcements';
import { ChevronLeftIcon, ShareIcon } from '@/components/icons';
import { GallerySection } from '@/components/public/gallery-section';
import { PredictionsSection } from '@/components/public/predictions-section';
import { DrawsSection, InfosSection, ProgrammeSection, TeamsSection, shortDay, type ShareOpener } from '@/components/public/public-sections';
import { LoadState } from '@/components/tournament/ui';
import { PresentedBy } from '@/components/sponsors/public-partners';
import { TournamentLogo } from '@/components/tournament-logo';
import { OfficialBadge, PlacesChips, StatusPill } from '@/components/tournament-status';
import { TrophyIcon } from '@/components/trophy-icon';
import { LiveScoresContext } from '@/components/live/live-context';
import { useAuth } from '@/lib/auth';
import { useLiveScores } from '@/lib/live';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { publicTournamentUrl, setPendingPath, shareTeamCalendar, usePublicTournament } from '@/lib/public';
import { supabase } from '@/lib/supabase';
import { useRouteParam } from '@/lib/tournament-data';
import { useData } from '@/lib/use-data';
import { ThemeOverride, createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Page publique d'un tournoi dans l'app (lot 6, maquette Public-Mobile) : ouverte depuis la recherche, les
 * tournois suivis du tableau de bord ou un lien `tournois://t/<slug>`. Accessible sans compte ; « Suivre »
 * demande un compte (retour ici après la connexion). Aux couleurs imposées par l'organisateur, s'il y en a.
 */
export default function PublicTournamentScreen() {
  const slug = useRouteParam('slug');
  const { data, loading, error, reload, today, refresh, offline } = usePublicTournament(slug);
  const theme = data?.status === 'ok' && data.data.page.theme !== 'visitor' ? data.data.page.theme : null;
  return (
    <ThemeOverride themeId={theme}>
      {data?.status === 'ok' ? (
        <Page data={data.data} slug={slug} today={today} refresh={refresh} offline={offline} />
      ) : (
        <Message status={data?.status ?? null} loading={loading} error={error} onRetry={reload} />
      )}
    </ThemeOverride>
  );
}

function TopBar({ onShare }: { onShare?: () => void }) {
  const styles = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const tc = useTranslations('common');
  const t = useTranslations('publicPage');
  return (
    <View style={styles.topBar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tc('back')}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        style={({ pressed }) => [styles.round, pressed && styles.pressed]}>
        <ChevronLeftIcon color={colors.text} />
      </Pressable>
      <View style={styles.logo} accessibilityLabel="Teranga Padel">
        <TrophyIcon size={20} />
        <Text style={styles.logoText}>
          {BRAND_NAME.start}
          <Text style={styles.accent}>{BRAND_NAME.end}</Text>
        </Text>
      </View>
      {onShare ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('shareTitle')} onPress={onShare} style={({ pressed }) => [styles.round, pressed && styles.pressed]}>
          <ShareIcon size={20} color={colors.text} />
        </Pressable>
      ) : (
        <View style={styles.roundPlaceholder} />
      )}
    </View>
  );
}

function Message({ status, loading, error, onRetry }: { status: 'unpublished' | 'notFound' | null; loading: boolean; error: string | null; onRetry: () => void }) {
  const styles = useStyles();
  const t = useTranslations('publicPage');
  const paddingTop = useScreenTopPadding();
  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop: paddingTop - 40 }]}>
      <TopBar />
      {status ? (
        <View style={styles.message}>
          <Text style={styles.messageTitle}>{t(status === 'unpublished' ? 'unpublishedTitle' : 'notFoundTitle')}</Text>
          <Text style={styles.messageText}>{t(status === 'unpublished' ? 'unpublishedText' : 'notFoundText')}</Text>
        </View>
      ) : (
        <LoadState loading={loading} error={error} onRetry={onRetry} />
      )}
    </ScrollView>
  );
}

function Page({ data: loaded, slug, today, refresh, offline }: { data: PublicTournamentData; slug: string; today: string; refresh: boolean; offline: boolean }) {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations('publicPage');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const paddingTop = useScreenTopPadding();
  const { session } = useAuth();
  // Pronostics relus après un enregistrement, valables tant que la page n'a pas été relue.
  const [predictions, setPredictions] = useState<{ base: PublicTournamentData; value: PredictionsData } | null>(null);
  // Galerie relue après un ajout ou une action, valable tant que la page n'a pas été relue.
  const [gallery, setGallery] = useState<{ base: PublicTournamentData; value: GalleryData } | null>(null);
  const updateGallery = useCallback((value: GalleryData) => setGallery({ base: loaded, value }), [loaded]);
  // Direct (lot 5) : score point par point et statut des matchs, en temps réel.
  const { scores } = useLiveScores(loaded.board.tournament.id, { pollAlways: loaded.visibility !== 'public' });
  const data = useMemo(() => {
    const withPredictions = predictions && predictions.base === loaded ? { ...loaded, predictions: predictions.value } : loaded;
    const base = gallery && gallery.base === loaded ? { ...withPredictions, gallery: gallery.value } : withPredictions;
    return scores ? { ...base, board: withLiveStatuses(base.board, scores.live) } : base;
  }, [predictions, gallery, loaded, scores]);
  const { board, page } = data;
  const { onglet } = useLocalSearchParams<{ onglet?: string }>();
  const [following, setFollowing] = useState(data.following);
  const [followBusy, setFollowBusy] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const tm = useTranslations('tournamentMedia');
  const ts = useTranslations('mobile.tournamentStatus');
  const status = useData(`tournament-status-${data.publicSlug}`, () => getPublicTournamentStatus(supabase, data.publicSlug));
  const tabs = publicTabs(page, { predictions: data.predictions.enabled && data.predictions.draws.length > 0, photos: data.gallery.enabled });
  // `?onglet=pronostics` / `?onglet=photos` : retour sur l'onglet après la connexion.
  const wanted: PublicTab | null = onglet === 'pronostics' ? 'predictions' : onglet === 'photos' ? 'photos' : null;
  const [tab, setTab] = useState<PublicTab>(wanted && tabs.includes(wanted) ? wanted : tabs[0]);
  const activeTab = tabs.includes(tab) ? tab : tabs[0];
  const live = liveMatches(board);
  const dayIndex = tournamentDayIndex(board.tournament.startsOn, board.tournament.endsOn, today);
  const signedIn = !!session && !!data.userId;

  const toggleFollow = async () => {
    setFollowError(null);
    if (!signedIn) {
      setAskSignIn((v) => !v);
      return;
    }
    setFollowBusy(true);
    try {
      setFollowing(await followTournament(supabase, slug, !following));
    } catch (e) {
      setFollowError(getDataErrorMessage(e));
    } finally {
      setFollowBusy(false);
    }
  };

  const goSignIn = (path: Href) => {
    setPendingPath(`/t/${slug}`);
    router.push(path);
  };

  // Visuels à partager : mêmes règles que le back-office ; un joueur ne lit que les tournois publics.
  const share = useMemo<ShareOpener>(() => {
    const viewer = { role: data.myRole, userId: data.userId };
    const allowed = !!data.userId && (data.visibility === 'public' || !!data.myRole);
    const open = (params: Record<string, string>) => () => router.push({ pathname: '/partager', params: { tournoi: board.tournament.id, ...params } });
    return {
      match: (m) => (allowed && canShareMatch(board, m, viewer) ? open({ match: m.id }) : null),
      palmares: (drawId) => (allowed && canSharePalmares(board, drawId, viewer) ? open({ tableau: drawId }) : null),
    };
  }, [board, data.myRole, data.userId, data.visibility, router]);

  return (
    <LiveScoresContext value={{ scores, slug }}>
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[styles.header, { paddingTop: paddingTop - 4 }]}>
          <TopBar onShare={() => setShareOpen(true)} />
          {data.preview && <Text style={styles.preview}>{t('preview')}</Text>}
          <View style={styles.identity}>
            <TournamentLogo name={board.tournament.name} logoUrl={data.media.logoUrl} size={64} fontSize={20} />
            <View style={styles.flex}>
              <Text style={styles.name} accessibilityRole="header">
                {board.tournament.name}
              </Text>
              <Text style={styles.details}>
                {sportLabel(i18n, board.tournament.sport)} · {data.city} · {formatDateArrow(i18n.locale, board.tournament.startsOn, board.tournament.endsOn)}
              </Text>
            </View>
          </View>
          {data.media.poster && (
            <Pressable
              accessibilityRole="imagebutton"
              accessibilityLabel={tm('posterAlt', { tournament: board.tournament.name })}
              onPress={() => data.media.poster && Linking.openURL(data.media.poster.url).catch(() => {})}
              style={[styles.poster, { aspectRatio: data.media.poster.width / data.media.poster.height }]}>
              <Image source={{ uri: data.media.poster.url }} resizeMode="cover" style={styles.posterImage} />
            </Pressable>
          )}
          {data.sponsorDisplay.header && <PresentedBy sponsors={data.sponsors} />}
          <View style={styles.badges}>
            {page.sections.results && live.length > 0 && (
              <View style={styles.liveBadge}>
                <View style={styles.liveDot} />
                <Text style={styles.liveBadgeText}>{t('liveBadge', { count: live.length })}</Text>
              </View>
            )}
            {status.data && <StatusPill status={status.data.status} />}
            {status.data?.official && <OfficialBadge />}
            {dayIndex && <Text style={styles.dayIndex}>{i18n.t('core.dates.dayOf', dayIndex)}</Text>}
          </View>
          {!!status.data?.draws.length && (
            <View style={styles.places}>
              <Text style={styles.placesTitle}>{ts('placesTitle')}</Text>
              <PlacesChips draws={status.data.draws} />
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: following, busy: followBusy }}
            onPress={toggleFollow}
            disabled={followBusy}
            style={({ pressed }) => [styles.follow, following && styles.followOn, pressed && styles.pressed]}>
            <Text style={[styles.followText, following && styles.followTextOn]}>{following ? t('following') : t('follow')}</Text>
          </Pressable>
          <Text style={styles.hint}>{following ? t('followingHint') : t('followHint')}</Text>
          {following && (
            <Text accessibilityRole="button" onPress={toggleFollow} style={styles.unfollow}>
              {t('unfollow')}
            </Text>
          )}
          {!!followError && <Text style={styles.error}>{errorText(followError)}</Text>}
          {askSignIn && !signedIn && (
            <View style={styles.signIn}>
              <Text style={styles.signInTitle}>{t('followSignInTitle')}</Text>
              <Text style={styles.hintLeft}>{t('followSignInText')}</Text>
              <Pressable accessibilityRole="button" onPress={() => goSignIn('/connexion')} style={[styles.signInButton, styles.signInPrimary]}>
                <Text style={styles.signInPrimaryText}>{i18n.t('common.signIn')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => goSignIn('/inscription')} style={styles.signInButton}>
                <Text style={styles.signInText}>{i18n.t('common.signUp')}</Text>
              </Pressable>
            </View>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsBar} contentContainerStyle={styles.tabs} role="tablist" aria-label={t('tabsLabel')}>
          {tabs.map((key) => (
            <Pressable key={key} role="tab" aria-selected={key === activeTab} onPress={() => setTab(key)} style={[styles.tab, key === activeTab && styles.tabOn]}>
              <Text style={[styles.tabText, key === activeTab && styles.tabTextOn]} numberOfLines={1}>
                {t(`tabs.${key}`)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.content}>
          <PublicAnnouncements items={data.announcements ?? []} />
          <MyMatches data={data} today={today} slug={slug} share={share} />
          {activeTab === 'programme' && <ProgrammeSection data={data} today={today} share={share} />}
          {activeTab === 'draws' && <DrawsSection data={data} share={share} />}
          {activeTab === 'predictions' && (
            <PredictionsSection data={data} slug={slug} today={today} signedIn={signedIn} onUpdate={(value) => setPredictions({ base: loaded, value })} />
          )}
          {activeTab === 'teams' && <TeamsSection data={data} />}
          {activeTab === 'photos' && data.gallery.enabled && (
            <GallerySection slug={slug} tournamentName={board.tournament.name} signedIn={signedIn} initial={data.gallery} onUpdate={updateGallery} />
          )}
          {activeTab === 'infos' && <InfosSection data={data} />}
          {offline ? <Text style={styles.hintLeft}>{t('offline')}</Text> : refresh && <Text style={styles.hintLeft}>{t('autoRefresh')}</Text>}
          <Text style={styles.footer}>{t('poweredBy')}</Text>
        </View>
      </ScrollView>
      <ShareSheet visible={shareOpen} url={publicTournamentUrl(data.publicSlug)} name={board.tournament.name} onClose={() => setShareOpen(false)} />
    </View>
    </LiveScoresContext>
  );
}

/** « Mes matchs » du joueur connecté : prochains matchs, parcours, ajout à l'agenda (.ics). */
function MyMatches({ data, today, slug, share }: { data: PublicTournamentData; today: string; slug: string; share: ShareOpener }) {
  const styles = useStyles();
  const t = useTranslations('publicPage.mine');
  const router = useRouter();
  const i18n = useCoreI18n();
  const [calendar, setCalendar] = useState<'busy' | 'shared' | 'empty' | 'failed' | null>(null);
  const teams = myTeamSummaries(i18n, data.board, data.userId, today);
  if (!teams.length) return null;
  const when = (m: (typeof teams)[number]['upcoming'][number]['match']) =>
    m.day === null || m.start === null ? t('notScheduled') : m.day === today ? minutesToTime(m.start) : `${shortDay(i18n.locale, m.day)} ${minutesToTime(m.start)}`;
  const addToCalendar = async () => {
    setCalendar('busy');
    try {
      setCalendar(await shareTeamCalendar(i18n, slug, t('calendarShare')));
    } catch {
      setCalendar('failed');
    }
  };
  return (
    <View style={styles.mine}>
      <Text style={styles.mineTitle} accessibilityRole="header">
        {t('title')}
      </Text>
      {teams.map((s) => {
        const palmares = s.champion ? share.palmares(s.team.drawId) : null;
        return (
          <View key={s.team.id} style={styles.mineTeam}>
            <Text style={styles.signInTitle}>{t('team', { team: s.teamName, draw: s.drawName })}</Text>
            {s.champion && <Text style={styles.mineChampion}>🏆 {t('champion')}</Text>}
            {[...(s.live ? [s.live] : []), ...s.upcoming].map((u) => (
              <View key={u.match.id} style={styles.mineMatch}>
                <Text style={[styles.mineTime, u.match.status === 'in_progress' && styles.liveColor]}>{u.match.status === 'in_progress' ? '●' : when(u.match)}</Text>
                <View style={styles.flex}>
                  <Text style={[styles.mineVs, !u.opponentKnown && styles.mutedText]} numberOfLines={1}>
                    {t('versus', { team: u.opponent })}
                  </Text>
                  <Text style={styles.hintLeft} numberOfLines={1}>
                    {[data.board.courts.find((c) => c.id === u.match.courtId)?.name, u.stage].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </View>
            ))}
            {!s.live && s.upcoming.length === 0 && !s.champion && <Text style={styles.hintLeft}>{t('none')}</Text>}
            {s.journey.length > 0 && (
              <View style={styles.journey}>
                <Text style={styles.hintLeft}>{t('journey')}</Text>
                <View style={styles.journeySteps}>
                  {s.journey.map((step, i) => (
                    <View key={i} style={[styles.step, step.done ? styles.stepDone : styles.stepNext]}>
                      <Text style={styles.stepLabel}>{step.label}</Text>
                      <Text style={styles.hintLeft}>{step.detail}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}
            {palmares && (
              <Text accessibilityRole="button" onPress={palmares} style={styles.link}>
                {i18n.t('share.openPalmares')} →
              </Text>
            )}
          </View>
        );
      })}
      {data.board.tournament.playerScoreEntry && (
        <Text accessibilityRole="link" onPress={() => router.push('/mes-matchs')} style={styles.link}>
          {t('validate')} →
        </Text>
      )}
      <Pressable accessibilityRole="button" onPress={addToCalendar} disabled={calendar === 'busy'} style={({ pressed }) => [styles.calendar, pressed && styles.pressed]}>
        <Text style={styles.calendarText}>{t('calendar')}</Text>
      </Pressable>
      <Text style={styles.hintLeft} role="status">
        {calendar === 'empty' ? t('calendarEmpty') : calendar === 'failed' ? t('calendarFailed') : t('calendarHint')}
      </Text>
    </View>
  );
}

/** Partager la page : adresse, copie, partage du système et QR code (calculé localement). */
function ShareSheet({ visible, url, name, onClose }: { visible: boolean; url: string; name: string; onClose: () => void }) {
  const styles = useStyles();
  const t = useTranslations('publicPage');
  const tc = useTranslations('common');
  const [copied, setCopied] = useState(false);
  const qr = useMemo(() => qrCode(url), [url]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={tc('close')}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.sheetTitle}>{t('shareTitle')}</Text>
          <View style={styles.qr}>
            <Svg width={200} height={200} viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} accessibilityLabel={t('qrTitle')}>
              <Rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill="#FFFFFF" />
              <Path d={qr.path} fill="#0B2423" />
            </Svg>
          </View>
          <Text style={styles.hint}>{t('qrHint')}</Text>
          <Text style={styles.url} selectable>
            {displayableUrl(url)}
          </Text>
          <View style={styles.sheetButtons}>
            <Pressable
              accessibilityRole="button"
              onPress={async () => {
                await Clipboard.setStringAsync(url).catch(() => {});
                setCopied(true);
              }}
              style={[styles.signInButton, styles.flex]}>
              <Text style={styles.signInText}>{copied ? t('copied') : t('copyLink')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => Share.share({ message: `${t('shareText', { name })}\n${url}`, url }).catch(() => {})}
              style={[styles.signInButton, styles.signInPrimary, styles.flex]}>
              <Text style={styles.signInPrimaryText}>{t('share')}</Text>
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.signInButton}>
            <Text style={styles.signInText}>{tc('close')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  scroll: { paddingBottom: 32 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 16, gap: 14 },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.8 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
  roundPlaceholder: { width: 44, height: 44 },
  logo: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  logoText: { fontFamily: fontFamily.display, fontSize: 16, color: c.text },
  accent: { color: c.accent },
  places: { gap: 6 },
  placesTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.6 },
  poster: { width: '100%', maxWidth: 520, alignSelf: 'center', borderRadius: 20, overflow: 'hidden', backgroundColor: c.card },
  posterImage: { width: '100%', height: '100%' },
  header: { paddingHorizontal: 20, paddingBottom: 20, backgroundColor: c.backgroundDeep, gap: 12 },
  preview: { padding: 10, borderRadius: 12, backgroundColor: c.warningSurface, borderWidth: 1, borderColor: c.warningBorder, color: c.warning, fontFamily: fontFamily.body, fontSize: 13 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  name: { fontFamily: fontFamily.display, fontSize: 26, lineHeight: 28, color: c.text },
  details: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, backgroundColor: withAlpha(c.live, 0.15) },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.live },
  liveBadgeText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.live },
  liveColor: { color: c.live },
  dayIndex: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  follow: { height: 50, borderRadius: 25, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  followOn: { backgroundColor: c.card, borderWidth: 2, borderColor: c.accent },
  followText: { fontFamily: fontFamily.display, fontSize: 15, letterSpacing: 1, color: c.onAccent },
  followTextOn: { color: c.accent },
  hint: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted, textAlign: 'center' },
  hintLeft: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  unfollow: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.textMuted, textAlign: 'center', textDecorationLine: 'underline' },
  error: { fontFamily: fontFamily.body, fontSize: 13, color: c.danger, textAlign: 'center' },
  signIn: { padding: 14, borderRadius: 18, backgroundColor: c.card, gap: 8 },
  signInTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  signInButton: { minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  signInPrimary: { backgroundColor: c.accent, borderColor: c.accent },
  signInText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  signInPrimaryText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.onAccent },
  tabsBar: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: c.borderSubtle, backgroundColor: c.background },
  tabs: { flexGrow: 1, flexDirection: 'row', gap: 4, paddingVertical: 10, paddingHorizontal: 12 },
  tab: { flexGrow: 1, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  tabOn: { backgroundColor: c.text },
  tabText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  tabTextOn: { color: c.background },
  footer: { marginTop: 8, fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted, textAlign: 'center' },
  message: { marginTop: 40, padding: 20, borderRadius: 18, backgroundColor: c.card, gap: 8 },
  messageTitle: { fontFamily: fontFamily.display, fontSize: 22, color: c.text },
  messageText: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: c.textMuted },
  mine: { padding: 14, borderRadius: 18, borderWidth: 2, borderColor: c.accent, backgroundColor: c.card, gap: 10 },
  mineTitle: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  mineTeam: { gap: 8 },
  mineChampion: { padding: 10, borderRadius: 12, backgroundColor: c.accent, fontFamily: fontFamily.display, fontSize: 15, color: c.onAccent, overflow: 'hidden' },
  mineMatch: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, backgroundColor: c.background },
  mineTime: { width: 70, fontFamily: fontFamily.display, fontSize: 14, color: c.text },
  mineVs: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  mutedText: { color: c.textMuted },
  journey: { gap: 6 },
  journeySteps: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  step: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 12 },
  stepDone: { backgroundColor: c.glow },
  stepNext: { borderWidth: 1, borderStyle: 'dashed', borderColor: c.fieldBorder },
  stepLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  calendar: { minHeight: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  calendarText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.onAccent },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: 20, paddingBottom: 32, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: c.card, gap: 12 },
  sheetTitle: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  qr: { alignItems: 'center' },
  url: { padding: 10, borderRadius: 12, backgroundColor: c.background, fontFamily: fontFamily.display, fontSize: 14, color: c.text, textAlign: 'center' },
  sheetButtons: { flexDirection: 'row', gap: 8 },
}));
