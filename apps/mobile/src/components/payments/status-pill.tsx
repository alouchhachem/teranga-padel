import { paymentStatusLabel, withAlpha, type PaymentStatus } from '@tournois/core';
import { Text, View } from 'react-native';

import { useCoreI18n } from '@/lib/i18n';
import { createThemedStyles, fontFamily } from '@/theme';

/** Pastille « Payé / Partiel / Pas payé / Offert / À rembourser » (couleurs de la maquette, via le thème). */
export function StatusPill({ status, label }: { status: PaymentStatus | 'refund'; label?: string }) {
  const styles = useStyles();
  const i18n = useCoreI18n();
  const text = status === 'refund' ? i18n.t('core.payments.status.refund') : paymentStatusLabel(i18n, status);
  const tone = status === 'refund' ? 'partial' : status;
  return (
    <View style={[styles.pill, styles[tone]]} accessibilityLabel={label}>
      <Text style={[styles.text, styles[`${tone}Text`]]}>{text}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9, borderWidth: 1, borderColor: 'transparent', alignSelf: 'flex-end' },
  text: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  paid: { backgroundColor: withAlpha(c.accent, 0.14) },
  paidText: { color: c.accent },
  partial: { backgroundColor: c.warningSurface, borderColor: c.warningBorder },
  partialText: { color: c.warning },
  unpaid: { backgroundColor: withAlpha(c.danger, 0.12) },
  unpaidText: { color: c.danger },
  waived: { backgroundColor: withAlpha(c.text, 0.08) },
  waivedText: { color: c.textMuted },
}));
