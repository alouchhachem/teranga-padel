import { getClubMembers, getDataErrorMessage, updateClub, type ClubInfo, type MyClub } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { ClubHeader } from '@/components/club';
import { TextField } from '@/components/form';
import { ChevronRightIcon, UserIcon } from '@/components/icons';
import { Chip, ErrorText, LoadState } from '@/components/tournament/ui';
import { useAuth } from '@/lib/auth';
import { useMyClubs, useSpacePreference } from '@/lib/club';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

const infoOf = (club: MyClub): ClubInfo => ({
  name: club.name,
  city: club.city ?? '',
  address: club.address ?? '',
  phone: club.phone ?? '',
  email: club.email ?? '',
  description: club.description ?? '',
});

/** Espace club, « Mon club » : informations du club (modifiables par les gérants), chiffres, membres, espace joueur. */
export default function MyClubScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('mobile.club');
  const common = useTranslations('common');
  const locale = useLocale();
  const paddingTop = useScreenTopPadding();
  const { signOut } = useAuth();
  const { choose } = useSpacePreference();
  const { clubs, club, loading, error, reload, selectClub } = useMyClubs();
  const members = useData(`club-membres:${club?.id ?? ''}`, () => (club ? getClubMembers(supabase, club.id) : Promise.resolve([])));
  const [editing, setEditing] = useState<ClubInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const manager = club?.role === 'manager';

  const save = async () => {
    if (!club || !editing) return;
    setSaving(true);
    setSaveError(null);
    try {
      await updateClub(supabase, club.id, editing);
      setEditing(null);
      await reload();
    } catch (e) {
      setSaveError(getDataErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const playerSpace = async () => {
    await choose('player');
    router.replace('/accueil');
  };

  const rows: { label: string; value: string | null; href?: string }[] = club
    ? [
        { label: t('address'), value: [club.address, club.city].filter(Boolean).join(', ') || null },
        { label: t('phone'), value: club.phone, href: club.phone ? `tel:${club.phone.replace(/\s+/g, '')}` : undefined },
        { label: t('email'), value: club.email, href: club.email ? `mailto:${club.email}` : undefined },
      ]
    : [];

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingTop }]} keyboardShouldPersistTaps="handled">
      <ClubHeader club={club} />

      {loading || error || !club ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : (
        <>
          {clubs.length > 1 && (
            <View style={styles.chips}>
              {clubs.map((c) => (
                <Chip key={c.id} label={c.name} selected={c.id === club.id} onPress={() => selectClub(c.id)} />
              ))}
            </View>
          )}

          <View style={styles.hero}>
            <Text style={styles.kicker}>{t(manager ? 'roleManager' : 'roleStaff').toLocaleUpperCase(locale)}</Text>
            <Text style={styles.title} accessibilityRole="header">
              {club.name}
            </Text>
            {!!club.city && <Text style={styles.city}>{club.city}</Text>}
            <View style={styles.stats}>
              <Stat value={club.tournamentCount} label={t('statTournaments', { count: club.tournamentCount })} />
              <Stat value={club.officialCount} label={t('statOfficial', { count: club.officialCount })} />
              <Stat value={club.memberCount} label={t('statMembers', { count: club.memberCount })} />
            </View>
          </View>

          {editing ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('editTitle')}</Text>
              <TextField label={t('name')} value={editing.name} onChangeText={(name) => setEditing({ ...editing, name })} />
              <TextField label={t('city')} value={editing.city} onChangeText={(city) => setEditing({ ...editing, city })} />
              <TextField label={t('address')} value={editing.address} onChangeText={(address) => setEditing({ ...editing, address })} />
              <TextField
                label={t('phone')}
                value={editing.phone}
                keyboardType="phone-pad"
                onChangeText={(phone) => setEditing({ ...editing, phone })}
              />
              <TextField
                label={t('email')}
                value={editing.email}
                keyboardType="email-address"
                autoCapitalize="none"
                onChangeText={(email) => setEditing({ ...editing, email })}
              />
              <TextField
                label={t('description')}
                value={editing.description}
                multiline
                onChangeText={(description) => setEditing({ ...editing, description })}
              />
              <ErrorText message={saveError} />
              <View style={styles.actions}>
                <View style={styles.flex}>
                  <Button label={common('cancel')} variant="outline" onPress={() => setEditing(null)} />
                </View>
                <View style={styles.flex}>
                  <Button label={common('save')} onPress={save} loading={saving} />
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.cardTitle}>{t('infoTitle')}</Text>
                {manager && (
                  <Text accessibilityRole="button" onPress={() => setEditing(infoOf(club))} style={styles.link}>
                    {common('edit')}
                  </Text>
                )}
              </View>
              {club.description ? <Text style={styles.description}>{club.description}</Text> : null}
              {rows.map((r) => (
                <View key={r.label} style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{r.label}</Text>
                  {r.value ? (
                    <Text
                      style={[styles.infoValue, r.href && { color: colors.accent }]}
                      onPress={r.href ? () => Linking.openURL(r.href!) : undefined}>
                      {r.value}
                    </Text>
                  ) : (
                    <Text style={styles.infoEmpty}>{t('notSet')}</Text>
                  )}
                </View>
              ))}
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('membersTitle')}</Text>
            {members.loading || members.error ? (
              <LoadState loading={members.loading} error={members.error} onRetry={members.reload} />
            ) : (
              (members.data ?? []).map((m) => (
                <View key={m.userId} style={styles.member}>
                  <View style={styles.memberAvatar}>
                    <Text style={styles.memberInitial}>{m.displayName.charAt(0).toLocaleUpperCase(locale)}</Text>
                  </View>
                  <Text style={styles.memberName} numberOfLines={1}>
                    {m.displayName}
                    {m.isMe ? <Text style={styles.infoEmpty}> · {t('you')}</Text> : null}
                  </Text>
                  <Text style={styles.memberRole}>{t(m.role === 'manager' ? 'roleManager' : 'roleStaff')}</Text>
                </View>
              ))
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={playerSpace}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <UserIcon color={colors.accent} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{t('playerSpace')}</Text>
              <Text style={styles.rowSubtitle}>{t('playerSpaceHint')}</Text>
            </View>
            <ChevronRightIcon color={colors.textMuted} />
          </Pressable>

          <Button
            label={common('signOut')}
            variant="outline"
            loading={signingOut}
            onPress={async () => {
              setSigningOut(true);
              await signOut();
            }}
          />
        </>
      )}
    </ScrollView>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 40, gap: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hero: {
    gap: 4,
    padding: 18,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderLeftWidth: 4,
    borderLeftColor: colors.accent,
  },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1.2, color: colors.accent },
  title: { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 32, color: colors.text, fontStyle: 'italic', textTransform: 'uppercase' },
  city: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.textMuted },
  stats: { flexDirection: 'row', gap: 8, marginTop: 12 },
  stat: { flex: 1, gap: 2, padding: 10, borderRadius: 14, backgroundColor: colors.background },
  statValue: { fontFamily: fontFamily.display, fontSize: 24, color: colors.text },
  statLabel: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  card: { gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.card },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, letterSpacing: 1, textTransform: 'uppercase', color: colors.textMuted },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.accent },
  description: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: colors.text },
  infoRow: { gap: 2 },
  infoLabel: { fontFamily: fontFamily.body, fontSize: 12, color: colors.textMuted },
  infoValue: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: colors.text },
  infoEmpty: { fontFamily: fontFamily.body, fontSize: 14, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  memberAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberInitial: { fontFamily: fontFamily.display, fontSize: 14, color: colors.accent },
  memberName: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: colors.text },
  memberRole: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 64,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.card,
  },
  rowTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.text },
  rowSubtitle: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  pressed: { opacity: 0.8 },
}));
