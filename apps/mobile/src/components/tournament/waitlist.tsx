import { formatNumber, freePlaces, moveItem, type DrawKind } from '@tournois/core';
import { deleteTeam, getDataErrorMessage, reorderWaitlist, setWaitlistAutoAccept, type WaitlistTeam } from '@tournois/supabase';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { notifyWaitlist } from '@/lib/waitlist';
import { createThemedStyles, fontFamily } from '@/theme';

import { GuestTeamsNote, OriginContact } from './team-origin';
import { ErrorText, H2, InfoBox, Muted, PillButton, SuccessText, SwitchRow } from './ui';

/**
 * Liste d'attente d'un tableau (organisateurs) : ordre d'arrivée, monter / descendre, retirer, option
 * « Accepter automatiquement depuis la liste d'attente ». Après la génération des poules, la liste reste
 * visible mais ne monte plus toute seule.
 */
export function WaitlistSection({
  draw,
  teams,
  canEdit,
  onChanged,
}: {
  draw: { id: string; kind: DrawKind; teamCount: number; confirmed: number; reserved: number; autoAccept: boolean; generated: boolean };
  teams: WaitlistTeam[];
  canEdit: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const styles = useStyles();
  const t = useTranslations('waitlist.manager');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const [order, setOrder] = useState(teams);
  const [source, setSource] = useState(teams);
  const [autoAccept, setAutoAccept] = useState(draw.autoAccept);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Liste relue après une action : on repart de son ordre.
  if (source !== teams) {
    setSource(teams);
    setOrder(teams);
  }
  const free = freePlaces({ teamCount: draw.teamCount, confirmed: draw.confirmed, reserved: draw.reserved });
  const stuck = free > 0 && order.length > 0 && (draw.generated || !autoAccept);

  const move = async (index: number, delta: -1 | 1) => {
    const next = moveItem(order, index, delta);
    if (next === order) return;
    const previous = order;
    setOrder(next);
    setMessage(null);
    setBusy(true);
    try {
      await reorderWaitlist(supabase, draw.id, next.map((x) => x.id));
      setMessage({ tone: 'success', text: t('reordered') });
      await onChanged();
    } catch (e) {
      setOrder(previous);
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (team: WaitlistTeam) => {
    setBusy(true);
    setMessage(null);
    try {
      await deleteTeam(supabase, team.id);
      setConfirmRemove(null);
      setMessage({ tone: 'success', text: t('removed') });
      await onChanged();
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const toggleAuto = async (value: boolean) => {
    setAutoAccept(value);
    try {
      await setWaitlistAutoAccept(supabase, draw.id, value);
      await onChanged();
    } catch (e) {
      setAutoAccept(!value);
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    }
  };

  return (
    <>
      <H2 aside={t('count', { count: order.length })}>{t('title')}</H2>
      {draw.generated ? (
        <InfoBox>{t('generated')}</InfoBox>
      ) : (
        <SwitchRow label={t('autoLabel')} hint={autoAccept ? t('autoHintOn') : t('autoHintOff')} value={autoAccept} onChange={toggleAuto} disabled={!canEdit || busy} />
      )}
      {stuck && <Text style={styles.warning}>{t('freePlaces', { count: free })}</Text>}
      <View style={styles.list}>
        {order.length === 0 ? (
          <View style={styles.item}>
            <Muted>{t('empty')}</Muted>
          </View>
        ) : (
          order.map((team, i) => (
            <View key={team.id} style={[styles.item, i < order.length - 1 && styles.divider]}>
              <View style={styles.row}>
                <View style={styles.rank}>
                  <Text style={styles.rankText}>{t('rank', { rank: i + 1 })}</Text>
                </View>
                <View style={styles.flex}>
                  {draw.kind === 'team' ? (
                    <>
                      <Text style={styles.line}>
                        <Text style={styles.strong}>{team.name}</Text>
                        {team.seed !== null && <Text style={styles.muted}> · {formatNumber(i18n.locale, team.seed)}</Text>}
                      </Text>
                      {team.players.length > 0 && (
                        <Text style={styles.meta} numberOfLines={1}>
                          {team.players.map((p) => p.fullName).join(', ')}
                        </Text>
                      )}
                    </>
                  ) : (
                    team.players.map((p) => (
                      <Text key={p.id} style={styles.line} numberOfLines={1}>
                        <Text style={styles.strong}>{p.fullName}</Text>
                        {p.seed !== null && <Text style={styles.muted}> · {formatNumber(i18n.locale, p.seed)}</Text>}
                      </Text>
                    ))
                  )}
                  {team.origin ? (
                    <>
                      {team.origin === 'manual' && <Text style={styles.meta}>{t('manual')}</Text>}
                      {!!team.registeredByName && team.origin !== 'guest' && <Text style={styles.meta}>{t('requestedBy', { name: team.registeredByName })}</Text>}
                      <OriginContact contact={{ origin: team.origin, email: team.contactEmail, phone: team.contactPhone }} />
                    </>
                  ) : (
                    <Text style={styles.meta}>
                      {team.registeredBy ? (team.registeredByName ? t('requestedBy', { name: team.registeredByName }) : '') : t('manual')}
                      {team.contactPhone ? ` · ${team.contactPhone}` : ''}
                    </Text>
                  )}
                </View>
                {canEdit && (
                  <View style={styles.arrows}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('moveUp', { team: team.displayName })}
                      disabled={busy || i === 0}
                      onPress={() => move(i, -1)}
                      style={[styles.arrow, (busy || i === 0) && styles.disabled]}>
                      <Text style={styles.arrowText}>↑</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('moveDown', { team: team.displayName })}
                      disabled={busy || i === order.length - 1}
                      onPress={() => move(i, 1)}
                      style={[styles.arrow, (busy || i === order.length - 1) && styles.disabled]}>
                      <Text style={styles.arrowText}>↓</Text>
                    </Pressable>
                  </View>
                )}
              </View>
              {canEdit &&
                (confirmRemove === team.id ? (
                  <View style={styles.actions}>
                    <Text style={[styles.line, styles.flex]}>{t('removeConfirm', { team: team.displayName })}</Text>
                    <PillButton label={t('remove')} onPress={() => remove(team)} disabled={busy} />
                    <PillButton label={common('cancel')} variant="outline" onPress={() => setConfirmRemove(null)} />
                  </View>
                ) : (
                  <Text accessibilityRole="button" onPress={() => setConfirmRemove(team.id)} style={styles.danger}>
                    {t('remove')}
                  </Text>
                ))}
            </View>
          ))
        )}
      </View>
      <GuestTeamsNote hasGuest={order.some((team) => team.origin === 'guest')} hasContacts={order.some((team) => !!team.origin && team.origin !== 'manual')} />
      {message?.tone === 'error' ? <ErrorText message={message.text} /> : <SuccessText message={message?.text} />}
    </>
  );
}

/** Supprime une équipe puis demande l'e-mail du joueur promu (place libérée). */
export async function deleteTeamAndNotify(teamId: string, drawId: string) {
  await deleteTeam(supabase, teamId);
  notifyWaitlist(drawId);
}

const useStyles = createThemedStyles((c) => ({
  list: { borderRadius: 18, backgroundColor: c.card },
  item: { paddingVertical: 12, paddingHorizontal: 14, gap: 8 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1, gap: 2 },
  rank: { minWidth: 44, paddingVertical: 4, paddingHorizontal: 4, borderRadius: 10, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface, alignItems: 'center' },
  rankText: { fontFamily: fontFamily.display, fontSize: 14, color: c.warning },
  line: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  muted: { color: c.textMuted },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  warning: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.warningBorder,
    backgroundColor: c.warningSurface,
    fontFamily: fontFamily.body,
    fontSize: 14,
    color: c.warning,
  },
  arrows: { flexDirection: 'row', gap: 6 },
  arrow: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 16, color: c.text },
  disabled: { opacity: 0.3 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  danger: { paddingLeft: 56, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
}));
