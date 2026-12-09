import {
  entryFeeLabel,
  boardLiveState,
  liveDisplay,
  boardChampions,
  boardStandings,
  boardTeamName,
  contactLink,
  dayProgramme,
  defaultProgrammeDay,
  directionsUrl,
  formatDateRange,
  formatNumber,
  formatScore,
  intlTag,
  knockoutMatchLabel,
  matchSides,
  matchStage,
  minutesToTime,
  parseIsoDate,
  phaseLabel,
  poolLabel,
  programmeDays,
  qualificationRule,
  qualificationText,
  scoreColumns,
  showsSetAndGameDiff,
  signedDiff,
  teamWeight,
  withAlpha,
  type BoardMatch,
  type CoreI18n,
  type TournamentBoard,
} from '@tournois/core';
import { getEntryFees, type PublicEntryFees, type PublicTournamentData } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { PublicPartners } from '@/components/sponsors/public-partners';
import { ShareIcon } from '@/components/icons';
import { useLiveContext } from '@/components/live/live-context';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** Cible d'un visuel à partager (null : pas le droit, ou rien à partager). */
export type ShareOpener = {
  match: (match: BoardMatch) => (() => void) | null;
  palmares: (drawId: string) => (() => void) | null;
};

export function shortDay(locale: string, iso: string): string {
  return new Intl.DateTimeFormat(intlTag(locale), { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(parseIsoDate(iso)).toLocaleUpperCase(intlTag(locale));
}

const stageLine = (i18n: CoreI18n, board: TournamentBoard, m: BoardMatch) =>
  [board.draws.find((d) => d.id === m.drawId)?.name, matchStage(i18n, board, m)].filter(Boolean).join(' · ');
const courtName = (board: TournamentBoard, m: Pick<BoardMatch, 'courtId'>) => board.courts.find((c) => c.id === m.courtId)?.name ?? '';
const resultText = (i18n: CoreI18n, board: TournamentBoard, m: BoardMatch) =>
  m.finish === 'walkover' ? i18n.t('scores.status.walkover') : formatScore(i18n, m.score, board.tournament.sport);

/* ---------- Programme ---------- */

/** Programme (maquette Public-Mobile) : jours, « En direct », « À venir », « Résultats du jour ». */
export function ProgrammeSection({ data, today, share }: { data: PublicTournamentData; today: string; share: ShareOpener }) {
  const styles = useStyles();
  const t = useTranslations('publicPage');
  const i18n = useCoreI18n();
  const { board, page } = data;
  const days = programmeDays(board);
  const fallback = defaultProgrammeDay(days, today);
  const [chosen, setChosen] = useState<string | null>(null);
  const day = chosen && days.includes(chosen) ? chosen : fallback;
  if (!day) return <Text style={styles.emptyCard}>{t('noProgramme')}</Text>;
  const p = dayProgramme(board, day, { allLive: day === fallback });
  const index = days.indexOf(day);
  const around = days.slice(Math.max(0, Math.min(index - 1, days.length - 3)), Math.max(0, Math.min(index - 1, days.length - 3)) + 3);
  return (
    <>
      <View style={styles.days} role="radiogroup" aria-label={t('dayChoice')}>
        {around.map((d) => (
          <Pressable key={d} role="radio" aria-checked={d === day} onPress={() => setChosen(d)} style={[styles.day, d === day && styles.dayOn]}>
            <Text style={[styles.dayText, d === day && styles.dayTextOn]}>{shortDay(i18n.locale, d)}</Text>
          </Pressable>
        ))}
      </View>
      {page.sections.results && p.live.length > 0 && (
        <>
          <Text style={styles.h2} accessibilityRole="header">
            {t('live')}
          </Text>
          {p.live.map((m) => (
            <LiveCard key={m.id} board={board} match={m} />
          ))}
        </>
      )}
      {page.sections.programme && (
        <>
          <Text style={styles.h2} accessibilityRole="header">
            {t('upcoming')}
          </Text>
          {p.upcoming.length ? (
            <View style={styles.card}>
              {p.upcoming.map((m, i) => (
                <MatchRow key={m.id} board={board} match={m} last={i === p.upcoming.length - 1} />
              ))}
            </View>
          ) : (
            <Text style={styles.emptyCard}>{t('noMatchThatDay')}</Text>
          )}
        </>
      )}
      {page.sections.results && p.results.length > 0 && (
        <>
          <Text style={styles.h2} accessibilityRole="header">
            {t('results')}
          </Text>
          <View style={styles.card}>
            {p.results.map((m, i) => (
              <MatchRow key={m.id} board={board} match={m} last={i === p.results.length - 1} onShare={share.match(m)} />
            ))}
          </View>
        </>
      )}
    </>
  );
}

/** Carte « En direct » : terrain, tableau, équipes et score en direct (LIVE scoring) ; ouvre la page du match. */
function LiveCard({ board, match }: { board: TournamentBoard; match: BoardMatch }) {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations('publicPage');
  const tl = useTranslations('live');
  const i18n = useCoreI18n();
  const { scores, slug } = useLiveContext();
  const sides = matchSides(i18n, board, match);
  const state = boardLiveState(board, match, scores?.live, scores?.goldenPoint[match.drawId]);
  const display = state && state.started ? liveDisplay(state, tl('adv')) : null;
  const columns = scoreColumns(display?.score ?? match.score, display?.points ?? null);
  return (
    <Pressable
      accessibilityRole="link"
      disabled={!slug}
      onPress={() => slug && router.push({ pathname: '/t/[slug]/direct', params: { slug, match: match.id } })}
      style={({ pressed }) => [styles.liveCard, pressed && { opacity: 0.85 }]}>
      <View style={styles.rowBetween}>
        <Text style={styles.liveLabel}>● {t('liveOn', { court: courtName(board, match) || '—' })}</Text>
        <Text style={styles.liveStage} numberOfLines={1}>
          {stageLine(i18n, board, match)}
        </Text>
      </View>
      {(['a', 'b'] as const).map((side) => (
        <View key={side} style={styles.rowBetween}>
          <Text style={styles.liveTeam} numberOfLines={1}>
            {display?.server === side ? '● ' : ''}
            {sides[side].text}
          </Text>
          <Text style={styles.liveScore}>{columns[side].length ? columns[side].join(' · ') : '–'}</Text>
        </View>
      ))}
      {columns.a.length === 0 && <Text style={styles.liveSoon}>{t('liveScoreSoon')}</Text>}
      {slug && <Text style={styles.liveSoon}>{tl('watch')} ›</Text>}
    </Pressable>
  );
}

function MatchRow({ board, match, last, onShare }: { board: TournamentBoard; match: BoardMatch; last: boolean; onShare?: (() => void) | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('publicPage');
  const ts = useTranslations('share');
  const i18n = useCoreI18n();
  const sides = matchSides(i18n, board, match);
  const done = match.status === 'finished';
  return (
    <View style={[styles.matchRow, !last && styles.divider]}>
      {!done && <Text style={styles.time}>{match.start !== null ? minutesToTime(match.start) : '—'}</Text>}
      <View style={styles.flex}>
        <Text style={[styles.strong, sides.a.place && styles.muted, done && match.winner === match.teamA && styles.accentText]} numberOfLines={1}>
          {sides.a.text}
        </Text>
        <Text style={[styles.body, (sides.b.place || (done && match.winner !== match.teamB)) && styles.muted, done && match.winner === match.teamB && styles.accentStrong]} numberOfLines={1}>
          {sides.b.text}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {[courtName(board, match), stageLine(i18n, board, match)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {match.status === 'in_progress' && <LiveBadge matchId={match.id} label={`● ${t('statusLive')}`} style={styles.liveText} />}
      {done && <Text style={styles.score}>{resultText(i18n, board, match)}</Text>}
      {onShare && (
        <Pressable accessibilityRole="button" accessibilityLabel={ts('openResult')} onPress={onShare} hitSlop={6} style={styles.iconButton}>
          <ShareIcon size={18} color={colors.textMuted} />
        </Pressable>
      )}
    </View>
  );
}

/* ---------- Tableaux ---------- */

export function DrawsSection({ data, share }: { data: PublicTournamentData; share: ShareOpener }) {
  const styles = useStyles();
  const t = useTranslations('publicPage');
  const tm = useTranslations('matches');
  const ts = useTranslations('share');
  const i18n = useCoreI18n();
  const { board, drawList } = data;
  const [drawId, setDrawId] = useState<string | null>(null);
  if (!drawList.length) return <Text style={styles.emptyCard}>{t('noDraws')}</Text>;
  const current = drawList.find((d) => d.id === drawId) ?? drawList.find((d) => d.teamsPublic) ?? drawList[0];
  const draw = board.draws.find((d) => d.id === current.id);
  const setsAndGames = showsSetAndGameDiff(board.tournament.sport);
  const standings = draw ? boardStandings(board, draw.id) : [];
  const rule = qualificationRule({ teams: current.qualifiedCount, pools: Math.max(1, current.poolCount), qualified: current.qualifiedCount });
  const champions = draw ? boardChampions(board).get(draw.id) : undefined;
  const matches = board.matches.filter((m) => m.drawId === current.id);
  const main = matches.filter((m) => !m.poolId && m.bracket === 'main');
  const consolation = matches.filter((m) => m.bracket === 'consolation');
  const palmares = draw ? share.palmares(draw.id) : null;
  const summary = [
    t('teamCount', { count: current.confirmedTeams }),
    current.poolCount > 0 ? t('poolCount', { count: current.poolCount }) : null,
    current.poolCount > 0 ? qualificationText(i18n, { teams: current.teamCount, pools: current.poolCount, qualified: current.qualifiedCount }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const cols = setsAndGames
    ? [tm('playedShort'), tm('winsShort'), tm('lossesShort'), tm('setDiffShort'), tm('gameDiffShort')]
    : [tm('playedShort'), tm('diffShort'), tm('pointsShort')];
  return (
    <>
      <Chips items={drawList.map((d) => ({ id: d.id, label: d.name }))} current={current.id} onSelect={setDrawId} />
      <Text style={styles.meta}>{summary}</Text>
      {!current.teamsPublic || !draw ? (
        <Text style={styles.emptyCard}>{t('teamsHidden')}</Text>
      ) : (
        <>
          {champions?.champion && (
            <View style={styles.champion}>
              <Text style={styles.championKicker}>🏆 {t('champion').toLocaleUpperCase(i18n.locale)}</Text>
              <Text style={styles.championName}>{boardTeamName(i18n, board, champions.champion)}</Text>
              {champions.consolation && <Text style={styles.championSub}>{t('consolationChampion', { team: boardTeamName(i18n, board, champions.consolation) })}</Text>}
              {palmares && (
                <Pressable accessibilityRole="button" onPress={palmares} style={styles.championShare}>
                  <Text style={styles.championShareText}>{ts('openPalmares')}</Text>
                </Pressable>
              )}
            </View>
          )}
          {current.poolCount > 0 && standings.length === 0 && <Text style={styles.emptyCard}>{t('poolsPending')}</Text>}
          {standings.map((s) => (
            <View key={s.pool.id} style={styles.card}>
              <Text style={styles.poolTitle}>{poolLabel(i18n, s.pool.position)}</Text>
              <View style={[styles.tableRow, styles.tableHead]}>
                <Text style={[styles.th, styles.teamCol]}>{tm('team')}</Text>
                {cols.map((c) => (
                  <Text key={c} style={[styles.th, styles.numCol, c.length > 2 && styles.wideCol]}>
                    {c}
                  </Text>
                ))}
              </View>
              {s.rows.map((r) => {
                const values = setsAndGames
                  ? [r.played, r.wins, r.losses, signedDiff(r.mainFor - r.mainAgainst), signedDiff(r.secondFor - r.secondAgainst)]
                  : [r.played, signedDiff(r.mainFor - r.mainAgainst), r.points];
                return (
                  <View key={r.teamId} style={[styles.tableRow, s.complete && r.rank <= rule.perPool && styles.qualified]}>
                    <Text style={[styles.td, styles.teamCol]} numberOfLines={1}>
                      <Text style={[styles.strong, r.rank <= rule.perPool && styles.accentText]}>{r.rank}</Text> {boardTeamName(i18n, board, r.teamId)}
                    </Text>
                    {values.map((v, i) => (
                      <Text key={i} style={[styles.td, styles.numCol, cols[i].length > 2 && styles.wideCol]}>
                        {String(v)}
                      </Text>
                    ))}
                  </View>
                );
              })}
            </View>
          ))}
          <Bracket title={tm('knockout')} list={main} board={board} share={share} pending={t('knockoutPending')} />
          {consolation.length > 0 && <Bracket title={i18n.t('core.consolation.title')} list={consolation} board={board} share={share} />}
        </>
      )}
    </>
  );
}

function Bracket({ title, list, board, share, pending }: { title: string; list: BoardMatch[]; board: TournamentBoard; share: ShareOpener; pending?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const ts = useTranslations('share');
  const i18n = useCoreI18n();
  const phases = [...new Set(list.map((m) => m.phase))];
  if (!phases.length) return null;
  return (
    <View style={[styles.card, styles.bracket]}>
      <Text style={styles.poolTitleFlat}>{title}</Text>
      {!!pending && list.every((m) => !m.teamA && !m.teamB) && <Text style={styles.meta}>{pending}</Text>}
      {phases.map((phase) => (
        <View key={phase} style={styles.phase}>
          <Text style={styles.th}>{phaseLabel(i18n, phase)}</Text>
          <View style={styles.bracketGrid}>
            {list
              .filter((m) => m.phase === phase)
              .sort((a, b) => a.slot - b.slot)
              .map((m) => {
                const sides = matchSides(i18n, board, m);
                const done = m.status === 'finished';
                const open = share.match(m);
                return (
                  <View key={m.id} style={[styles.bracketMatch, m.status === 'in_progress' && { borderColor: colors.live, borderWidth: 2 }]}>
                    <Text style={styles.metaSmall}>{knockoutMatchLabel(i18n, m.phase, m.slot, m.bracket)}</Text>
                    {(
                      [
                        [sides.a, m.teamA],
                        [sides.b, m.teamB],
                      ] as const
                    ).map(([side, team], i) => (
                      <Text key={i} numberOfLines={1} style={[styles.bracketTeam, side.place && styles.muted, done && m.winner === team && styles.accentStrong]}>
                        {done && m.winner === team ? '✓ ' : ''}
                        {side.text}
                      </Text>
                    ))}
                    {done && <Text style={styles.bracketScore}>{resultText(i18n, board, m)}</Text>}
                    {open && (
                      <Pressable accessibilityRole="button" accessibilityLabel={ts('openResult')} onPress={open} hitSlop={6} style={styles.bracketShare}>
                        <ShareIcon size={16} color={colors.textMuted} />
                      </Pressable>
                    )}
                  </View>
                );
              })}
          </View>
        </View>
      ))}
    </View>
  );
}

function Chips({ items, current, onSelect }: { items: { id: string; label: string }[]; current: string; onSelect: (id: string) => void }) {
  const styles = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {items.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" aria-pressed={item.id === current} onPress={() => onSelect(item.id)} style={[styles.chip, item.id === current && styles.chipOn]}>
          <Text style={[styles.chipText, item.id === current && styles.chipTextOn]}>{item.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/* ---------- Équipes ---------- */

export function TeamsSection({ data }: { data: PublicTournamentData }) {
  const styles = useStyles();
  const t = useTranslations('publicPage');
  const wt = useTranslations('waitlist.public');
  const i18n = useCoreI18n();
  const { board, drawList } = data;
  const visible = drawList.filter((d) => d.teamsPublic && board.draws.some((x) => x.id === d.id));
  const hidden = drawList.filter((d) => !d.teamsPublic);
  const [drawId, setDrawId] = useState<string | null>(null);
  const current = visible.find((d) => d.id === drawId) ?? visible[0];
  const draw = current ? board.draws.find((d) => d.id === current.id) : undefined;
  const teams = current ? board.teams.filter((x) => x.drawId === current.id).sort((a, b) => a.ts - b.ts) : [];
  return (
    <>
      {visible.length > 0 && <Chips items={visible.map((d) => ({ id: d.id, label: `${d.name} · ${d.confirmedTeams}` }))} current={current?.id ?? ''} onSelect={setDrawId} />}
      {hidden.length > 0 && <Text style={styles.meta}>{t('hiddenDraws', { draws: hidden.map((d) => d.name).join(', ') })}</Text>}
      {teams.length === 0 ? (
        <Text style={styles.emptyCard}>{t('noTeams')}</Text>
      ) : (
        <View style={styles.card}>
          {teams.map((team, i) => {
            const seeds = data.seeds[team.id];
            const weight = draw ? teamWeight(draw.kind, { seed: seeds?.team, playerSeeds: seeds?.players }) : null;
            const playerSeeds = draw?.kind !== 'team' ? (seeds?.players ?? []).filter((s): s is number => typeof s === 'number') : [];
            const named = !!team.name?.trim();
            return (
              <View key={team.id} style={[styles.matchRow, i < teams.length - 1 && styles.divider]}>
                <Text style={styles.ts}>{i18n.t('core.seedBadge', { rank: team.ts })}</Text>
                <View style={styles.flex}>
                  <Text style={styles.strong}>{named ? team.name : team.players.map((p) => p.fullName).join(' / ')}</Text>
                  {named && team.players.length > 0 && <Text style={styles.meta}>{team.players.map((p) => p.fullName).join(', ')}</Text>}
                  {playerSeeds.length > 1 && <Text style={styles.meta}>{playerSeeds.map((s) => formatNumber(i18n.locale, s)).join(' · ')}</Text>}
                </View>
                {weight !== null && <Text style={styles.score}>{formatNumber(i18n.locale, weight)}</Text>}
              </View>
            );
          })}
        </View>
      )}
      {/* Liste d'attente : un nombre, jamais les noms. */}
      {!!current?.waitlisted && <Text style={styles.meta}>{wt('count', { count: current.waitlisted })}</Text>}
    </>
  );
}

/* ---------- Infos ---------- */

export function InfosSection({ data }: { data: PublicTournamentData }) {
  const styles = useStyles();
  const t = useTranslations('publicPage');
  const tp = useTranslations('payments');
  // Prix d'inscription des tableaux (publics).
  const [fees, setFees] = useState<PublicEntryFees | null>(null);
  useEffect(() => {
    let cancelled = false;
    getEntryFees(supabase, data.publicSlug)
      .then((f) => {
        if (!cancelled) setFees(f);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [data.publicSlug]);
  const feeDraws = fees ? data.board.draws.filter((d) => fees.fees[d.id]) : [];
  const tm = useTranslations('tournamentMedia');
  const i18n = useCoreI18n();
  const { board, page } = data;
  const contact = contactLink(page.contact);
  const firsts = board.days.map((d) => d.first);
  const lasts = board.days.map((d) => d.last);
  const same = firsts.every((f) => f === firsts[0]) && lasts.every((l) => l === lasts[0]);
  const hours = board.days.length ? t(same ? 'hours' : 'hoursRange', { from: minutesToTime(Math.min(...firsts)), to: minutesToTime(Math.max(...lasts)) }) : null;
  const open = (url: string) => (url.startsWith('http') ? WebBrowser.openBrowserAsync(url) : Linking.openURL(url)).catch(() => {});
  const poster = data.media.poster;
  return (
    <>
      {poster && (
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={tm('posterAlt', { tournament: board.tournament.name })}
          onPress={() => open(poster.url)}
          style={[styles.poster, { aspectRatio: poster.width / poster.height }, poster.orientation === 'portrait' && styles.posterPortrait]}>
          <Image source={{ uri: poster.url }} resizeMode="contain" style={styles.posterImage} />
        </Pressable>
      )}
      {!!page.description && <Text style={styles.description}>{page.description}</Text>}
      {page.sections.infos && (
        <View style={styles.card}>
          <View style={[styles.info, styles.divider]}>
            <Text style={styles.metaSmall}>{t('place')}</Text>
            <Text style={styles.strong}>{data.venue}</Text>
            <Text style={styles.body}>{[page.address, data.city].filter(Boolean).join(', ')}</Text>
            <Text accessibilityRole="link" onPress={() => open(directionsUrl([data.venue, page.address, data.city]))} style={styles.link}>
              {t('directions')} →
            </Text>
          </View>
          <View style={[styles.info, styles.divider]}>
            <Text style={styles.metaSmall}>{t('datesTitle')}</Text>
            <Text style={styles.strong}>{formatDateRange(i18n, board.tournament.startsOn, board.tournament.endsOn, true)}</Text>
            {!!hours && <Text style={styles.body}>{hours}</Text>}
          </View>
          {board.courts.length > 0 && (
            <View style={[styles.info, (feeDraws.length > 0 || data.organizerName || contact) && styles.divider]}>
              <Text style={styles.metaSmall}>{t('courts')}</Text>
              <Text style={styles.strong}>{board.courts.map((c) => c.name).join(' · ')}</Text>
            </View>
          )}
          {fees && feeDraws.length > 0 && (
            <View style={[styles.info, (data.organizerName || contact) && styles.divider]}>
              <Text style={styles.metaSmall}>{tp('publicFees')}</Text>
              {feeDraws.map((d) => (
                <Text key={d.id} style={styles.body}>
                  <Text style={styles.strong}>{d.name}</Text> · {entryFeeLabel(i18n, fees.fees[d.id], fees.currency)}
                </Text>
              ))}
            </View>
          )}
          {(data.organizerName || contact) && (
            <View style={styles.info}>
              <Text style={styles.metaSmall}>{t('organizer')}</Text>
              {!!data.organizerName && <Text style={styles.strong}>{data.organizerName}</Text>}
              {contact &&
                (contact.href ? (
                  <Text accessibilityRole="link" onPress={() => open(contact.href!)} style={styles.link}>
                    {t('contact')} → <Text style={styles.metaInline}>{contact.label}</Text>
                  </Text>
                ) : (
                  <Text style={styles.body}>{contact.label}</Text>
                ))}
            </View>
          )}
        </View>
      )}
      {data.sponsorDisplay.page && <PublicPartners sponsors={data.sponsors} />}
    </>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  h2: { fontFamily: fontFamily.display, fontSize: 20, lineHeight: 26, color: c.text, marginTop: 4 },
  card: { borderRadius: 18, backgroundColor: c.card, overflow: 'hidden' },
  emptyCard: { borderRadius: 18, backgroundColor: c.card, padding: 16, fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  days: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, paddingVertical: 9, borderRadius: 14, backgroundColor: c.card, alignItems: 'center' },
  dayOn: { backgroundColor: c.accent },
  dayText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  dayTextOn: { color: c.onAccent },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  liveCard: { padding: 14, borderRadius: 18, backgroundColor: c.text, gap: 8 },
  liveLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.live },
  liveStage: { flexShrink: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: withAlpha(c.background, 0.7) },
  liveTeam: { flex: 1, fontFamily: fontFamily.body, fontSize: 15, color: c.background },
  liveScore: { fontFamily: fontFamily.display, fontSize: 15, color: c.background },
  liveSoon: { fontFamily: fontFamily.body, fontSize: 11, color: withAlpha(c.background, 0.6) },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  time: { width: 52, fontFamily: fontFamily.display, fontSize: 17, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  body: { fontFamily: fontFamily.body, fontSize: 14, color: c.text },
  muted: { color: c.textMuted, fontFamily: fontFamily.body },
  accentText: { color: c.accent },
  accentStrong: { color: c.accent, fontFamily: fontFamily.bodySemiBold },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  metaSmall: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  metaInline: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  liveText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.live },
  score: { fontFamily: fontFamily.display, fontSize: 15, color: c.accent },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
  chips: { gap: 6, flexDirection: 'row' },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.card, justifyContent: 'center' },
  chipOn: { backgroundColor: c.accent },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  chipTextOn: { color: c.onAccent },
  champion: { borderRadius: 18, backgroundColor: c.accent, padding: 14, gap: 2 },
  championKicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, color: c.onAccent },
  championName: { fontFamily: fontFamily.display, fontSize: 20, color: c.onAccent },
  championSub: { fontFamily: fontFamily.body, fontSize: 13, color: c.onAccent },
  championShare: { marginTop: 8, alignSelf: 'flex-start', minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: c.onAccent, justifyContent: 'center' },
  championShareText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.onAccent },
  poolTitle: { fontFamily: fontFamily.display, fontSize: 16, color: c.text, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 },
  poolTitleFlat: { fontFamily: fontFamily.display, fontSize: 16, color: c.text },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.borderSubtle },
  tableHead: { borderTopWidth: 0, paddingVertical: 4 },
  qualified: { backgroundColor: withAlpha(c.glow, 0.6) },
  th: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.textMuted },
  td: { fontFamily: fontFamily.body, fontSize: 13, color: c.text },
  teamCol: { flex: 1, minWidth: 0 },
  numCol: { width: 26, textAlign: 'right' },
  wideCol: { width: 38 },
  bracket: { padding: 14, gap: 10 },
  phase: { gap: 6 },
  bracketGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bracketMatch: { flexBasis: '48%', flexGrow: 1, padding: 8, borderRadius: 10, backgroundColor: c.background, gap: 1 },
  bracketTeam: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text, paddingRight: 18 },
  bracketScore: { fontFamily: fontFamily.display, fontSize: 12, color: c.text },
  bracketShare: { position: 'absolute', right: 4, bottom: 4 },
  ts: { minWidth: 44, paddingVertical: 3, borderRadius: 10, backgroundColor: c.accent, color: c.onAccent, textAlign: 'center', fontFamily: fontFamily.display, fontSize: 13, overflow: 'hidden' },
  description: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 22, color: c.text },
  poster: { width: '100%', borderRadius: 18, overflow: 'hidden', backgroundColor: c.card, alignSelf: 'center' },
  posterPortrait: { width: '86%' },
  posterImage: { width: '100%', height: '100%' },
  info: { paddingVertical: 12, paddingHorizontal: 14, gap: 2 },
  link: { marginTop: 6, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
}));

/** « ● En direct » : ouvre la page du match en direct (lot 5). */
function LiveBadge({ matchId, label, style }: { matchId: string; label: string; style: object }) {
  const router = useRouter();
  const { slug } = useLiveContext();
  if (!slug) return <Text style={style}>{label}</Text>;
  return (
    <Pressable accessibilityRole="link" hitSlop={6} onPress={() => router.push({ pathname: '/t/[slug]/direct', params: { slug, match: matchId } })}>
      <Text style={style}>{label}</Text>
    </Pressable>
  );
}
