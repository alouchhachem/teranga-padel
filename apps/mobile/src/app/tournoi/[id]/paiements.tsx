import {
  filterPaymentRows,
  formatDateShort,
  isRemindable,
  lastReminderLabel,
  formatMoney,
  paymentMethodLabel,
  paymentStatusLabel,
  PAYMENT_STATUSES,
  roleAccess,
  type PaymentFilter,
  type PaymentStatus,
} from '@tournois/core';
import { cancelPayment, getDataErrorMessage, getPaymentReminders, getPaymentsData, watchPayments } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { webNoOutline } from '@/components/form';
import { confirmAction, PaymentSheet } from '@/components/payments/payment-sheet';
import { StatusPill } from '@/components/payments/status-pill';
import { Card, ErrorText, LoadState, Muted, PillButton, Screen, ScreenHeader, Select, SuccessText } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useRouteParam, useTournament } from '@/lib/tournament-data';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Paiements (maquette Paiements-Mobile ; Plus → Paiements) : totaux en continu, filtres, recherche, équipes
 * (touchez une équipe pour encaisser), paiements à rembourser. Organisateur et co-organisateurs uniquement.
 */
export default function PaymentsScreen() {
  const id = useRouteParam('id');
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('payments');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const tournament = useTournament(id);
  const canManage = roleAccess(tournament.data?.myRole).manage;
  // Paiements et relances (contact, historique) : les relances ne bloquent jamais l'écran.
  const { data, loading, error, reload } = useData(`paiements:${id}`, async () => {
    const [payments, reminders] = await Promise.all([getPaymentsData(supabase, id), getPaymentReminders(supabase, id).catch(() => null)]);
    return { ...payments, reminders };
  });
  const [filter, setFilter] = useState<PaymentFilter>({ status: 'all', drawId: 'all', query: '' });
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  // Mise à jour en continu entre co-organisateurs (temps réel, relecture en secours).
  useEffect(() => {
    if (!id || !canManage) return;
    return watchPayments(supabase, id, () => void reload());
  }, [id, canManage, reload]);

  const rows = useMemo(() => (data ? filterPaymentRows(data.board.rows, filter) : []), [data, filter]);
  const header = (
    <ScreenHeader
      onBack={() => router.navigate({ pathname: '/tournoi/[id]/plus', params: { id } })}
      kicker={tournament.data?.name}
      title={t('title')}
      right={canManage && data ? <PillButton label={t('feesShort')} variant="outline" onPress={() => router.push({ pathname: '/tournoi/[id]/tarifs', params: { id } })} /> : undefined}
    />
  );

  if (tournament.data && !canManage) {
    return (
      <Screen>
        {header}
        <LoadState loading={false} error="errors.sql.paymentsForbidden" onRetry={tournament.reload} />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <LoadState loading={loading || tournament.loading} error={error ?? tournament.error} onRetry={reload} />
      </Screen>
    );
  }

  const { board, currency } = data;
  const money = (n: number) => formatMoney(i18n.locale, n, currency);
  const open = openTeam ? (board.rows.find((r) => r.teamId === openTeam) ?? null) : null;
  const counts: Record<PaymentStatus | 'all' | 'due', number> = {
    all: board.rows.length,
    due: board.totals.byStatus.unpaid + board.totals.byStatus.partial,
    ...board.totals.byStatus,
  };
  const paidDraws = board.totals.byDraw;

  const markRefunded = async (ids: string[], team: string, amount: number) => {
    if (!(await confirmAction(t('refunds.refundConfirm', { team, amount: money(amount) }), t('refunds.refunded'), common('cancel')))) return;
    setMessage(null);
    try {
      for (const pid of ids) await cancelPayment(supabase, pid, 'refunded');
      setMessage({ tone: 'success', text: t('refunds.done') });
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(getDataErrorMessage(e)) });
    }
    await reload();
  };

  return (
    <Screen>
      {header}
      {paidDraws.length === 0 ? (
        <Card style={styles.empty}>
          <Text style={styles.h2}>{t('noPaidDraws.title')}</Text>
          <Muted>{t('noPaidDraws.text')}</Muted>
          <PillButton label={t('feesButton')} variant="outline" onPress={() => router.push({ pathname: '/tournoi/[id]/tarifs', params: { id } })} />
        </Card>
      ) : (
        <>
          <View style={styles.totals}>
            <View style={styles.totalsRow}>
              <View>
                <Text style={styles.totalsLabel}>{t('collected')}</Text>
                <Text style={styles.collected}>{money(board.totals.collected)}</Text>
              </View>
              <View style={styles.alignEnd}>
                <Text style={styles.totalsLabel}>{t('remaining')}</Text>
                <Text style={styles.remaining}>{money(board.totals.remaining)}</Text>
              </View>
            </View>
            <View
              style={styles.bar}
              role="progressbar"
              aria-label={t('percentCollected', { percent: board.totals.percent })}
              aria-valuenow={board.totals.percent}
              aria-valuemin={0}
              aria-valuemax={100}>
              {board.totals.percent > 0 && <View style={[styles.barFill, { width: `${board.totals.percent}%` }]} />}
            </View>
            <View style={styles.totalsRow}>
              <Text style={styles.totalsLabel}>{t('percentCollected', { percent: board.totals.percent })}</Text>
              <Text style={styles.totalsLabel}>{t('upToDateInline', { done: board.totals.upToDate, total: board.totals.teams })}</Text>
            </View>
            {board.totals.toRefund > 0 && <Text style={styles.totalsLabel}>{t('toRefund', { amount: money(board.totals.toRefund) })}</Text>}
          </View>

          <Card style={styles.breakdown}>
            <Text style={styles.cardTitle}>{t('byDraw')}</Text>
            {paidDraws.map((d) => (
              <View key={d.drawId} style={styles.line}>
                <Text style={styles.lineLabel} numberOfLines={1}>
                  {d.name} · {i18n.t('core.payments.feeShort', { amount: money(d.fee.amount), per: d.fee.per })}
                </Text>
                <Text style={styles.lineValue}>{t('drawAmounts', { collected: money(d.collected), expected: money(d.expected) })}</Text>
              </View>
            ))}
            <Text style={[styles.cardTitle, styles.spaced]}>{t('byMethod')}</Text>
            {board.totals.byMethod.length === 0 ? (
              <Muted small>{t('byMethodEmpty')}</Muted>
            ) : (
              board.totals.byMethod.map((m) => (
                <View key={m.method} style={styles.line}>
                  <Text style={styles.lineLabel}>{paymentMethodLabel(i18n, m.method)}</Text>
                  <Text style={styles.lineValue}>{money(m.amount)}</Text>
                </View>
              ))
            )}
            <Text style={[styles.live, styles.spaced]}>● {t('live')}</Text>
          </Card>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} accessibilityLabel={t('filtersLabel')}>
            {(['all', 'due', ...PAYMENT_STATUSES] as const).map((s) =>
              (s === 'waived' && counts.waived === 0) || (s === 'due' && counts.due === 0) ? null : (
                <Pressable
                  key={s}
                  accessibilityRole="button"
                  aria-pressed={filter.status === s}
                  accessibilityState={{ selected: filter.status === s }}
                  onPress={() => setFilter((f) => ({ ...f, status: s }))}
                  style={({ pressed }) => [styles.filter, filter.status === s && styles.filterOn, pressed && styles.pressed]}>
                  <Text style={[styles.filterText, filter.status === s && styles.filterTextOn]}>
                    {t('filterCount', { label: s === 'all' ? t('all') : s === 'due' ? t('remind.filterDue') : paymentStatusLabel(i18n, s), count: counts[s] })}
                  </Text>
                </Pressable>
              ),
            )}
          </ScrollView>
          {paidDraws.length > 1 && (
            <Select
              label={t('drawFilter')}
              value={filter.drawId}
              options={[{ value: 'all', label: t('allDraws') }, ...paidDraws.map((d) => ({ value: d.drawId, label: d.name }))]}
              onChange={(drawId) => setFilter((f) => ({ ...f, drawId }))}
            />
          )}
          <TextInput
            value={filter.query}
            onChangeText={(query) => setFilter((f) => ({ ...f, query }))}
            accessibilityLabel={t('searchLabel')}
            placeholder={t('search')}
            placeholderTextColor={colors.placeholder}
            style={[styles.search, webNoOutline]}
          />

          {message?.tone === 'error' ? <ErrorText message={message.text} /> : <SuccessText message={message?.text} />}

          {board.rows.length === 0 ? (
            <Muted>{t('noTeams')}</Muted>
          ) : rows.length === 0 ? (
            <Muted>{t('empty')}</Muted>
          ) : (
            <Card>
              {rows.map((r, i) => {
                const last = r.payments[0];
                const amount = r.due === null ? t('amountUnknownDue', { paid: money(r.paid) }) : t('amountOfDue', { paid: money(r.paid), due: money(r.waived ? 0 : r.due) });
                const reminder = data.reminders && isRemindable(r) ? lastReminderLabel(i18n, data.reminders.teams[r.teamId]) : null;
                return (
                  <Pressable
                    key={r.teamId}
                    accessibilityRole="button"
                    accessibilityLabel={t('openTeam', { team: r.teamName })}
                    onPress={() => setOpenTeam(r.teamId)}
                    style={({ pressed }) => [styles.row, i < rows.length - 1 && styles.divider, pressed && styles.pressed]}>
                    <View style={styles.flex}>
                      <Text style={styles.team} numberOfLines={1}>
                        {r.teamName}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        {r.drawName} · {last ? t('methodDate', { method: paymentMethodLabel(i18n, last.method), date: formatDateShort(i18n.locale, last.paidOn, false) }) : '—'}
                      </Text>
                      {reminder && (
                        <Text style={[styles.meta, reminder.tone === 'danger' && styles.danger]} numberOfLines={1}>
                          {reminder.text}
                        </Text>
                      )}
                    </View>
                    <View style={styles.alignEnd}>
                      <StatusPill status={r.status} />
                      <Text style={styles.meta}>{amount}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          )}

          {board.refunds.length !== 0 && (
            <>
              <Text style={styles.h2}>
                {t('refunds.title')} · {money(board.totals.toRefund)}
              </Text>
              <Muted small>{t('refunds.hint')}</Muted>
              <Card>
                {board.refunds.map((r, i) => (
                  <View key={r.key} style={[styles.refund, i < board.refunds.length - 1 && styles.divider]}>
                    <View style={styles.row}>
                      <View style={styles.flex}>
                        <Text style={styles.team} numberOfLines={1}>
                          {r.teamName}
                        </Text>
                        <Text style={styles.meta}>
                          {r.drawName} · {t('refunds.reason', { reason: r.reason })}
                        </Text>
                      </View>
                      <View style={styles.alignEnd}>
                        <StatusPill status="refund" />
                        <Text style={styles.lineValue}>{money(r.paid)}</Text>
                      </View>
                    </View>
                    <View style={styles.refundAction}>
                      <PillButton label={t('refunds.refunded')} variant="outline" onPress={() => void markRefunded(r.payments.map((p) => p.id), r.teamName, r.paid)} />
                    </View>
                  </View>
                ))}
              </Card>
            </>
          )}
          <Muted small>
            {t('waitlistHint')}
            {board.freeDraws.length !== 0 && ` ${t('freeDraws', { names: board.freeDraws.map((d) => d.name).join(', ') })}`}
          </Muted>
          <Muted small>{t('mobileExportHint')}</Muted>
        </>
      )}
      {open && (
        <PaymentSheet
          row={open}
          currency={currency}
          tournamentId={id}
          reminder={data.reminders?.teams[open.teamId]}
          receipts={data.reminders?.receipts ?? null}
          onClose={() => setOpenTeam(null)}
          onChanged={reload}
        />
      )}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  danger: { color: c.danger },
  alignEnd: { alignItems: 'flex-end', gap: 3 },
  pressed: { opacity: 0.75 },
  empty: { padding: 16, gap: 10 },
  h2: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  totals: { padding: 16, borderRadius: 20, backgroundColor: c.text, gap: 10 },
  totalsRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  totalsLabel: { fontFamily: fontFamily.body, fontSize: 12, color: c.background, opacity: 0.75 },
  collected: { fontFamily: fontFamily.display, fontSize: 28, color: c.background },
  remaining: { fontFamily: fontFamily.display, fontSize: 28, color: c.background, opacity: 0.85 },
  bar: { height: 8, borderRadius: 4, backgroundColor: 'rgba(127,127,127,0.35)', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: c.accent },
  breakdown: { padding: 14, gap: 4 },
  cardTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.textMuted },
  spaced: { marginTop: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  lineLabel: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, color: c.text },
  lineValue: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  live: { fontFamily: fontFamily.body, fontSize: 12, color: c.accent },
  filters: { gap: 6 },
  filter: { height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  filterOn: { backgroundColor: c.accent, borderColor: c.accent },
  filterText: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  filterTextOn: { color: c.onAccent },
  search: { height: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 14 },
  refund: { paddingBottom: 12, gap: 4 },
  refundAction: { paddingHorizontal: 14, alignItems: 'flex-start' },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  team: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
}));
