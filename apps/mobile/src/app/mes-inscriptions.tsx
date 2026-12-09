import { formatDateRange, myRegistrationState, myRegistrationText, sportLabel } from '@tournois/core';
import { cancelRegistration, getDataErrorMessage, type MyRegistration } from '@tournois/supabase';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Badge, ErrorText, LoadState, Muted, PillButton, Screen, ScreenHeader, SuccessText } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { shareableRegistrationUrl, useMyRegistrations } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';
import * as WebBrowser from 'expo-web-browser';

/**
 * « Mes demandes d'inscription » (Profil) : toutes les inscriptions du compte, position dans la liste d'attente,
 * place obtenue depuis la liste d'attente, retrait. L'inscription elle-même se fait sur le site (lien partagé).
 */
export default function MyRegistrationsScreen() {
  const t = useTranslations('waitlist.mine');
  const { data, loading, error, reload } = useMyRegistrations();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Screen>
      <ScreenHeader fallback="/profil" title={t('title')} />
      <Muted small>{t('hint')}</Muted>
      {message?.ok ? <SuccessText message={message.text} /> : <ErrorText message={message?.text} />}
      {!data ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <Muted>{t('empty')}</Muted>
      ) : (
        data.map((r) => (
          <Item
            key={r.id}
            registration={r}
            onDone={async (result) => {
              setMessage(result);
              await reload();
            }}
          />
        ))
      )}
    </Screen>
  );
}

function Item({ registration: r, onDone }: { registration: MyRegistration; onDone: (result: { ok: boolean; text: string }) => Promise<void> }) {
  const styles = useStyles();
  const t = useTranslations('waitlist.mine');
  const mt = useTranslations('waitlist.manager');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = myRegistrationState(r);
  const good = state.kind === 'confirmed' || (state.kind === 'promoted' && state.confirmed);
  const canWithdraw = r.status === 'pending' || r.status === 'waitlisted' || (r.status === 'confirmed' && !r.draw.generated);

  const withdraw = async () => {
    setBusy(true);
    try {
      await cancelRegistration(supabase, r.id);
      setConfirm(false);
      await onDone({ ok: true, text: t('withdrawn') });
    } catch (e) {
      await onDone({ ok: false, text: getDataErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>
        {`${sportLabel(i18n, r.tournament.sport)} · ${r.tournament.city} · ${formatDateRange(i18n, r.tournament.startsOn, r.tournament.endsOn, false)}`.toLocaleUpperCase(i18n.locale)}
      </Text>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text style={styles.team}>{r.displayName}</Text>
          <Text style={styles.small}>{t('draw', { tournament: r.tournament.name, draw: r.draw.name })}</Text>
        </View>
        {state.kind === 'waitlisted' && (
          <View style={styles.rank}>
            <Text style={styles.rankText}>{mt('rank', { rank: state.rank })}</Text>
          </View>
        )}
      </View>
      <Badge label={myRegistrationText(i18n, state)} tone={good ? 'accent' : state.kind === 'rejected' ? 'neutral' : 'warning'} />
      {confirm ? (
        <View style={styles.actions}>
          <Text style={[styles.small, styles.full]}>{t('confirmWithdraw', { team: r.displayName, confirmed: r.status === 'confirmed' || !!r.promotedAt ? 'yes' : 'no' })}</Text>
          <PillButton label={t('withdraw')} onPress={withdraw} disabled={busy} />
          <PillButton label={common('cancel')} variant="outline" onPress={() => setConfirm(false)} />
        </View>
      ) : (
        <View style={styles.links}>
          <Text
            accessibilityRole="link"
            onPress={() => WebBrowser.openBrowserAsync(shareableRegistrationUrl(r.tournament.publicSlug, r.draw.id)).catch(() => {})}
            style={styles.link}>
            {t('open')} →
          </Text>
          {canWithdraw && (
            <Text accessibilityRole="button" onPress={() => setConfirm(true)} style={styles.danger}>
              {t('withdraw')}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  card: { padding: 16, borderRadius: 18, backgroundColor: c.card, gap: 8 },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, color: c.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1, gap: 2 },
  full: { width: '100%' },
  team: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  small: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  rank: { minWidth: 44, paddingVertical: 4, paddingHorizontal: 6, borderRadius: 10, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface, alignItems: 'center' },
  rankText: { fontFamily: fontFamily.display, fontSize: 14, color: c.warning },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  links: { flexDirection: 'row', gap: 18 },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  danger: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
}));
