import {
  DEFAULT_SITE_URL,
  displayableUrl,
  formatDateShort,
  groupLinkMembers,
  joinPath,
  memberRoleLabel,
  qrCode,
  roleAccess,
  siteUrl,
  type TeamLinkRole,
} from '@tournois/core';
import { getDataErrorMessage, getTeamLinks, regenerateTeamLink, removeLinkMembers, setTeamLink, type TeamLink } from '@tournois/supabase';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, Share, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTranslations } from 'use-intl';

import { Card, LoadState, Muted, PillButton, Screen, ScreenHeader, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useRouteParam, useTournament } from '@/lib/tournament-data';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Confirmation (fenêtre du système ; `window.confirm` sur Expo web). */
function ask(message: string, labels: { cancel: string; ok: string }, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert('', message, [{ text: labels.cancel, style: 'cancel' }, { text: labels.ok, style: 'destructive', onPress: onYes }]);
}

/**
 * Équipe d'organisation (maquette Equipe-Liens, organisateur seulement) : avertissement, liens arbitre et
 * co-organisateur (interrupteur, copier, partager, QR code, régénérer, code à 4 chiffres), personnes entrées.
 */
export default function TeamScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('staff.settings');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const id = useRouteParam('id');
  const tournament = useTournament(id);
  const links = useData(`equipe:${id}`, () => getTeamLinks(supabase, id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ role: TeamLinkRole; text: string } | null>(null);
  const [qrFor, setQrFor] = useState<TeamLinkRole | null>(null);
  const [copied, setCopied] = useState<TeamLinkRole | null>(null);
  const base = process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL;
  const confirm = (message: string, ok: string, onYes: () => void) => ask(message, { cancel: common('cancel'), ok }, onYes);
  const people = useMemo(() => groupLinkMembers(links.data?.members ?? []), [links.data]);

  const act = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
      links.reload();
    } catch (e) {
      setError(errorText(getDataErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const header = <ScreenHeader onBack={() => router.navigate({ pathname: '/tournoi/[id]/plus', params: { id } })} kicker={tournament.data?.name} title={t('title')} />;
  if (tournament.data && !roleAccess(tournament.data.myRole).team) {
    return (
      <Screen>
        {header}
        <Muted>{t('organizerOnly')}</Muted>
      </Screen>
    );
  }
  if (!links.data || !tournament.data) {
    return (
      <Screen>
        {header}
        <LoadState loading={links.loading || tournament.loading} error={links.error ?? tournament.error} onRetry={links.reload} />
      </Screen>
    );
  }
  const data = links.data;
  const name = tournament.data.name;

  const shareLink = async (link: TeamLink, url: string) => {
    const message =
      link.role === 'co_organizer' && link.pinRequired && link.pin ? t('shareTextPin', { name, pin: link.pin }) : t('shareText', { role: link.role, name });
    try {
      await Share.share(Platform.OS === 'ios' ? { message, url } : { message: `${message}\n${url}` });
    } catch {
      // Partage annulé.
    }
  };

  return (
    <Screen>
      {header}
      <Text style={styles.warning}>⚠️ {t.rich('warning', { strong: (c) => <Text style={styles.strong}>{c}</Text> })}</Text>
      {!data.open && <Muted>{t('closed')}</Muted>}
      {data.links.map((link) => {
        const url = siteUrl(base, joinPath(link.code));
        return (
          <Card key={link.role} style={styles.card}>
            <SwitchRow
              label={t(`${link.role}.title`)}
              hint={t(`${link.role}.hint`)}
              value={link.enabled}
              disabled={busy}
              onChange={(v) => act(() => setTeamLink(supabase, id, link.role, { enabled: v }))}
            />
            {link.enabled ? (
              <View style={styles.inner}>
                <Text selectable style={styles.code} testID={`link-${link.role}`}>
                  {displayableUrl(url)}
                </Text>
                <View style={styles.row}>
                  <PillButton
                    variant="outline"
                    label={copied === link.role ? `✓ ${t('copied')}` : t('copy')}
                    onPress={async () => {
                      await Clipboard.setStringAsync(url);
                      setCopied(link.role);
                    }}
                  />
                  <PillButton variant="outline" label={t('share')} onPress={() => shareLink(link, url)} />
                  <PillButton variant="outline" label={t('qr')} onPress={() => setQrFor(qrFor === link.role ? null : link.role)} />
                  <PillButton
                    variant="outline"
                    label={t('regenerate')}
                    disabled={busy}
                    onPress={() =>
                      confirm(t('regenerateConfirm'), t('regenerate'), () =>
                        act(() => regenerateTeamLink(supabase, id, link.role, 'link'), () => setNotice({ role: link.role, text: t('regenerated') })),
                      )
                    }
                  />
                </View>
                {qrFor === link.role && <QrView url={url} label={t('qrTitle', { role: link.role })} hint={t('qrHint')} />}
                {link.role === 'co_organizer' && (
                  <View style={styles.pinBox}>
                    <SwitchRow
                      label={t('pinLabel')}
                      hint={t('pinHint')}
                      value={link.pinRequired}
                      disabled={busy}
                      onChange={(v) => act(() => setTeamLink(supabase, id, link.role, { pinRequired: v }))}
                    />
                    {link.pinRequired && link.pin && (
                      <View style={styles.pinRow}>
                        <Text style={styles.pin} testID="link-pin">
                          {t('pinValue', { pin: link.pin })}
                        </Text>
                        <PillButton
                          variant="outline"
                          label={t('pinRenew')}
                          disabled={busy}
                          onPress={() =>
                            confirm(t('pinRenewConfirm'), t('pinRenew'), () =>
                              act(() => regenerateTeamLink(supabase, id, link.role, 'pin'), () => setNotice({ role: link.role, text: t('pinRenewed') })),
                            )
                          }
                        />
                      </View>
                    )}
                  </View>
                )}
                <Text style={styles.small}>{t('validity', { date: formatDateShort(i18n.locale, data.validUntil, false) })}</Text>
              </View>
            ) : (
              <Text style={[styles.small, styles.inner]}>{t('off')}</Text>
            )}
            {notice?.role === link.role && <Text style={styles.notice}>{notice.text}</Text>}
          </Card>
        );
      })}
      {error && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <Card style={styles.card}>
        <Text style={styles.title}>{t('people.title', { count: people.length })}</Text>
        {people.length === 0 && <Text style={styles.small}>{t('people.empty')}</Text>}
        {people.map((p) => (
          <View key={p.key} style={styles.person}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{p.displayName.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.personName}>
                {p.displayName} · <Text style={styles.role}>{memberRoleLabel(i18n, p.role)}</Text>
              </Text>
              <Text style={styles.small}>
                {t('people.via', { date: formatDateShort(i18n.locale, p.joinedAt.slice(0, 10), false) })} · {p.device === 'computer' ? '💻' : '📱'}{' '}
                {t('people.devices', { count: p.devices })}
                {p.withAccount ? ` · ${t('people.withAccount')}` : ''}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              hitSlop={8}
              onPress={() => confirm(t('people.removeConfirm', { name: p.displayName, count: p.devices }), t('people.remove'), () => act(() => removeLinkMembers(supabase, id, p.userIds)))}>
              <Text style={styles.remove}>{t('people.remove')}</Text>
            </Pressable>
          </View>
        ))}
        <Text style={styles.small}>{t('people.hint')}</Text>
      </Card>
    </Screen>
  );
}

function QrView({ url, label, hint }: { url: string; label: string; hint: string }) {
  const styles = useStyles();
  const qr = useMemo(() => qrCode(url), [url]);
  return (
    <View style={styles.qrBox}>
      <Svg width={180} height={180} viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} accessibilityLabel={label}>
        <Rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill="#FFFFFF" />
        <Path d={qr.path} fill="#0B2423" />
      </Svg>
      <Text style={styles.small}>{hint}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  card: { paddingBottom: 12 },
  inner: { paddingHorizontal: 16, gap: 8 },
  warning: { padding: 12, borderRadius: 14, backgroundColor: c.warningSurface, borderWidth: 1, borderColor: c.warningBorder, color: c.warning, fontFamily: fontFamily.body, fontSize: 13 },
  strong: { fontFamily: fontFamily.bodySemiBold },
  code: { padding: 10, borderRadius: 12, backgroundColor: c.background, fontFamily: fontFamily.display, fontSize: 14, color: c.text },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pinBox: { borderRadius: 12, backgroundColor: c.background, overflow: 'hidden' },
  pinRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  pin: { fontFamily: fontFamily.display, fontSize: 18, letterSpacing: 3, color: c.text },
  small: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted, paddingHorizontal: 16 },
  notice: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent, paddingHorizontal: 16, paddingTop: 6 },
  error: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
  title: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text, padding: 16, paddingBottom: 6 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  personName: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  role: { color: c.accent },
  remove: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.danger, paddingVertical: 10 },
  qrBox: { alignItems: 'center', gap: 6, padding: 12, borderRadius: 14, backgroundColor: c.background },
}));
