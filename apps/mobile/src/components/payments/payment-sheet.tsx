import {
  currencyDecimals,
  currencySymbol,
  entryFeeLabel,
  formatAmountInput,
  formatDateShort,
  formatMoney,
  parseAmount,
  paymentFormSchema,
  paymentMethodLabel,
  perPlayerDueLabel,
  PAYMENT_METHODS,
  suggestedAmounts,
  todayIso,
  validateFields,
  historyDate,
  isRemindable,
  nextReminderLabel,
  reachLabel,
  reminderResultSummary,
  teamPaymentHistory,
  receiptRecipientLabel,
  receiptResendState,
  receiptResultMessage,
  type PaymentReceiptsData,
  type TeamReminderInfo,
  type Currency,
  type PaymentRecord,
  type PaymentRow,
} from '@tournois/core';
import {
  cancelPayment,
  getDataErrorMessage,
  recordPayment,
  resendPaymentReceipt,
  resetTeamPayments,
  sendPaymentReminders,
  setTeamPaymentWaived,
  updatePayment,
} from '@tournois/supabase';
import { useRef, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { webNoOutline } from '@/components/form';
import { DateField } from '@/components/tournament/date-fields';
import { Card, CheckRow, ErrorText, SuccessText } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { CheckIcon } from '@/components/icons';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

import { StatusPill } from './status-pill';

type Method = (typeof PAYMENT_METHODS)[number];

/** Confirmation (fenêtre du navigateur sur le web, alerte native sinon). */
export function confirmAction(message: string, ok: string, cancel: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(typeof window !== 'undefined' && window.confirm(message));
  return new Promise((resolve) =>
    Alert.alert(message, undefined, [
      { text: cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

/**
 * Feuille « Enregistrer un paiement » (maquette Paiements-Mobile) : état de l'équipe, montant proposé (le reste,
 * la moitié, autre montant), moyen, date, note, « Envoyer un reçu par e-mail » (maquette Recu-Encaisser),
 * historique (modifier, annuler, renvoyer le reçu), « Offert / exonéré », « Remettre à pas payé ».
 */
export function PaymentSheet({
  row,
  currency,
  tournamentId,
  reminder,
  receipts,
  onClose,
  onChanged,
}: {
  row: PaymentRow;
  currency: Currency;
  tournamentId: string;
  /** Contact et historique des relances (maquette Relance-Mobile) ; undefined : pas chargé */
  reminder: TeamReminderInfo | undefined;
  /** Reçus : réglage, destinataires, reçus envoyés (null : pas chargés) */
  receipts: PaymentReceiptsData | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('payments.sheet');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const insets = useSafeAreaInsets();
  const money = (n: number) => formatMoney(i18n.locale, n, currency);
  const [choice, setChoice] = useState<'rest' | 'half' | 'other'>(row.remaining > 0 ? 'rest' : 'other');
  const [other, setOther] = useState('');
  const [method, setMethod] = useState<Method>(() => {
    const last = row.payments[0]?.method;
    return last && last !== 'online' ? last : 'cash';
  });
  const [paidOn, setPaidOn] = useState(todayIso());
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<PaymentRecord | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  // « Offert » : affiché aussitôt, le temps que la base réponde.
  const [waivedLocal, setWaivedLocal] = useState<boolean | null>(null);
  // Reçu : case cochée selon le réglage du tournoi tant que l'organisateur n'y a pas touché.
  const [receiptChoice, setReceiptChoice] = useState<boolean | null>(null);
  const recipient = receipts?.recipients[row.teamId];
  const sendReceipt = !!recipient && (receiptChoice ?? receipts?.default ?? false);

  const suggestions = suggestedAmounts(row.remaining, currency);
  const canPay = editing !== null || (!row.waived && (row.remaining > 0 || row.due === null));
  const amountText = choice === 'other' ? other : formatAmountInput(i18n.locale, suggestions.find((s) => s.kind === choice)?.amount ?? 0, currency);
  const parsed = parseAmount(amountText, currency);
  const symbol = currencySymbol(i18n.locale, currency);

  const state = row.waived
    ? t('waivedState')
    : row.due === null
      ? t('unknownDue')
      : row.paid <= 0
        ? t('nothingYet', { due: money(row.due) })
        : row.remaining > 0
          ? t('paidSoFar', { paid: money(row.paid), remaining: money(row.remaining) })
          : row.due < row.paid
            ? t('overpaid', { amount: money(row.paid - row.due) })
            : t('fullyPaid');
  const feeText = row.fee.per === 'player' && row.playerCount > 0 ? perPlayerDueLabel(i18n, row.fee, row.playerCount, currency) : entryFeeLabel(i18n, row.fee, currency);

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      await onChanged();
      if (text) setMessage({ tone: 'success', text });
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(getDataErrorMessage(e)) });
    } finally {
      setBusy(false);
    }
  };

  const resetForm = () => {
    setEditing(null);
    setChoice('rest');
    setOther('');
    setNote('');
    setPaidOn(todayIso());
    setErrors({});
  };

  const save = () => {
    const check = validateFields(paymentFormSchema(currency), { amount: amountText, method, paidOn, note });
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    const input = { amount: parsed as number, method, paidOn, note: note.trim() || null };
    void run(async () => {
      if (editing) {
        await updatePayment(supabase, editing.id, input);
        resetForm();
        return t('updated');
      }
      await recordPayment(supabase, row.teamId, { ...input, sendReceipt });
      resetForm();
      return sendReceipt && recipient ? t('savedReceipt', { amount: money(input.amount), email: recipient.email }) : t('saved', { amount: money(input.amount) });
    });
  };

  const edit = (p: PaymentRecord) => {
    setEditing(p);
    setChoice('other');
    setOther(formatAmountInput(i18n.locale, p.amount, currency));
    if (p.method !== 'online') setMethod(p.method);
    setPaidOn(p.paidOn);
    setNote(p.note ?? '');
    setErrors({});
    setMessage(null);
  };

  const cancelOne = async (p: PaymentRecord) => {
    if (!(await confirmAction(t('cancelConfirm', { amount: money(p.amount) }), t('cancelPayment'), common('cancel')))) return;
    void run(async () => {
      await cancelPayment(supabase, p.id);
      if (editing?.id === p.id) resetForm();
      return t('cancelDone');
    });
  };

  // « 📣 Relancer » : texte par défaut (langue de chacun), notification + e-mail ; la base vérifie les 24 h.
  const remindable = !!reminder && isRemindable(row);
  const remindNow = remindable && !reminder!.optedOut && reminder!.reach !== 'none' && !(reminder!.nextAt && new Date(reminder!.nextAt) > new Date());
  const remind = async () => {
    if (!(await confirmAction(t('remindTitle', { team: row.teamName }), t('remind'), common('cancel')))) return;
    void run(async () => {
      const result = await sendPaymentReminders(supabase, tournamentId, [row.teamId]);
      return reminderResultSummary(i18n, result.results);
    });
  };
  // Historique : équipes relançables, ou dès qu'un reçu a été envoyé.
  const fullHistory = teamPaymentHistory(i18n, row, reminder, currency, receipts);
  const history = reminder || fullHistory.some((h) => h.key.startsWith('q-')) ? fullHistory : [];
  const resend = (p: PaymentRecord) => void run(async () => receiptResultMessage(i18n, await resendPaymentReceipt(supabase, p.id)));
  // « Encaisser » (maquette Relance-Mobile) : fait défiler jusqu'au formulaire.
  const scroll = useRef<ScrollViewInstance>(null);
  const [formY, setFormY] = useState(0);
  const waiting = remindable && !!reminder!.nextAt && new Date(reminder!.nextAt) > new Date();

  const reset = async () => {
    if (!(await confirmAction(t('resetConfirm', { team: row.teamName }), t('reset'), common('cancel')))) return;
    void run(async () => {
      const count = await resetTeamPayments(supabase, row.teamId);
      resetForm();
      return t('resetDone', { count });
    });
  };

  const chip = (label: string, on: boolean, onPress: () => void, dark = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      aria-pressed={on}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, on && (dark ? styles.chipDark : styles.chipOn), pressed && styles.pressed]}>
      <Text style={[styles.chipText, on && (dark ? styles.chipTextDark : styles.chipTextOn)]}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('close')}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 24 }]} onPress={() => {}}>
          <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.grabber} />
            <Text style={styles.kicker}>{t('kicker')}</Text>
            <Text style={styles.title} accessibilityRole="header">
              {row.teamName}
            </Text>
            <Text style={styles.muted}>{t('drawFee', { draw: row.drawName, fee: feeText })}</Text>
            {reminder && (
              <Text style={styles.muted}>
                {reachLabel(i18n, reminder)}
                {reminder.reach === 'guest' && reminder.email ? ` ${reminder.email}` : ''}
              </Text>
            )}
            <View style={styles.state}>
              <Text style={styles.stateText}>{state}</Text>
              <StatusPill status={row.status} />
            </View>
            {remindable && row.remaining > 0 && (
              <View style={styles.rest}>
                <Text style={styles.restLabel}>{t('remaining')}</Text>
                <Text style={styles.restValue}>{money(row.remaining)}</Text>
              </View>
            )}
            {remindNow && canPay && !editing && (
              <View style={styles.buttons}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => scroll.current?.scrollTo({ y: formY, animated: true })}
                  style={({ pressed }) => [styles.collect, pressed && styles.pressed]}>
                  <Text style={styles.collectText}>{t('collect')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => void remind()} style={({ pressed }) => [styles.remind, pressed && styles.pressed]}>
                  <Text style={styles.remindText}>{t('remind')}</Text>
                </Pressable>
              </View>
            )}
            {remindNow && !canPay && (
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void remind()} style={({ pressed }) => [styles.remind, pressed && styles.pressed]}>
                <Text style={styles.remindText}>{t('remind')}</Text>
              </Pressable>
            )}
            {waiting && <Text style={styles.small}>{nextReminderLabel(i18n, reminder!.nextAt!)}</Text>}

            {canPay && (
              <>
                {editing && (
                  <View style={styles.editing}>
                    <Text style={styles.editingText}>{t('editing', { date: formatDateShort(i18n.locale, editing.paidOn, false) })}</Text>
                    <Text accessibilityRole="button" onPress={resetForm} style={styles.link}>
                      {t('stopEditing')}
                    </Text>
                  </View>
                )}
                <Text style={styles.label} onLayout={(e) => setFormY(e.nativeEvent.layout.y)}>
                  {t('amount')}
                </Text>
                <View style={styles.wrap}>
                  {!editing && suggestions.map((s) => chip(t(s.kind, { amount: money(s.amount) }), choice === s.kind, () => setChoice(s.kind)))}
                  {choice === 'other' ? (
                    <TextInput
                      value={other}
                      onChangeText={setOther}
                      keyboardType={currencyDecimals(currency) ? 'decimal-pad' : 'number-pad'}
                      accessibilityLabel={t('amountLabel', { symbol })}
                      placeholder={t('amountLabel', { symbol })}
                      placeholderTextColor={colors.placeholder}
                      aria-invalid={!!errors.amount}
                      style={[styles.amountInput, webNoOutline, !!errors.amount && styles.invalid]}
                    />
                  ) : (
                    <Pressable accessibilityRole="button" onPress={() => setChoice('other')} style={({ pressed }) => [styles.chip, styles.dashed, pressed && styles.pressed]}>
                      <Text style={styles.chipMuted}>{t('other')}</Text>
                    </Pressable>
                  )}
                </View>
                <ErrorText message={errors.amount} />
                <Text style={styles.label}>{t('method')}</Text>
                <View style={styles.wrap}>{PAYMENT_METHODS.map((m) => chip(paymentMethodLabel(i18n, m), method === m, () => setMethod(m), true))}</View>
                {method === 'mobile_money' && <Text style={styles.small}>{t('mobileMoneyHint')}</Text>}
                <DateField label={t('date')} value={paidOn} max={todayIso()} onChange={setPaidOn} error={errors.paidOn} />
                <Text style={styles.label}>{t('note')}</Text>
                <TextInput
                  value={note}
                  maxLength={200}
                  onChangeText={setNote}
                  accessibilityLabel={t('note')}
                  placeholder={t('notePlaceholder')}
                  placeholderTextColor={colors.placeholder}
                  style={[styles.noteInput, webNoOutline]}
                />
                <ErrorText message={errors.note ?? errors.method} />
                {!editing && receipts && (
                  <Pressable
                    role="checkbox"
                    aria-checked={sendReceipt}
                    aria-disabled={!recipient}
                    accessibilityLabel={t('receipt')}
                    disabled={!recipient || busy}
                    onPress={() => setReceiptChoice(!sendReceipt)}
                    style={[styles.receipt, sendReceipt && styles.receiptOn, !recipient && styles.faded]}>
                    <View style={[styles.receiptBox, sendReceipt && styles.receiptBoxOn]}>{sendReceipt && <CheckIcon size={16} color={colors.onAccent} />}</View>
                    <View style={styles.flex}>
                      <Text style={styles.label}>{t('receipt')}</Text>
                      <Text style={styles.small}>{receiptRecipientLabel(i18n, recipient)}</Text>
                    </View>
                  </Pressable>
                )}
                <Button
                  label={editing ? t('saveEdit') : parsed && !Number.isNaN(parsed) ? t('save', { amount: money(parsed) }) : t('saveEmpty')}
                  onPress={save}
                  loading={busy}
                />
              </>
            )}
            {remindable && reminder!.optedOut && <Text style={styles.warning}>{t('optedOut')}</Text>}
            {remindable && reminder!.reach === 'none' && (
              <Text style={styles.dangerText}>{reminder!.phone ? t('noContact', { phone: reminder!.phone }) : t('noContactNoPhone')}</Text>
            )}

            {message?.tone === 'error' ? <ErrorText message={message.text} /> : <SuccessText message={message?.text} />}

            <Card>
              <CheckRow
                label={t('waive')}
                hint={t('waiveHint')}
                checked={waivedLocal ?? row.waived}
                onChange={(waived) => {
                  setWaivedLocal(waived);
                  void run(async () => {
                    await setTeamPaymentWaived(supabase, row.teamId, waived);
                    return waived ? t('waivedDone') : t('unwaivedDone');
                  }).then(() => setWaivedLocal(null));
                }}
                last
              />
            </Card>

            {history.length !== 0 && (
              <View style={styles.timeline}>
                <Text style={styles.kicker} accessibilityRole="header">
                  {t('timeline')}
                </Text>
                {history.map((h) => (
                  <View key={h.key} style={styles.timelineRow}>
                    <Text style={styles.timelineDate}>{historyDate(i18n, h.at)}</Text>
                    <Text style={[styles.timelineText, h.tone === 'ok' && styles.ok, h.tone === 'warning' && styles.warning]}>{h.text}</Text>
                  </View>
                ))}
              </View>
            )}

            {(row.payments.length !== 0 || row.cancelled.length !== 0) && (
              <>
                <Text style={styles.label}>{t('history')}</Text>
                <Card>
                  {[...row.payments, ...row.cancelled].map((p, i, all) => {
                    const date = formatDateShort(i18n.locale, p.paidOn, false);
                    const resendState = receipts && !p.cancelledAt ? receiptResendState(p, recipient, receipts.payments[p.id], receipts.dayLimit) : null;
                    const meta = [
                      p.receiptNumber && t('receiptNumber', { number: p.receiptNumber }),
                      p.note,
                      p.createdByName && t('by', { name: p.createdByName }),
                      p.updatedByName && t('editedBy', { name: p.updatedByName }),
                      p.cancelledAt && p.cancelledByName && t('cancelledBy', { reason: p.cancelReason ?? 'cancelled', name: p.cancelledByName }),
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <View key={p.id} style={[styles.history, i < all.length - 1 && styles.divider, !!p.cancelledAt && styles.faded]}>
                        <View style={styles.historyTop}>
                          <Text style={[styles.historyText, !!p.cancelledAt && styles.strike]}>
                            {money(p.amount)} · {paymentMethodLabel(i18n, p.method)} · {date}
                          </Text>
                          {p.cancelledAt ? (
                            <Text style={styles.small}>{t('cancelledTag', { reason: p.cancelReason ?? 'cancelled' })}</Text>
                          ) : (
                            <View style={styles.actions}>
                              <Text accessibilityRole="button" accessibilityLabel={t('editPaymentLabel', { amount: money(p.amount), date })} onPress={() => edit(p)} style={styles.link}>
                                {t('editPayment')}
                              </Text>
                              <Text
                                accessibilityRole="button"
                                accessibilityLabel={t('cancelPaymentLabel', { amount: money(p.amount), date })}
                                onPress={() => void cancelOne(p)}
                                style={styles.danger}>
                                {t('cancelPayment')}
                              </Text>
                            </View>
                          )}
                        </View>
                        {!!meta && <Text style={styles.small}>{meta}</Text>}
                        {resendState === 'ok' && (
                          <Text
                            accessibilityRole="button"
                            accessibilityLabel={t('resendReceiptLabel', { number: p.receiptNumber ?? '', amount: money(p.amount) })}
                            onPress={busy ? undefined : () => resend(p)}
                            style={[styles.link, styles.resend]}>
                            {t('resendReceipt')}
                          </Text>
                        )}
                        {resendState === 'limit' && <Text style={styles.small}>{t('resendReceiptLimit', { number: p.receiptNumber ?? '' })}</Text>}
                      </View>
                    );
                  })}
                </Card>
              </>
            )}

            <View style={styles.footer}>
              <Text accessibilityRole="button" onPress={onClose} style={styles.mutedLink}>
                {t('cancel')}
              </Text>
              {(row.waived || row.payments.length !== 0) && (
                <Text accessibilityRole="button" onPress={() => void reset()} style={styles.danger}>
                  {t('reset')}
                </Text>
              )}
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = createThemedStyles((c) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '92%', alignSelf: 'center', paddingTop: 12, paddingHorizontal: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: c.card },
  content: { gap: 12 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: c.borderSubtle },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', color: c.textMuted },
  title: { fontFamily: fontFamily.display, fontSize: 22, color: c.text },
  muted: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  small: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  state: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.background },
  stateText: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  chipOn: { backgroundColor: c.accent, borderColor: c.accent },
  chipDark: { backgroundColor: c.text, borderColor: c.text },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  chipTextOn: { color: c.onAccent },
  chipTextDark: { color: c.card },
  chipMuted: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  dashed: { borderStyle: 'dashed' },
  amountInput: { minHeight: 42, minWidth: 150, paddingHorizontal: 14, borderRadius: 21, borderWidth: 1, borderColor: c.accent, fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text, backgroundColor: c.background },
  noteInput: { minHeight: 46, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.fieldBorder, fontFamily: fontFamily.body, fontSize: 15, color: c.text, backgroundColor: c.background },
  invalid: { borderColor: c.danger },
  editing: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  editingText: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent },
  mutedLink: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.textMuted },
  danger: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.danger },
  history: { paddingVertical: 10, paddingHorizontal: 14, gap: 2 },
  historyTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  historyText: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  actions: { flexDirection: 'row', gap: 14 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  faded: { opacity: 0.6 },
  strike: { textDecorationLine: 'line-through' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
  pressed: { opacity: 0.75 },
  buttons: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  collect: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  collectText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.onAccent },
  remind: { flex: 1, minHeight: 48, borderRadius: 26, borderWidth: 1.5, borderColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  remindText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.accent },
  rest: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 16, backgroundColor: c.background },
  restLabel: { fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  restValue: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
  timeline: { gap: 8 },
  timelineRow: { flexDirection: 'row', gap: 10 },
  timelineDate: { width: 64, fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  timelineText: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, color: c.text },
  ok: { color: c.accent },
  warning: { fontFamily: fontFamily.body, fontSize: 13, color: c.warning },
  dangerText: { fontFamily: fontFamily.body, fontSize: 13, color: c.danger },
  flex: { flex: 1 },
  receipt: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, borderWidth: 2, borderColor: c.borderSubtle },
  receiptOn: { borderColor: c.accent },
  receiptBox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  receiptBoxOn: { backgroundColor: c.accent, borderColor: c.accent },
  resend: { alignSelf: 'flex-start', paddingTop: 4 },
}));
