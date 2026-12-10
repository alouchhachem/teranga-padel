import { LEGAL_DOCS, LEGAL_PATHS } from '@tournois/core';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { ProfilePlayerCard } from '@/components/profile-player-card';
import { ChevronRightIcon, CupIcon, PaletteIcon, PenIcon, TeamIcon } from '@/components/icons';
import { useAuth } from '@/lib/auth';
import { useMyClubs, useSpacePreference } from '@/lib/club';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/** Profil : carte joueur (nom officiel, photo, classement ASPS), e-mail, liens (Apparence, Notifications…), suppression du compte et déconnexion. */
export default function ProfileScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.profile');
  const common = useTranslations('common');
  const pm = useTranslations('playerMatches');
  const fb = useTranslations('feedback');
  const wl = useTranslations('waitlist.mine');
  const ac = useTranslations('account');
  const legal = useTranslations('legal');
  const locale = useLocale();
  const paddingTop = useScreenTopPadding();
  const { signOut, demo } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const { club } = useMyClubs();
  const { choose } = useSpacePreference();
  const clubT = useTranslations('mobile.club');
  const openClubSpace = async () => {
    await choose('club');
    router.replace('/club/tournois');
  };

  async function handleSignOut() {
    setSigningOut(true);
    await signOut();
    // Les routes protégées ramènent alors à l'accueil.
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop }]}>
      <Text style={styles.title} accessibilityRole="header">
        {t('title')}
      </Text>

      <ProfilePlayerCard />

      {club && (
        <Pressable
          accessibilityRole="link"
          onPress={openClubSpace}
          style={({ pressed }) => [styles.row, styles.clubRow, { borderColor: colors.accent }, pressed && styles.pressed]}>
          <CupIcon color={colors.accent} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{clubT('openSpace')}</Text>
            <Text style={styles.rowSubtitle}>{club.name}</Text>
          </View>
          <ChevronRightIcon color={colors.textMuted} />
        </Pressable>
      )}

      <Pressable
        accessibilityRole="link"
        onPress={() => router.push('/mes-matchs')}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <PenIcon color={colors.accent} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{pm('title')}</Text>
          <Text style={styles.rowSubtitle}>{pm('profileHint')}</Text>
        </View>
        <ChevronRightIcon color={colors.textMuted} />
      </Pressable>

      <Pressable
        accessibilityRole="link"
        onPress={() => router.push('/mes-inscriptions')}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <TeamIcon color={colors.accent} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{wl('title')}</Text>
          <Text style={styles.rowSubtitle}>{wl('hint')}</Text>
        </View>
        <ChevronRightIcon color={colors.textMuted} />
      </Pressable>

      <Pressable
        accessibilityRole="link"
        onPress={() => router.push('/retours')}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <Text style={styles.emoji}>💬</Text>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{fb('entry')}</Text>
          <Text style={styles.rowSubtitle}>{fb('entryHint')}</Text>
        </View>
        <ChevronRightIcon color={colors.textMuted} />
      </Pressable>

      <Text style={styles.sectionLabel}>{t('settings').toLocaleUpperCase(locale)}</Text>
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push('/notifications')}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <Text style={styles.emoji}>🔔</Text>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{t('notifications')}</Text>
          <Text style={styles.rowSubtitle}>{t('notificationsHint')}</Text>
        </View>
        <ChevronRightIcon color={colors.textMuted} />
      </Pressable>
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push('/apparence')}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <PaletteIcon color={colors.accent} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{common('appearance')}</Text>
          <Text style={styles.rowSubtitle}>{t('appearanceHint')}</Text>
        </View>
        <ChevronRightIcon color={colors.textMuted} />
      </Pressable>

      <Pressable
        accessibilityRole="link"
        onPress={() => router.push('/supprimer-compte')}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <Text style={styles.emoji}>🗑️</Text>
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, styles.danger]}>{ac('dangerTitle')}</Text>
          <Text style={styles.rowSubtitle}>{ac('profileHint')}</Text>
        </View>
        <ChevronRightIcon color={colors.textMuted} />
      </Pressable>

      <Text style={styles.sectionLabel}>{legal('ui.about').toLocaleUpperCase(locale)}</Text>
      <View style={styles.aboutCard}>
        {LEGAL_DOCS.map((doc, index) => (
          <Pressable
            key={doc}
            accessibilityRole="link"
            onPress={() => router.push(LEGAL_PATHS[doc] as Href)}
            style={({ pressed }) => [styles.aboutRow, index > 0 && styles.aboutDivider, pressed && styles.pressed]}>
            <Text style={styles.aboutText}>{legal(`links.${doc}`)}</Text>
            <ChevronRightIcon color={colors.textMuted} />
          </Pressable>
        ))}
      </View>

      <View style={styles.signOut}>
        <Button label={common('signOut')} variant="outline" onPress={handleSignOut} loading={signingOut} />
        {demo && <Text style={styles.demo}>{t('demo')}</Text>}
      </View>
    </ScrollView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 16,
  },
  title: { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 34, color: colors.text },
  sectionLabel: {
    marginTop: 8,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 13,
    letterSpacing: 1,
    color: colors.textMuted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 64,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.card,
  },
  pressed: { opacity: 0.8 },
  clubRow: { borderWidth: 1 },
  rowText: { flex: 1, gap: 2 },
  emoji: { width: 22, fontSize: 18, textAlign: 'center' },
  rowTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.text },
  rowSubtitle: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  danger: { color: colors.danger },
  aboutCard: { borderRadius: 18, backgroundColor: colors.card },
  aboutRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingHorizontal: 16 },
  aboutDivider: { borderTopWidth: 1, borderTopColor: colors.borderSubtle },
  aboutText: { flex: 1, fontFamily: fontFamily.body, fontSize: 15, color: colors.text },
  signOut: { marginTop: 'auto', paddingTop: 16, gap: 10 },
  demo: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted, textAlign: 'center' },
}));
