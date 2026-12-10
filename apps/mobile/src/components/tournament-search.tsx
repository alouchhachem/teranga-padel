import { SPORT_IDS, formatDateArrow, sportLabel, type SportId } from '@tournois/core';
import { followTournament } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { webNoOutline } from '@/components/form';
import { SearchIcon } from '@/components/icons';
import { StatusPill } from '@/components/tournament-status';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { usePublicTournamentSearch, type PublicTournament } from '@/lib/tournaments';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Recherche de tournois publics (maquette Dash-CD-Recherche) : champ actif, filtres par sport, résultats
 * (en cours et à venir d'abord) avec « Suivre » ; toucher un tournoi ouvre sa page publique.
 * « Près de chez vous » attend la position de l'appareil et des tournois géolocalisés : liste par date à la place.
 */
export function TournamentSearch({
  onCancel,
  autoFocus,
  canFollow = true,
  header,
}: {
  onCancel?: () => void;
  autoFocus?: boolean;
  canFollow?: boolean;
  /** Bloc affiché au-dessus de la recherche (carrousel « À l'affiche » de l'espace visiteur) */
  header?: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.search');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const paddingTop = useScreenTopPadding();
  const [query, setQuery] = useState('');
  const [sport, setSport] = useState<SportId | null>(null);
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const { results, loading } = usePublicTournamentSearch(query, sport, version);
  const listTitle = !!results.length && !query.trim() && !sport;
  const toggleFollow = async (tournament: PublicTournament) => {
    setBusy(tournament.id);
    try {
      await followTournament(supabase, tournament.publicSlug, !tournament.following);
      setVersion((v) => v + 1);
    } catch {
      // Échec réseau : l'état affiché reste le dernier connu.
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView
      style={styles.root}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.content, { paddingTop }]}>
      {header}
      <View style={styles.searchRow}>
        <View style={styles.inputWrap}>
          <View style={styles.inputIcon} pointerEvents="none">
            <SearchIcon size={20} color={colors.textMuted} />
          </View>
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus={autoFocus}
            accessibilityLabel={t('label')}
            placeholder={t('placeholder')}
            placeholderTextColor={colors.placeholder}
            returnKeyType="search"
            autoCorrect={false}
            enterKeyHint="search"
            style={[styles.input, webNoOutline]}
          />
        </View>
        {onCancel && (
          <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={6} style={styles.cancel}>
            <Text style={styles.cancelText}>{common('cancel')}</Text>
          </Pressable>
        )}
      </View>

      {/* Tous les sports sur une ligne qui défile (la maquette les replie derrière « + 4 »). */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroller}
        contentContainerStyle={styles.chips}
        role="radiogroup"
        aria-label={t('filter')}>
        <Chip label={t('allSports')} selected={sport === null} onPress={() => setSport(null)} />
        {SPORT_IDS.map((id) => (
          <Chip key={id} label={sportLabel(i18n, id)} selected={sport === id} onPress={() => setSport(id)} />
        ))}
      </ScrollView>

      {listTitle && (
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {t('upcoming')}
        </Text>
      )}
      {results.length > 0 ? (
        <View style={styles.results}>
          {results.map((tournament) => (
            <View key={tournament.id} style={styles.result}>
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push({ pathname: '/t/[slug]', params: { slug: tournament.publicSlug } })}
                style={({ pressed }) => [styles.resultText, pressed && styles.pressed]}>
                <Text style={styles.resultName}>{tournament.name}</Text>
                <Text style={styles.resultDetails}>
                  {sportLabel(i18n, tournament.sport)} · {tournament.city} · {formatDateArrow(i18n.locale, tournament.startsOn, tournament.endsOn)}
                </Text>
                <View style={styles.resultStatus}>
                  <StatusPill status={tournament.registrationStatus} small />
                  {tournament.liveCount > 0 && <Text style={styles.live}>● {i18n.t('discover.live', { count: tournament.liveCount })}</Text>}
                </View>
              </Pressable>
              {canFollow && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: tournament.following, busy: busy === tournament.id }}
                accessibilityLabel={`${tournament.following ? t('followed') : t('follow')} · ${tournament.name}`}
                disabled={busy === tournament.id}
                onPress={() => toggleFollow(tournament)}
                style={({ pressed }) => [styles.follow, tournament.following && styles.followOn, pressed && styles.pressed]}>
                <Text style={[styles.followText, tournament.following && styles.followTextOn]}>
                  {tournament.following ? t('followed') : t('follow')}
                </Text>
              </Pressable>
              )}
            </View>
          ))}
        </View>
      ) : loading ? (
        <ActivityIndicator color={colors.accent} />
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{t('emptyTitle')}</Text>
          <Text style={styles.emptyText}>{query.trim() || sport ? t('noResults') : t('emptyText')}</Text>
        </View>
      )}

      <Text style={styles.note}>{t('note')}</Text>
    </ScrollView>
  );
}

function Chip({
  label,
  selected,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      role="radio"
      aria-checked={selected}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}>
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  resultStatus: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 18,
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputWrap: { flex: 1, justifyContent: 'center' },
  inputIcon: { position: 'absolute', left: 16, zIndex: 1 },
  input: {
    height: 50,
    paddingLeft: 46,
    paddingRight: 16,
    borderWidth: 2,
    borderColor: colors.accent,
    borderRadius: 25,
    backgroundColor: colors.card,
    fontFamily: fontFamily.body,
    fontSize: 15,
    color: colors.text,
  },
  cancel: { minHeight: 44, justifyContent: 'center' },
  cancelText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: colors.accent },
  chipsScroller: { marginHorizontal: -20, flexGrow: 0 },
  chips: { flexDirection: 'row', gap: 8, paddingHorizontal: 20 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.card,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: colors.text },
  chipTextSelected: { color: colors.onAccent },
  pressed: { opacity: 0.8 },
  results: { gap: 10 },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.card,
  },
  resultText: { flex: 1, gap: 2 },
  sectionTitle: { fontFamily: fontFamily.display, fontSize: 20, lineHeight: 26, color: colors.text },
  live: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: colors.live },
  follow: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: colors.accent,
    justifyContent: 'center',
  },
  followOn: { backgroundColor: colors.card, borderWidth: 2, borderColor: colors.accent },
  followText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: colors.onAccent },
  followTextOn: { color: colors.accent },
  resultName: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.text },
  resultDetails: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  empty: { padding: 18, borderRadius: 18, backgroundColor: colors.card, gap: 6 },
  emptyTitle: { fontFamily: fontFamily.display, fontSize: 20, lineHeight: 26, color: colors.text },
  emptyText: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: colors.textMuted },
  note: {
    marginTop: 'auto',
    fontFamily: fontFamily.body,
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
  },
}));
