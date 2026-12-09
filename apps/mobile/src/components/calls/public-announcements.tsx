import { callTime, type PublicAnnouncement } from '@tournois/core';
import { Text, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { createThemedStyles, fontFamily } from '@/theme';

/** Annonces de l'organisation sur la page du tournoi (les 3 plus récentes des deux derniers jours). */
export function PublicAnnouncements({ items }: { items: PublicAnnouncement[] }) {
  const styles = useStyles();
  const t = useTranslations('calls.public');
  const locale = useLocale();
  if (!items.length) return null;
  return (
    <View style={styles.box} accessibilityLabel={t('title')}>
      <Text style={styles.title}>📣 {t('title').toLocaleUpperCase(locale)}</Text>
      {items.slice(0, 3).map((a) => (
        <View key={a.id} style={styles.item}>
          <Text style={styles.message}>{a.message}</Text>
          <Text style={styles.meta}>
            {a.drawName ? `${a.drawName} · ` : ''}
            {t('at', { time: callTime(a.createdAt) })}
          </Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  box: { gap: 8, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface },
  title: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.warning },
  item: { gap: 2 },
  message: { fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  meta: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
}));
