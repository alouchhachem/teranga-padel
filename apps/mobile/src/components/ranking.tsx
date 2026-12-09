import {
  getCurrentRanking,
  getDataErrorMessage,
  getMyPendingClaim,
  getMyRankedPlayer,
  linkMyPlayer,
  linkMyPlayerChoice,
  suggestRankedPlayers,
  type PlayerSuggestion,
  type LinkResult,
  type MyRankedPlayer,
  type RankingGender,
  type RankingRow,
} from '@tournois/supabase';
import { normalizePlayerName } from '@tournois/core';
import { useMemo, useState } from 'react';
import { FlatList, Image, Pressable, Text, TextInput, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { LoadState } from '@/components/tournament/ui';
import { useAuth, useDisplayName } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/*
 * Onglet Classement (thème Night Court) : en tête, la carte du joueur connecté (photo, rang, points,
 * évolution) ou l'invitation à relier son compte ; dessous, le classement général ASPS par onglet
 * Messieurs / Dames, avec recherche.
 */

const AQUA = '#3DD9C6';
const CORAL = '#FF7A66';

export function RankingScreen({ signedIn }: { signedIn: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.ranking');
  const paddingTop = useScreenTopPadding();
  const { session } = useAuth();
  const userId = signedIn ? (session?.user.id ?? null) : null;
  const [gender, setGender] = useState<RankingGender>('M');
  const [query, setQuery] = useState('');

  const ranking = useData(`ranking-${gender}`, () => getCurrentRanking(supabase, gender));
  const me = useData(`me-${userId ?? 'visitor'}`, () => (userId ? getMyRankedPlayer(supabase, userId) : Promise.resolve(null)));

  const rows = useMemo(() => {
    const all = ranking.data?.rows ?? [];
    const key = normalizePlayerName(query);
    return key ? all.filter((r) => normalizePlayerName(r.fullName).includes(key)) : all;
  }, [ranking.data, query]);

  const header = (
    <View style={[styles.header, { paddingTop }]}>
      <Text style={styles.title} accessibilityRole="header">
        {t('title')}
      </Text>
      {signedIn ? (
        <PlayerCard player={me.data} loading={me.loading} onLinked={me.reload} />
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('visitorTitle')}</Text>
          <Text style={styles.muted}>{t('visitorText')}</Text>
        </View>
      )}

      <View style={styles.segment} role="tablist">
        {(['M', 'F'] as const).map((g) => {
          const active = g === gender;
          return (
            <Pressable
              key={g}
              role="tab"
              aria-selected={active}
              onPress={() => setGender(g)}
              style={[styles.segmentItem, active && { backgroundColor: colors.accent }]}>
              <Text style={[styles.segmentText, { color: active ? colors.onAccent : colors.textMuted }]}>
                {g === 'M' ? t('men') : t('women')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t('search')}
        placeholderTextColor={colors.placeholder}
        style={styles.search}
        autoCorrect={false}
        accessibilityLabel={t('search')}
      />
      {ranking.data && <Text style={styles.edition}>{ranking.data.label}</Text>}
      {(ranking.loading || ranking.error) && !ranking.data && (
        <LoadState loading={ranking.loading} error={ranking.error} onRetry={ranking.reload} />
      )}
    </View>
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(r) => r.playerId}
      ListHeaderComponent={header}
      ListEmptyComponent={ranking.data ? <Text style={[styles.muted, styles.empty]}>{t('empty')}</Text> : undefined}
      ListFooterComponent={ranking.data ? <Text style={styles.rules}>{t('rules')}</Text> : undefined}
      renderItem={({ item }) => <RankingLine row={item} mine={item.playerId === me.data?.playerId} />}
      initialNumToRender={30}
      keyboardShouldPersistTaps="handled"
    />
  );
}

function Evolution({ isNew, rankDelta }: { isNew: boolean; rankDelta: number | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.ranking');
  if (isNew) return <Text style={[styles.evo, { color: colors.accent }]}>{t('evolutionNew')}</Text>;
  if (!rankDelta) return <Text style={[styles.evo, { color: colors.textMuted }]}>{t('evolutionSame')}</Text>;
  return rankDelta > 0 ? (
    <Text style={[styles.evo, { color: AQUA }]}>{t('evolutionUp', { count: rankDelta })}</Text>
  ) : (
    <Text style={[styles.evo, { color: CORAL }]}>{t('evolutionDown', { count: -rankDelta })}</Text>
  );
}

function RankingLine({ row, mine }: { row: RankingRow; mine: boolean }) {
  const styles = useStyles();
  const t = useTranslations('mobile.ranking');
  const podium = row.rank <= 3;
  return (
    <View style={[styles.line, mine && styles.lineMine]}>
      <Text style={[styles.lineRank, podium && styles.lineRankPodium]}>{row.rank}</Text>
      <View style={styles.lineMain}>
        <Text style={styles.lineName} numberOfLines={1}>
          {row.fullName}
        </Text>
        <Text style={styles.lineSub}>{t('tournaments', { count: row.tournamentsPlayed })}</Text>
      </View>
      <View style={styles.lineRight}>
        <Text style={styles.linePoints}>{t('points', { points: row.points })}</Text>
        <Evolution isNew={row.isNew} rankDelta={row.rankDelta} />
      </View>
    </View>
  );
}

function PlayerCard({ player, loading, onLinked }: { player: MyRankedPlayer | null; loading: boolean; onLinked: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.ranking');
  const locale = useLocale();
  const { profile, session } = useAuth();
  const displayName = useDisplayName();
  const [linking, setLinking] = useState(false);
  const [result, setResult] = useState<LinkResult | null>(null);
  const metaAvatar = session?.user.user_metadata?.avatar_url;
  const avatarUrl = profile?.avatar_url ?? (typeof metaAvatar === 'string' ? metaAvatar : null);
  const name = player?.fullName ?? displayName;
  const initial = name.trim().charAt(0).toLocaleUpperCase(locale) || '?';

  async function link() {
    setLinking(true);
    try {
      const outcome = await linkMyPlayer(supabase);
      setResult(outcome);
      if (outcome === 'linked' || outcome === 'already_linked') onLinked();
    } catch {
      setResult('not_found');
    } finally {
      setLinking(false);
    }
  }

  const main = player?.rankings[0];
  const other = player?.rankings[1];

  return (
    <View style={styles.playerCard}>
      <View style={styles.playerTop}>
        {avatarUrl ? (
          <Image source={{ uri: avatarUrl }} style={styles.photo} accessibilityIgnoresInvertColors />
        ) : (
          <View style={[styles.photo, styles.photoEmpty]} aria-hidden>
            <Text style={styles.photoInitial}>{initial}</Text>
          </View>
        )}
        <View style={styles.playerIdentity}>
          <Text style={styles.playerLabel}>{t('myRank')}</Text>
          <Text style={styles.playerName} numberOfLines={2}>
            {name}
          </Text>
        </View>
      </View>

      {main ? (
        <View style={styles.playerStats}>
          <View>
            <Text style={styles.statLabel}>{t('rankLabel')}</Text>
            <Text style={styles.bigRank}>{main.rank}</Text>
            <Text style={styles.statSub}>{t('rankOf', { rank: main.rank, total: main.total })}</Text>
          </View>
          <View style={styles.statRight}>
            <Text style={styles.bigPoints}>{t('points', { points: main.points })}</Text>
            <Evolution isNew={main.isNew} rankDelta={main.rankDelta} />
          </View>
        </View>
      ) : loading ? null : (
        <View style={styles.linkBox}>
          <Text style={styles.cardTitle}>{t('notLinkedTitle')}</Text>
          <Text style={styles.muted}>{result ? t(`link_${result}`) : t('notLinkedText')}</Text>
          {!result && (
            <Pressable
              accessibilityRole="button"
              disabled={linking}
              onPress={link}
              style={({ pressed }) => [styles.linkButton, { backgroundColor: colors.accent }, pressed && { opacity: 0.8 }]}>
              <Text style={[styles.linkButtonText, { color: colors.onAccent }]}>{linking ? t('linking') : t('linkButton')}</Text>
            </Pressable>
          )}
          {result && result !== 'linked' && result !== 'already_linked' && <Suggestions onLinked={onLinked} />}
        </View>
      )}
      {other && <Text style={styles.statSub}>{t('alsoIn', { rank: other.rank })}</Text>}
    </View>
  );
}

/** Noms du classement proposés quand le rattachement automatique n'a pas trouvé la fiche : le joueur choisit la sienne. */
function Suggestions({ onLinked }: { onLinked: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.ranking');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const suggestions = useData(`suggest-${query.trim()}`, () => suggestRankedPlayers(supabase, query));
  const pending = useData('pending-claim', () => getMyPendingClaim(supabase));

  async function choose(s: PlayerSuggestion) {
    setBusy(s.playerId);
    try {
      const outcome = await linkMyPlayerChoice(supabase, s.playerId);
      if (outcome === 'linked' || outcome === 'already_linked') onLinked();
      else {
        setMessage(t(`choice_${outcome}`));
        pending.reload();
      }
    } catch (e) {
      setMessage(getDataErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={styles.suggest}>
      <Text style={styles.cardTitle}>{t('suggestTitle')}</Text>
      <Text style={styles.muted}>{t('suggestText')}</Text>
      {pending.data && <Text style={[styles.muted, { color: colors.accent }]}>{t('pendingClaim', { name: pending.data.fullName })}</Text>}
      {message && <Text style={[styles.muted, { color: colors.accent }]}>{message}</Text>}
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t('suggestSearch')}
        placeholderTextColor={colors.placeholder}
        style={styles.search}
        autoCorrect={false}
        accessibilityLabel={t('suggestSearch')}
      />
      {suggestions.data?.length === 0 && <Text style={styles.muted}>{t('suggestEmpty')}</Text>}
      {(suggestions.data ?? []).map((s) => (
        <View key={s.playerId} style={styles.suggestRow}>
          <View style={styles.lineMain}>
            <Text style={styles.lineName} numberOfLines={1}>
              {s.fullName}
            </Text>
            <Text style={styles.lineSub}>
              {`${s.sex === 'M' ? t('men') : t('women')}${s.rank ? ` · #${s.rank} · ${t('points', { points: s.points ?? 0 })}` : ''}`}
            </Text>
          </View>
          {s.linked ? (
            <Text style={styles.lineSub}>{t('alreadyTaken')}</Text>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('choose')} : ${s.fullName}`}
              disabled={busy !== null}
              onPress={() => choose(s)}
              style={({ pressed }) => [styles.chooseButton, { borderColor: colors.accent }, pressed && { opacity: 0.8 }]}>
              <Text style={[styles.chooseText, { color: colors.accent }]}>{busy === s.playerId ? '…' : t('choose')}</Text>
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 32 },
  header: { gap: 14, paddingBottom: 8 },
  title: { fontFamily: fontFamily.display, fontSize: 30, lineHeight: 33, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  card: { backgroundColor: colors.card, borderRadius: 4, padding: 16, gap: 6, borderWidth: 1, borderColor: colors.borderSubtle },
  cardTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.text },
  muted: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  playerCard: { backgroundColor: colors.card, borderRadius: 4, padding: 18, gap: 16, borderLeftWidth: 4, borderLeftColor: colors.accent },
  playerTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photo: { width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderColor: colors.accent },
  photoEmpty: { backgroundColor: colors.backgroundDeep, alignItems: 'center', justifyContent: 'center' },
  photoInitial: { fontFamily: fontFamily.display, fontSize: 30, color: colors.accent },
  playerIdentity: { flex: 1, gap: 2 },
  playerLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: colors.accent },
  playerName: { fontFamily: fontFamily.display, fontSize: 22, lineHeight: 25, color: colors.text, textTransform: 'uppercase', fontStyle: 'italic' },
  playerStats: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  statLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: colors.textMuted },
  bigRank: { fontFamily: fontFamily.display, fontSize: 64, lineHeight: 66, color: colors.accent, fontStyle: 'italic' },
  statSub: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  statRight: { alignItems: 'flex-end', gap: 4 },
  bigPoints: { fontFamily: fontFamily.display, fontSize: 26, color: colors.text },
  linkBox: { gap: 8 },
  suggest: { gap: 8, marginTop: 8 },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.borderSubtle },
  chooseButton: { minHeight: 40, paddingHorizontal: 12, borderRadius: 4, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chooseText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14 },
  linkButton: { minHeight: 44, borderRadius: 4, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  linkButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15 },
  segment: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 4, padding: 4, gap: 4 },
  segmentItem: { flex: 1, minHeight: 40, borderRadius: 2, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15 },
  search: {
    minHeight: 44,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    paddingHorizontal: 14,
    fontFamily: fontFamily.body,
    fontSize: 16,
    color: colors.text,
  },
  edition: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  empty: { textAlign: 'center', paddingVertical: 24 },
  rules: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted, textAlign: 'center', paddingTop: 16 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  lineMine: { backgroundColor: colors.card, borderLeftWidth: 3, borderLeftColor: colors.accent },
  lineRank: { width: 40, fontFamily: fontFamily.display, fontSize: 20, color: colors.textMuted, textAlign: 'right', fontStyle: 'italic' },
  lineRankPodium: { color: colors.accent },
  lineMain: { flex: 1, gap: 2 },
  lineName: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: colors.text },
  lineSub: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  lineRight: { alignItems: 'flex-end', gap: 2 },
  linePoints: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: colors.text },
  evo: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
}));
