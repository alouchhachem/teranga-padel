import { useTranslations } from 'use-intl';

import { ComingSoon } from '@/components/coming-soon';

/** Onglet Alertes (provisoire). */
export default function AlertsScreen() {
  const t = useTranslations('mobile.alerts');
  return <ComingSoon title={t('title')} text={t('text')} back={false} />;
}
