import { LEGAL_DOCS, LEGAL_PATHS, memberRoleLabel } from '@tournois/core';
import { listMyLinkAccess, type LinkAccess } from '@tournois/supabase';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { BrandTitle } from '@/components/brand-title';
import { Button } from '@/components/button';
import { GlowBackground } from '@/components/glow-background';
import { TrophyIcon } from '@/components/trophy-icon';
import { takeAccountDeletedNotice } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

/** Écran d'accueil (non connecté). Entré par un lien d'équipe sans compte : ses tournois en tête. */
export default function WelcomeScreen() {
  const styles = useStyles();
  const t = useTranslations('mobile.welcome');
  const ta = useTranslations('staff.access');
  const i18n = useCoreI18n();
  const tr = useTranslations('mobile.ranking');
  const router = useRouter();
  const { anonymous } = useAuth();
  const [access, setAccess] = useState<LinkAccess[]>([]);
  // Compte supprimé juste avant (Profil → Supprimer mon compte) : message affiché une fois.
  const [deleted, setDeleted] = useState(takeAccountDeletedNotice);
  const ac = useTranslations('account.deleted');
  const common = useTranslations('common');
  const legal = useTranslations('legal.links');
  useEffect(() => {
    if (!anonymous) return;
    let cancelled = false;
    listMyLinkAccess(supabase)
      .then((rows) => {
        if (!cancelled) setAccess(rows.filter((r) => r.open));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [anonymous]);
  return (
    <View style={styles.root}>
      <GlowBackground />
      <SafeAreaView style={styles.safeArea}>
        {deleted && (
          <View role="status" style={styles.notice}>
            <Text style={styles.noticeIcon} aria-hidden>
              ✅
            </Text>
            <View style={styles.noticeText}>
              <Text style={styles.noticeTitle}>{ac('title')}</Text>
              <Text style={styles.noticeBody}>{ac('text')}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={common('close')} onPress={() => setDeleted(false)} hitSlop={8}>
              <Text style={styles.noticeClose}>✕</Text>
            </Pressable>
          </View>
        )}
        <View style={styles.hero}>
          <TrophyIcon size={184} />
          <BrandTitle />
          <Text style={styles.tagline}>{t('tagline')}</Text>
          {anonymous && access.length > 0 && (
            <View style={styles.access}>
              <Text style={styles.accessTitle}>{ta('title')}</Text>
              {access.map((a) => (
                <Pressable
                  key={a.tournamentId}
                  accessibilityRole="link"
                  onPress={() =>
                    router.push(
                      a.role === 'referee'
                        ? { pathname: '/tournoi/[id]/matchs', params: { id: a.tournamentId } }
                        : { pathname: '/tournoi/[id]', params: { id: a.tournamentId } },
                    )
                  }
                  style={({ pressed }) => [styles.accessRow, pressed && styles.pressed]}>
                  <Text style={styles.accessName}>{a.tournamentName}</Text>
                  <Text style={styles.accessRole}>
                    {memberRoleLabel(i18n, a.role)} · {ta('open')} ›
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
        <View style={styles.actions}>
          <Button label={t('signIn')} href="/connexion" />
          <Button label={t('visit')} href="/visite/tournois" variant="outline" />
          <Button label={tr('seeRanking')} href="/visite/classement" variant="outline" />
          <View style={styles.legal}>
            {LEGAL_DOCS.map((doc) => (
              <Pressable key={doc} accessibilityRole="link" hitSlop={6} onPress={() => router.push(LEGAL_PATHS[doc] as Href)}>
                <Text style={styles.legalLink}>{legal(doc)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  safeArea: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 24 },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  tagline: { fontFamily: fontFamily.body, fontSize: 16, color: colors.textMuted, textAlign: 'center' },
  actions: { gap: 12, paddingBottom: 24 },
  legal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 16, rowGap: 6, marginTop: 4 },
  legalLink: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted, textDecorationLine: 'underline' },
  access: { alignSelf: 'stretch', gap: 8, padding: 14, borderRadius: 18, backgroundColor: colors.card },
  accessTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: colors.textMuted },
  accessRow: { gap: 2, paddingVertical: 6 },
  accessName: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.text },
  accessRole: { fontFamily: fontFamily.body, fontSize: 13, color: colors.accent },
  pressed: { opacity: 0.75 },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: colors.card,
  },
  noticeIcon: { fontSize: 20 },
  noticeText: { flex: 1, gap: 2 },
  noticeTitle: { fontFamily: fontFamily.display, fontSize: 18, lineHeight: 23, color: colors.text },
  noticeBody: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  noticeClose: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.textMuted, padding: 4 },
}));
