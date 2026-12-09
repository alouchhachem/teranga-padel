import { formatDateShort, formatScore, knockoutMatchLabel, localFromIso, poolLabel } from '@tournois/core';
import { getMyMatchHistory, getMyRankedPlayer, type MatchHistoryItem } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useAuth, useDisplayName } from '@/lib/auth';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

const AQUA = '#3DD9C6';
const CORAL = '#FF7A66';

/**
 * Carte joueur en tête du Profil : photo, nom officiel (fiche ASPS), classement officiel, tournois joués
 * et places gagnées ou perdues depuis le classement précédent (publié après le dernier tournoi validé) ;
 * en bas, l'historique de ses derniers matchs.
 * Sans fiche reliée : invitation à relier son compte depuis l'onglet Classement.
 */
export function ProfilePlayerCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.profile.player');
  const tr = useTranslations('mobile.ranking');
  const locale = useLocale();
  const router = useRouter();
  const { session, profile } = useAuth();
  const displayName = useDisplayName();
  const userId = session?.user.id ?? null;
  const me = useData(`profile-player-${userId ?? 'none'}`, () => (userId ? getMyRankedPlayer(supabase, userId) : Promise.resolve(null)));

  const metaAvatar = session?.user.user_metadata?.avatar_url;
  const avatarUrl = profile?.avatar_url ?? (typeof metaAvatar === 'string' ? metaAvatar : null);
  const player = me.data;
  const name = player?.fullName ?? displayName;
  const initial = name.trim().charAt(0).toLocaleUpperCase(locale) || '?';
  const main = player?.rankings[0];
  const other = player?.rankings[1];

  const evolution = !main
    ? null
    : main.isNew
      ? { text: t('newEntry'), color: colors.accent }
      : !main.rankDelta
        ? { text: t('same'), color: colors.textMuted }
        : main.rankDelta > 0
          ? { text: t('up', { count: main.rankDelta }), color: AQUA }
          : { text: t('down', { count: -main.rankDelta }), color: CORAL };

  return (
    <View style={[styles.card, { borderLeftColor: colors.accent }]}>
      <View style={styles.top}>
        {avatarUrl ? (
          <Image source={{ uri: avatarUrl }} style={styles.photo} accessibilityIgnoresInvertColors />
        ) : (
          <View style={[styles.photo, styles.photoEmpty, { borderColor: colors.accent }]} aria-hidden>
            <Text style={[styles.initial, { color: colors.accent }]}>{initial}</Text>
          </View>
        )}
        <View style={styles.identity}>
          <Text style={[styles.kicker, { color: colors.accent }]}>
            {main ? `${t('official')} · ${main.gender === 'F' ? tr('women') : tr('men')}` : t('notLinkedTitle')}
          </Text>
          <Text style={styles.name} numberOfLines={2} accessibilityRole="header">
            {name}
          </Text>
          {!!session?.user.email && (
            <Text style={styles.email} numberOfLines={1}>
              {session.user.email}
            </Text>
          )}
        </View>
      </View>

      {main && evolution ? (
        <>
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={styles.statLabel}>{t('rank')}</Text>
              <Text style={[styles.bigValue, { color: colors.accent }]}>{main.rank}</Text>
              <Text style={styles.statSub}>{t('of', { total: main.total })}</Text>
            </View>
            <View style={[styles.stat, styles.statBorder]}>
              <Text style={styles.statLabel}>{t('played')}</Text>
              <Text style={styles.bigValue}>{main.tournamentsPlayed}</Text>
              <Text style={styles.statSub}>{tr('points', { points: main.points })}</Text>
            </View>
            <View style={[styles.stat, styles.statBorder]}>
              <Text style={styles.statLabel}>{t('evolution')}</Text>
              <Text style={[styles.evolution, { color: evolution.color }]} numberOfLines={1} adjustsFontSizeToFit>
                {evolution.text}
              </Text>
              <Text style={styles.statSub}>{t('sinceLast')}</Text>
            </View>
          </View>
          {other && <Text style={styles.statSub}>{tr('alsoIn', { rank: other.rank })}</Text>}
          <MatchHistory userId={userId} />
        </>
      ) : me.loading ? null : (
        <View style={styles.linkBox}>
          <Text style={styles.muted}>{t('notLinkedText')}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/classement')}
            style={({ pressed }) => [styles.linkButton, { backgroundColor: colors.accent }, pressed && { opacity: 0.8 }]}>
            <Text style={[styles.linkButtonText, { color: colors.onAccent }]}>{tr('linkButton')}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const HISTORY_PREVIEW = 5;

/** Derniers matchs terminés du joueur : victoire / défaite, partenaire, adversaires, score, tournoi et date. */
function MatchHistory({ userId }: { userId: string | null }) {
  const styles = useStyles();
  const t = useTranslations('mobile.profile.player');
  const i18n = useCoreI18n();
  const router = useRouter();
  const [all, setAll] = useState(false);
  const history = useData(`match-history-${userId ?? 'none'}`, () => (userId ? getMyMatchHistory(supabase) : Promise.resolve([])));
  const items = history.data ?? [];
  const shown = all ? items : items.slice(0, HISTORY_PREVIEW);

  const round = (m: MatchHistoryItem) =>
    m.phase === 'poules' && m.poolPosition ? poolLabel(i18n, m.poolPosition) : knockoutMatchLabel(i18n, m.phase, m.slot, m.bracket);

  return (
    <View style={styles.history}>
      <Text style={styles.historyTitle} accessibilityRole="header">
        {t('historyTitle')}
      </Text>
      {history.loading && !history.data ? null : items.length === 0 ? (
        <Text style={styles.muted}>{t('historyEmpty')}</Text>
      ) : (
        <>
          {shown.map((m) => {
            const day = m.playedOn ? localFromIso(m.playedOn).day : null;
            const result = m.finish === 'walkover' ? t('walkover') : formatScore(i18n, m.score, m.sport, m.mySide === 'b');
            return (
              <Pressable
                key={m.matchId}
                accessibilityRole={m.publicSlug ? 'link' : undefined}
                disabled={!m.publicSlug}
                onPress={() => m.publicSlug && router.push({ pathname: '/t/[slug]', params: { slug: m.publicSlug } })}
                style={({ pressed }) => [styles.match, pressed && { opacity: 0.8 }]}>
                <View style={[styles.result, { backgroundColor: m.won ? AQUA : CORAL }]}>
                  <Text style={styles.resultText}>{m.won ? t('win') : t('loss')}</Text>
                </View>
                <View style={styles.matchBody}>
                  <Text style={styles.opponents} numberOfLines={1}>
                    {t('against', { names: m.opponents })}
                  </Text>
                  {!!m.partner && (
                    <Text style={styles.matchSub} numberOfLines={1}>
                      {t('with', { name: m.partner })}
                    </Text>
                  )}
                  <Text style={styles.matchSub} numberOfLines={1}>
                    {[m.tournamentName, m.drawName, round(m), day ? formatDateShort(i18n.locale, day, false) : null].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Text style={styles.matchScore}>{result}</Text>
              </Pressable>
            );
          })}
          {items.length > HISTORY_PREVIEW && (
            <Pressable accessibilityRole="button" onPress={() => setAll((v) => !v)} hitSlop={6}>
              <Text style={styles.more}>{all ? t('historyLess') : t('historyAll', { count: items.length })}</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  card: { gap: 16, padding: 18, borderRadius: 24, borderLeftWidth: 4, backgroundColor: colors.card },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photo: { width: 72, height: 72, borderRadius: 36 },
  photoEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, backgroundColor: colors.background },
  initial: { fontFamily: fontFamily.display, fontSize: 30 },
  identity: { flex: 1, gap: 2 },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' },
  name: { fontFamily: fontFamily.display, fontSize: 24, lineHeight: 27, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  email: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, gap: 2, alignItems: 'center' },
  statBorder: { borderLeftWidth: 1, borderLeftColor: colors.borderSubtle },
  statLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.6 },
  bigValue: { fontFamily: fontFamily.display, fontSize: 34, lineHeight: 38, color: colors.text, fontStyle: 'italic' },
  evolution: { fontFamily: fontFamily.display, fontSize: 22, lineHeight: 38, fontStyle: 'italic' },
  statSub: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted, textAlign: 'center' },
  history: { gap: 4, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.borderSubtle },
  historyTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 4 },
  match: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  result: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  resultText: { fontFamily: fontFamily.display, fontSize: 13, color: '#0B0C0A' },
  matchBody: { flex: 1, gap: 1 },
  opponents: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.text },
  matchSub: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  matchScore: { fontFamily: fontFamily.display, fontSize: 15, color: colors.text },
  more: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.accent, paddingTop: 6 },
  linkBox: { gap: 10 },
  muted: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  linkButton: { alignSelf: 'flex-start', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999 },
  linkButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14 },
}));
