import { mainSponsor, type Sponsor } from '@tournois/core';
import type { ReactNode } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { createThemedStyles, fontFamily } from '@/theme';
import { SponsorMark } from './sponsor-mark';

/** Ouvre le site du sponsor dans le navigateur du téléphone (hors de l'app). */
function SponsorLink({ sponsor, style, children }: { sponsor: Sponsor; style: object | object[]; children: ReactNode }) {
  const t = useTranslations('publicPage.sponsors');
  if (!sponsor.url) return <View style={style}>{children}</View>;
  const url = sponsor.url;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t('linkApp', { name: sponsor.name })}
      onPress={() => Linking.openURL(url).catch(() => {})}
      style={({ pressed }) => [style, pressed && { opacity: 0.75 }]}>
      {children}
    </Pressable>
  );
}

/** « Présenté par » + logo du sponsor principal, sous le nom du tournoi (maquette Public-Sponsors). */
export function PresentedBy({ sponsors }: { sponsors: Sponsor[] }) {
  const styles = useStyles();
  const t = useTranslations('publicPage.sponsors');
  const main = mainSponsor(sponsors);
  if (!main) return null;
  return (
    <SponsorLink sponsor={main} style={styles.presented}>
      <Text style={styles.presentedLabel}>{t('presentedBy')}</Text>
      <SponsorMark sponsor={main} decorative={!!main.url} style={styles.presentedMark} textSize={13} />
    </SponsorLink>
  );
}

/** Bloc « Nos partenaires » en bas de l'onglet Infos : principal mis en avant, puis la grille. */
export function PublicPartners({ sponsors }: { sponsors: Sponsor[] }) {
  const styles = useStyles();
  const t = useTranslations('publicPage.sponsors');
  if (!sponsors.length) return null;
  const main = mainSponsor(sponsors);
  const others = sponsors.filter((s) => s !== main);
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {t('title')}
      </Text>
      {main && (
        <SponsorLink sponsor={main} style={styles.main}>
          <Text style={styles.mainLabel}>{t('main').toUpperCase()}</Text>
          <SponsorMark sponsor={main} decorative={!!main.url} style={styles.mainMark} textSize={18} />
          {!!main.url && <Text style={styles.visit}>{t('visit')}</Text>}
        </SponsorLink>
      )}
      {others.length > 0 && (
        <View style={styles.grid}>
          {others.map((s) => (
            <SponsorLink key={s.id} sponsor={s} style={styles.cell}>
              <SponsorMark sponsor={s} decorative={!!s.url} style={styles.cellMark} textSize={13} />
            </SponsorLink>
          ))}
        </View>
      )}
      {sponsors.some((s) => s.url) && <Text style={styles.hint}>{t('hint')}</Text>}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  presented: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', paddingVertical: 6, paddingLeft: 10, paddingRight: 6, borderRadius: 14, backgroundColor: `${c.text}14` },
  presentedLabel: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  presentedMark: { width: 120, height: 34, borderRadius: 9, padding: 4 },
  card: { gap: 12, padding: 16, borderRadius: 18, backgroundColor: c.card },
  title: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  main: { alignItems: 'center', gap: 8, padding: 16, borderRadius: 16, backgroundColor: `${c.accent}14` },
  mainLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, color: c.accent },
  mainMark: { width: '100%', maxWidth: 240, height: 56, padding: 6 },
  visit: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.accent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { width: '48.5%', height: 72, borderRadius: 16, borderWidth: 1, borderColor: c.borderSubtle, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', padding: 8 },
  cellMark: { width: '100%', height: '100%', padding: 2 },
  hint: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
}));
