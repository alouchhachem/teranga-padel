import {
  cleanPin,
  firstNameSchema,
  memberRoleLabel,
  minutesUntil,
  normalizeLinkCode,
} from '@tournois/core';
import { getDataErrorMessage, getTeamLinkInfo, joinTeamByLink, type TeamLinkInfo } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { TextField } from '@/components/form';
import { GlowBackground } from '@/components/glow-background';
import { LoadState } from '@/components/tournament/ui';
import { TournamentLogo } from '@/components/tournament-logo';
import { useAuth, useDisplayName } from '@/lib/auth';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { setPendingPath } from '@/lib/public';
import { supabase } from '@/lib/supabase';
import { useRouteParam } from '@/lib/tournament-data';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily } from '@/theme';

/**
 * Arrivée par un lien d'équipe (maquette Equipe-Arrivee), ouverte par `tournois://rejoindre/<code>` :
 * « Vous êtes invité comme arbitre », prénom, code à 4 chiffres (co-organisateur), « Commencer ». Sans compte,
 * l'appareil ouvre une session anonyme ; avec un compte connecté, le rôle est rattaché au compte.
 */
export default function JoinScreen() {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations('staff.join');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const paddingTop = useScreenTopPadding();
  const { session, anonymous } = useAuth();
  const accountName = useDisplayName();
  const account = !!session && !anonymous;
  const code = normalizeLinkCode(useRouteParam('code'));
  const { data: info, error: loadError, reload: load } = useData(`lien:${code}`, () =>
    code ? getTeamLinkInfo(supabase, code) : Promise.resolve<TeamLinkInfo>({ status: 'unknown' }),
  );
  // Prénom proposé : celui du compte connecté, tant que rien n'est saisi.
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? (account ? (accountName.split(/\s+/)[0] ?? '') : '');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);


  const open = (tournamentId: string, role: string) =>
    router.replace(role === 'referee' ? { pathname: '/tournoi/[id]/matchs', params: { id: tournamentId } } : { pathname: '/tournoi/[id]', params: { id: tournamentId } });

  const submit = async () => {
    if (!code || !info || info.status !== 'ok') return;
    const parsed = firstNameSchema.safeParse(name);
    if (!parsed.success) return setError(t('errors.name'));
    if (info.pinRequired && pin.length !== 4) return setError(t('errors.pinRequired'));
    setBusy(true);
    setError(null);
    try {
      const result = await joinTeamByLink(supabase, { code, firstName: parsed.data, pin: info.pinRequired ? pin : null, device: 'phone' });
      if (result.status === 'ok') return open(result.tournamentId, result.role);
      if (result.status === 'pin') setPin('');
      setError(
        result.status === 'locked'
          ? t('errors.locked', { minutes: minutesUntil(result.retryAt) })
          : result.status === 'pin'
            ? t(result.remaining > 0 ? 'errors.pin' : 'errors.pinLast', { count: result.remaining })
            : t(`errors.${result.status}`),
      );
    } catch (e) {
      setError(errorText(getDataErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (!code) body = <Text style={styles.text}>{t('invalid')}</Text>;
  else if (!info) body = <LoadState loading={!loadError} error={loadError} onRetry={load} />;
  else if (info.status !== 'ok')
    body = (
      <>
        <Text style={styles.text}>{t(`errors.${info.status}`)}</Text>
        <Button label={t('home')} href="/" variant="outline" />
      </>
    );
  else
    body = (
      <>
        <TournamentLogo name={info.tournamentName} logoUrl={info.logoUrl} size={84} fontSize={26} style={styles.logo} />
        <Text style={styles.kicker}>{t('invited', { role: info.role }).toLocaleUpperCase(i18n.locale)}</Text>
        <Text style={styles.title}>{info.tournamentName}</Text>
        {info.myRole ? (
          <>
            <Text style={styles.text}>{t('already', { role: memberRoleLabel(i18n, info.myRole) })}</Text>
            <Button label={t('open')} onPress={() => open(info.tournamentId, info.myRole!)} />
          </>
        ) : (
          <>
            <Text style={styles.text}>{t('can', { role: info.role })}</Text>
            {account && <Text style={styles.note}>{t('asAccount', { name: accountName })}</Text>}
            <View style={styles.form}>
              <TextField label={t('firstName')} value={name} onChangeText={setName} autoComplete="given-name" maxLength={40} textContentType="givenName" />
              <Text style={styles.hint}>{t('firstNameHint')}</Text>
              {info.pinRequired && (
                <>
                  <TextField label={t('pin')} value={pin} onChangeText={(v) => setPin(cleanPin(v))} keyboardType="number-pad" maxLength={4} textContentType="oneTimeCode" />
                  <Text style={styles.hint}>{t('pinHint')}</Text>
                </>
              )}
            </View>
            {error && (
              <Text role="alert" style={styles.error}>
                {error}
              </Text>
            )}
            <Button label={busy ? t('starting') : t('start')} onPress={submit} loading={busy} />
            <Text style={styles.hint}>{t('keep')}</Text>
            {!account && (
              <Text
                accessibilityRole="link"
                style={styles.link}
                onPress={() => {
                  setPendingPath(`/rejoindre/${code}`);
                  router.push('/connexion');
                }}>
                {t('signIn')} ›
              </Text>
            )}
          </>
        )}
      </>
    );

  return (
    <View style={styles.root}>
      <GlowBackground />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingTop: paddingTop + 24 }]}>
        {body}
      </ScrollView>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 24, paddingBottom: 40, gap: 16, alignItems: 'stretch' },
  logo: { alignSelf: 'center' },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, letterSpacing: 1, color: c.accent, textAlign: 'center' },
  title: { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 31, color: c.text, textAlign: 'center' },
  text: { fontFamily: fontFamily.body, fontSize: 15, color: c.textMuted, textAlign: 'center' },
  note: { fontFamily: fontFamily.body, fontSize: 13, color: c.text, backgroundColor: c.glow, borderRadius: 14, padding: 12 },
  form: { gap: 6 },
  hint: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted, textAlign: 'center' },
  error: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent, textAlign: 'center', paddingVertical: 8 },
}));
