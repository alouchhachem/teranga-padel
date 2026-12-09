import {
  CURRENCIES,
  DEFAULT_REMINDER_STAGES,
  PAYMENT_INSTRUCTIONS_MAX,
  REMINDER_STAGES,
  currencyDecimals,
  currencyOptionLabel,
  currencySymbol,
  formatAmountInput,
  parseFeeInput,
  roleAccess,
  type Currency,
  type FeeUnit,
  type PaymentRemindersData,
  type ReminderStage,
} from '@tournois/core';
import {
  getDataErrorMessage,
  getPaymentReminders,
  getPaymentsData,
  savePaymentReceiptSettings,
  savePaymentReminderSettings,
  savePaymentSettings,
  type PaymentsData,
} from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { webNoOutline } from '@/components/form';
import { DateField } from '@/components/tournament/date-fields';
import { Card, Chip, ErrorText, LoadState, Muted, Screen, ScreenHeader, Segmented, Select, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useRouteParam, useTournament } from '@/lib/tournament-data';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * « Tarifs et relances » (Paiements → Tarifs ; maquette Relance-Reglages) : monnaie du tournoi, prix de chaque tableau
 * (par équipe ou par joueur), « Comment payer », date limite de paiement, relances automatiques, reçus par e-mail
 * cochés par défaut dans Encaisser (maquette Recu-Encaisser).
 */
export default function FeesScreen() {
  const id = useRouteParam('id');
  const t = useTranslations('payments.fees');
  const tournament = useTournament(id);
  const { data, loading, error, reload } = useData(`tarifs:${id}`, async () => {
    const [payments, reminders] = await Promise.all([getPaymentsData(supabase, id), getPaymentReminders(supabase, id)]);
    return { ...payments, reminders };
  });
  if (tournament.data && !roleAccess(tournament.data.myRole).manage) {
    return (
      <Screen>
        <ScreenHeader kicker={tournament.data.name} title={t('title')} />
        <LoadState loading={false} error="errors.sql.paymentsForbidden" onRetry={tournament.reload} />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        <ScreenHeader kicker={tournament.data?.name} title={t('title')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  return <FeesForm key={data.tournamentId} data={data} tournamentName={tournament.data?.name} />;
}

function FeesForm({ data, tournamentName }: { data: PaymentsData & { reminders: PaymentRemindersData }; tournamentName?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const t = useTranslations('payments.fees');
  const ts = useTranslations('payments.settings');
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const [currency, setCurrency] = useState<Currency>(data.currency);
  const [instructions, setInstructions] = useState(data.reminders.instructions);
  const [deadline, setDeadline] = useState(data.reminders.deadline ?? '');
  const [auto, setAuto] = useState<ReminderStage[]>(data.reminders.auto);
  const [receiptsByDefault, setReceiptsByDefault] = useState(data.reminders.receipts.default);
  const tooLong = instructions.trim().length > PAYMENT_INSTRUCTIONS_MAX;
  const [rows, setRows] = useState(() =>
    data.draws.map((d) => ({ id: d.id, name: d.name, amount: d.fee ? formatAmountInput(i18n.locale, d.fee.amount, data.currency) : '', per: (d.fee?.per ?? 'team') as FeeUnit })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const found: Record<string, string> = {};
    const fees = rows.map((r) => {
      const parsed = parseFeeInput(r.amount, currency);
      if (!parsed.ok) found[r.id] = parsed.error;
      return { drawId: r.id, amount: parsed.ok ? parsed.amount : null, per: r.per };
    });
    setErrors(found);
    if (Object.keys(found).length || tooLong) return;
    setBusy(true);
    setError(null);
    try {
      if (rows.length) await savePaymentSettings(supabase, data.tournamentId, currency, fees);
      await savePaymentReminderSettings(supabase, data.tournamentId, { instructions, deadline: deadline || null, auto });
      if (receiptsByDefault !== data.reminders.receipts.default) await savePaymentReceiptSettings(supabase, data.tournamentId, receiptsByDefault);
      router.back();
    } catch (e) {
      setError(errorText(getDataErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button label={ts('save')} onPress={() => void save()} loading={busy} />}>
      <ScreenHeader kicker={ts('kicker')} title={ts('title')} />
      <Muted>{t('intro')}</Muted>
      <Text style={styles.label}>{t('currency')}</Text>
      {data.currencyLocked ? (
        <Card style={styles.locked}>
          <Text style={styles.value}>{currencyOptionLabel(i18n, currency)}</Text>
          <Muted small>{t('currencyLocked')}</Muted>
        </Card>
      ) : (
        <Select label={t('currency')} value={currency} options={CURRENCIES.map((c) => ({ value: c, label: currencyOptionLabel(i18n, c) }))} onChange={setCurrency} />
      )}
      {rows.length === 0 ? (
        <Muted>{t('noDraws')}</Muted>
      ) : (
        <Card>
          {rows.map((r, i) => (
            <View key={r.id} style={[styles.row, i < rows.length - 1 && styles.divider]}>
              <View style={styles.top}>
                <Text style={styles.name} numberOfLines={1}>
                  {r.name}
                </Text>
                <TextInput
                  value={r.amount}
                  onChangeText={(amount) => setRows((list) => list.map((x, j) => (j === i ? { ...x, amount } : x)))}
                  keyboardType={currencyDecimals(currency) ? 'decimal-pad' : 'number-pad'}
                  accessibilityLabel={t('price', { draw: r.name })}
                  aria-invalid={!!errors[r.id]}
                  placeholder={t('free')}
                  placeholderTextColor={colors.placeholder}
                  style={[styles.amount, webNoOutline, !!errors[r.id] && styles.invalid]}
                />
                <Text style={styles.symbol}>{currencySymbol(i18n.locale, currency)}</Text>
              </View>
              <Segmented
                label={t('perLabel', { draw: r.name })}
                value={r.per}
                options={(['team', 'player'] as const).map((per) => ({ value: per, label: t('per', { per }) }))}
                onChange={(per) => setRows((list) => list.map((x, j) => (j === i ? { ...x, per } : x)))}
              />
              <ErrorText message={errors[r.id]} />
            </View>
          ))}
        </Card>
      )}
      <Muted small>{t('playerHint')}</Muted>

      <Card style={styles.section}>
        <Text style={styles.label}>{ts('howToPay')}</Text>
        <TextInput
          value={instructions}
          onChangeText={setInstructions}
          multiline
          maxLength={PAYMENT_INSTRUCTIONS_MAX + 50}
          accessibilityLabel={ts('howToPay')}
          aria-invalid={tooLong}
          placeholder={ts('howToPayPlaceholder')}
          placeholderTextColor={colors.placeholder}
          style={[styles.textarea, webNoOutline, tooLong && styles.invalid]}
        />
        <View style={styles.between}>
          <Muted small>{ts('howToPayHint')}</Muted>
          <Text style={[styles.counter, tooLong && styles.dangerText]}>{ts('counter', { count: instructions.trim().length, max: PAYMENT_INSTRUCTIONS_MAX })}</Text>
        </View>
      </Card>
      <Card style={styles.section}>
        <DateField label={ts('deadline')} value={deadline} onChange={setDeadline} />
        <View style={styles.between}>
          <Muted small>{ts('deadlineHint')}</Muted>
          {!!deadline && (
            <Text accessibilityRole="button" onPress={() => setDeadline('')} style={styles.link}>
              {ts('deadlineClear')}
            </Text>
          )}
        </View>
      </Card>
      <Card style={styles.section}>
        <SwitchRow label={ts('auto')} hint={ts('autoHint')} value={auto.length > 0} onChange={(on) => setAuto(on ? [...DEFAULT_REMINDER_STAGES] : [])} />
        {auto.length > 0 && (
          <>
            <Text style={styles.small}>{ts('when')}</Text>
            <View style={styles.chips}>
              {REMINDER_STAGES.map((stage) => (
                <Chip
                  key={stage}
                  label={i18n.t('core.reminders.stages', { stage })}
                  selected={auto.includes(stage)}
                  onPress={() => setAuto((a) => (a.includes(stage) ? a.filter((x) => x !== stage) : [...a, stage]))}
                />
              ))}
            </View>
            <Muted small>{i18n.t('core.reminders.autoHint', { count: auto.length })}</Muted>
          </>
        )}
      </Card>
      <Card style={styles.section}>
        <SwitchRow label={ts('receipts')} hint={ts('receiptsHint')} value={receiptsByDefault} onChange={setReceiptsByDefault} />
      </Card>
      <View style={styles.info}>
        <Text style={styles.infoText}>{ts('info')}</Text>
      </View>
      <ErrorText message={error} />
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  value: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  locked: { padding: 14, gap: 4 },
  row: { padding: 14, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  amount: { width: 110, height: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.background, fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text, textAlign: 'right' },
  symbol: { fontFamily: fontFamily.body, fontSize: 14, color: c.textMuted },
  invalid: { borderColor: c.danger },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  section: { padding: 14, gap: 8 },
  textarea: { minHeight: 84, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.background, fontFamily: fontFamily.body, fontSize: 15, color: c.text, textAlignVertical: 'top' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  counter: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  dangerText: { color: c.danger },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.accent },
  small: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  info: { padding: 14, borderRadius: 16, backgroundColor: c.glow },
  infoText: { fontFamily: fontFamily.body, fontSize: 13, color: c.text },
}));
