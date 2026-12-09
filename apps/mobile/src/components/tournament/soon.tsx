import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useRouteParam } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

import { Card, Muted, Screen, ScreenHeader } from './ui';

/** Section du back-office prévue à un lot suivant. */
export function BackOfficeSoon({ title, text }: { title: string; text: string }) {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('tournament.soon');
  const id = useRouteParam('id');
  return (
    <Screen>
      <ScreenHeader onBack={() => router.navigate({ pathname: '/tournoi/[id]', params: { id } })} title={title} />
      <Card style={styles.card}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{t('badge')}</Text>
        </View>
        <Muted>{text}</Muted>
      </Card>
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  card: { padding: 18, gap: 10 },
  badge: { alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 12, borderRadius: 14, backgroundColor: c.glow },
  badgeText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.accent },
}));
