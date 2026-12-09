import { getMyRankedPlayer } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { useAuth, useDisplayName } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

const AQUA = '#3DD9C6';
const CORAL = '#FF7A66';

/**
 * Carte joueur en tête du Profil : photo, nom officiel (fiche ASPS), classement officiel, tournois joués
 * et places gagnées ou perdues depuis le classement précédent (publié après le dernier tournoi validé).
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
  linkBox: { gap: 10 },
  muted: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  linkButton: { alignSelf: 'flex-start', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999 },
  linkButtonText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14 },
}));
