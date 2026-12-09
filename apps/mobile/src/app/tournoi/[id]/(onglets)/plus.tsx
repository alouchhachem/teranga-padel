import { memberRoleLabel, roleAccess } from '@tournois/core';
import { useRouter, type Href } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { ChevronRightIcon } from '@/components/icons';
import { Card, H2, LoadState, Muted, Screen, ScreenHeader } from '@/components/tournament/ui';
import { useAuth } from '@/lib/auth';
import { useCoreI18n } from '@/lib/i18n';
import { canEditTournament, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** Onglet « Plus » : paramètres, affichage écran, page publique, équipe d'organisation, retour à mes tournois. */
export default function MoreScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const tr = useTranslations('tournament.more');
  const organizers = useTranslations('tournament.organizers');
  const nav = useTranslations('tournament.nav');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const { data: t, loading, error, reload } = useTournament(id);
  const { anonymous } = useAuth();
  const links: { label: string; hint: string; href: Href; show: boolean }[] = [
    { label: tr('payments.label'), hint: tr('payments.hint'), href: { pathname: '/tournoi/[id]/paiements', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('settings.label'), hint: tr('settings.hint'), href: { pathname: '/tournoi/[id]/parametres', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('display.label'), hint: tr('display.hint'), href: { pathname: '/tournoi/[id]/ecran', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('calls.label'), hint: tr('calls.hint'), href: { pathname: '/tournoi/[id]/appels', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('publicPage.label'), hint: tr('publicPage.hint'), href: { pathname: '/tournoi/[id]/page-publique', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('sponsors.label'), hint: tr('sponsors.hint'), href: { pathname: '/tournoi/[id]/sponsors', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('predictions.label'), hint: tr('predictions.hint'), href: { pathname: '/tournoi/[id]/pronostics', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('gallery.label'), hint: tr('gallery.hint'), href: { pathname: '/tournoi/[id]/galerie', params: { id } }, show: canEditTournament(t?.myRole) },
    { label: tr('organizers.label'), hint: tr('organizers.hint'), href: { pathname: '/tournoi/[id]/equipe', params: { id } }, show: roleAccess(t?.myRole).team },
    { label: tr('tournaments.label'), hint: tr('tournaments.hintApp'), href: '/accueil', show: !anonymous },
    { label: tr('appearance.label'), hint: tr('appearance.hint'), href: '/apparence', show: true },
  ];
  return (
    <Screen>
      <ScreenHeader onBack={() => router.navigate({ pathname: '/tournoi/[id]', params: { id } })} kicker={t?.name} title={tr('title')} />
      <Card>
        {links
          .filter((l) => l.show)
          .map((l, i, all) => (
            <Pressable
              key={l.label}
              accessibilityRole="link"
              onPress={() => router.push(l.href)}
              style={({ pressed }) => [styles.row, i < all.length - 1 && styles.divider, pressed && styles.pressed]}>
              <View style={styles.flex}>
                <Text style={styles.title}>{l.label}</Text>
                <Text style={styles.hint}>{l.hint}</Text>
              </View>
              <ChevronRightIcon color={colors.textMuted} />
            </Pressable>
          ))}
      </Card>
      <H2>{organizers('title')}</H2>
      {t ? (
        <Card>
          {t.members.map((m) => (
            <View key={m.userId} style={[styles.row, styles.divider]}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{m.displayName.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.title}>{m.displayName}</Text>
                <Text style={styles.hint}>{memberRoleLabel(i18n, m.role)}</Text>
              </View>
            </View>
          ))}
        </Card>
      ) : (
        <LoadState loading={loading} error={error} onRetry={reload} />
      )}
      <Muted small>{organizers('hint')}</Muted>
      {!anonymous && <Text
        accessibilityRole="link"
        onPress={() => router.push({ pathname: '/retours', params: { depuis: `/tournoi/${id}/plus`, tournoi: id } })}
        style={styles.feedback}>
        {nav('feedback')}
      </Text>}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  feedback: { alignSelf: 'center', paddingVertical: 8, fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted, textDecorationLine: 'underline' },
  pressed: { opacity: 0.75 },
  title: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  hint: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fontFamily.display, fontSize: 15, color: c.onAccent },
}));
