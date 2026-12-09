import {
  closingDateLabel,
  formatNumber,
  registrationState,
  registrationStateText,
  type DrawKind,
} from '@tournois/core';
import { getDataErrorMessage, reviewRegistration, setDrawRegistration, type Registration } from '@tournois/supabase';
import { useState } from 'react';
import { Share, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { shareableRegistrationUrl } from '@/lib/tournament-data';
import { notifyWaitlist } from '@/lib/waitlist';
import { createThemedStyles, fontFamily } from '@/theme';

import { GuestTeamsNote, OriginContact } from './team-origin';
import { Badge, ErrorText, H2, Muted, PillButton, SuccessText, SwitchRow } from './ui';

/** Lien d'inscription d'un tableau : partage (feuille de partage du téléphone) et ouverture manuelle. */
export function RegistrationCard({
  draw,
  publicSlug,
  published,
  canEdit,
  onChanged,
}: {
  draw: { id: string; kind: DrawKind; teamCount: number; registeredTeams: number; registrationOpen: boolean; registrationClosesAt: string | null };
  publicSlug: string;
  published: boolean;
  canEdit: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const styles = useStyles();
  const t = useTranslations('registration.link');
  const shareT = useTranslations('registration.share');
  const i18n = useCoreI18n();
  const [open, setOpen] = useState(draw.registrationOpen);
  const [error, setError] = useState<string | null>(null);
  const url = shareableRegistrationUrl(publicSlug, draw.id);
  const state = registrationState(
    { registrationLink: true, registrationOpen: open, registrationClosesAt: draw.registrationClosesAt, teamCount: draw.teamCount, confirmedTeams: draw.registeredTeams },
    published,
  );

  const toggle = async (value: boolean) => {
    setOpen(value);
    setError(null);
    try {
      await setDrawRegistration(supabase, draw.id, value, draw.registrationClosesAt);
      await onChanged();
    } catch (e) {
      setOpen(!value);
      setError(getDataErrorMessage(e));
    }
  };

  const share = async () => {
    try {
      await Share.share({ message: shareT('message', { url }), url });
    } catch {
      setError(shareT('failed'));
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.title}>{t('title')}</Text>
        <Badge label={t('state', { state })} tone={state === 'open' ? 'accent' : 'warning'} />
      </View>
      <Muted small>
        {registrationStateText(i18n, state, draw.kind)} {t('accountRequired')}
      </Muted>
      <Text style={styles.url} selectable numberOfLines={2}>
        {url}
      </Text>
      <PillButton label={shareT('button')} onPress={share} />
      {canEdit && (
        <SwitchRow
          label={t('openLabel')}
          hint={open ? shareT('openHintApp', { until: closingDateLabel(i18n, draw.registrationClosesAt) }) : t('closedHint')}
          value={open}
          onChange={toggle}
        />
      )}
      <ErrorText message={error} />
    </View>
  );
}

/** « Demandes d'inscription » : accepter ou refuser (organisateurs). */
export function RegistrationRequests({
  kind,
  requests,
  canEdit,
  full,
  onChanged,
  drawId,
}: {
  drawId?: string;
  kind: DrawKind;
  requests: Registration[];
  canEdit: boolean;
  full: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const styles = useStyles();
  const t = useTranslations('registration.requests');
  const wt = useTranslations('waitlist.manager');
  const i18n = useCoreI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const pending = requests.filter((r) => r.status === 'pending');
  const rejected = requests.filter((r) => r.status === 'rejected');

  const review = async (r: Registration, accept: boolean) => {
    setBusy(r.id);
    setMessage(null);
    try {
      await reviewRegistration(supabase, r.id, accept);
      // E-mail de validation / refus (compte ou contact sans compte) ; refus d'une équipe sortie de la liste
      // d'attente : la suivante est promue (e-mail). Envoyés par le site.
      if (drawId) notifyWaitlist(drawId);
      setMessage({ tone: 'success', text: accept ? t('accepted', { team: r.displayName }) : t('rejected', { team: r.displayName }) });
      await onChanged();
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  const item = (r: Registration, last: boolean) => (
    <View key={r.id} style={[styles.item, !last && styles.divider]}>
      <View style={styles.row}>
        <View style={styles.flex}>
          {kind === 'team' ? (
            <Text style={styles.line}>
              <Text style={styles.strong}>{r.name}</Text>
              <Text style={styles.muted}> · {r.seed === null ? t('noSeed') : t('seedValue', { seed: formatNumber(i18n.locale, r.seed) })}</Text>
            </Text>
          ) : (
            <>
              {!!r.name && (
                <Text style={[styles.line, styles.strong]} numberOfLines={1}>
                  {r.name}
                </Text>
              )}
              {r.players.map((p, i) => (
                <Text key={i} style={styles.line} numberOfLines={1}>
                  <Text style={r.name ? undefined : styles.strong}>{p.fullName}</Text>
                  <Text style={styles.muted}> · {p.seed === null ? t('noSeed') : formatNumber(i18n.locale, p.seed)}</Text>
                </Text>
              ))}
            </>
          )}
          {r.origin ? (
            <>
              {r.origin !== 'guest' && !!r.registeredByName && <Text style={styles.meta}>{t('requestedBy', { name: r.registeredByName })}</Text>}
              <OriginContact contact={{ origin: r.origin, email: r.contactEmail, phone: r.contactPhone }} />
            </>
          ) : (
            <Text style={styles.meta}>
              {r.registeredByName ? t('requestedBy', { name: r.registeredByName }) : t('requestedByUnknown')}
              {r.contactPhone ? ` · ${r.contactPhone}` : ''}
            </Text>
          )}
        </View>
        {r.status === 'rejected' && <Badge label={t('rejectedBadge')} />}
        {r.status === 'pending' && !!r.promotedAt && <Badge label={wt('reserved')} tone="warning" />}
      </View>
      {canEdit && (
        <View style={styles.actions}>
          {r.status === 'pending' ? (
            <>
              <PillButton label={t('accept')} onPress={() => review(r, true)} disabled={!!busy || (full && !r.promotedAt)} />
              <PillButton label={t('reject')} variant="outline" onPress={() => review(r, false)} disabled={!!busy} />
            </>
          ) : (
            <PillButton label={t('acceptAfterAll')} variant="outline" onPress={() => review(r, true)} disabled={!!busy || full} />
          )}
        </View>
      )}
    </View>
  );

  return (
    <>
      <H2 aside={`${t('pendingCount', { count: pending.length })}${full && pending.length ? ` · ${t('drawFullShort')}` : ''}`}>{t('title')}</H2>
      <View style={styles.list}>
        {pending.length === 0 ? (
          <View style={styles.item}>
            <Muted>{t('empty', { kind })}</Muted>
          </View>
        ) : (
          pending.map((r, i) => item(r, i === pending.length - 1))
        )}
      </View>
      <GuestTeamsNote hasGuest={pending.some((r) => r.origin === 'guest')} hasContacts={pending.some((r) => !!r.origin && r.origin !== 'manual')} />
      {rejected.length > 0 && (
        <Text accessibilityRole="button" onPress={() => setShowRejected((v) => !v)} style={styles.toggle}>
          {showRejected ? t('hideRejected', { count: rejected.length }) : t('showRejected', { count: rejected.length })}
        </Text>
      )}
      {showRejected && <View style={styles.list}>{rejected.map((r, i) => item(r, i === rejected.length - 1))}</View>}
      {message?.tone === 'error' ? <ErrorText message={message.text} /> : <SuccessText message={message?.text} />}
    </>
  );
}

const useStyles = createThemedStyles((c) => ({
  card: { padding: 16, borderRadius: 20, backgroundColor: c.card, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  flex: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  url: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.background, fontFamily: fontFamily.body, fontSize: 13, color: c.text },
  list: { borderRadius: 18, backgroundColor: c.card },
  item: { paddingVertical: 12, paddingHorizontal: 14, gap: 8 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  line: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  muted: { color: c.textMuted },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  actions: { flexDirection: 'row', gap: 8 },
  toggle: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.textMuted },
}));
