import {
  DEFAULT_SITE_URL,
  formatLegalDate,
  formatPlanPrice,
  LEGAL_DOCS,
  LEGAL_INFO,
  LEGAL_LINK_TAGS,
  LEGAL_PATHS,
  legalSections,
  legalValues,
  PLANS,
  planText,
  type LegalDoc,
} from '@tournois/core';
import { localizedPath, type Locale } from '@tournois/i18n';
import { useRouter, type Href } from 'expo-router';
import { useRef, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useTranslations } from 'use-intl';

import { useCoreI18n } from '@/lib/i18n';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

type Chunks = (chunks: ReactNode) => ReactNode;
/** Accès aux clés construites dynamiquement (`docs.terms.sections.account.p2`). */
type LegalT = {
  (key: string, values?: Record<string, string>): string;
  rich: (key: string, values: Record<string, string | Chunks>) => ReactNode;
  raw: (key: string) => unknown;
};

const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');

/**
 * Page légale de l'application (mentions légales, conditions d'utilisation, conditions de vente,
 * confidentialité), accessible sans compte : mêmes textes que le site (messages `legal.docs.<doc>`),
 * onglets entre les documents, sommaire qui fait défiler jusqu'à la section.
 */
export function LegalScreen({ doc }: { doc: LegalDoc }) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('legal') as unknown as LegalT;
  const i18n = useCoreI18n();
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Position mesurée au moment du clic (les sections au-dessus changent de hauteur au chargement des polices).
  const contentRef = useRef<HostInstance>(null);
  const sectionRefs = useRef<Record<string, HostInstance | null>>({});
  const scrollToSection = (id: string) => {
    const section = sectionRefs.current[id];
    if (!section || !contentRef.current) return;
    section.measureLayout(
      contentRef.current,
      (_x: number, y: number) => scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true }),
      () => {},
    );
  };
  const base = `docs.${doc}`;
  const sections = legalSections(t.raw(`${base}.sections`));

  const open = (url: string) => Linking.openURL(url).catch(() => {});
  const link = (onPress: () => void): Chunks =>
    function LinkText(chunks) {
      return (
        <Text style={styles.link} accessibilityRole="link" onPress={onPress}>
          {chunks}
        </Text>
      );
    };
  const tags: Record<string, Chunks> = {
    b: (chunks) => <Text style={styles.bold}>{chunks}</Text>,
    mail: link(() => open(`mailto:${LEGAL_INFO.email}`)),
  };
  for (const [tag, target] of Object.entries(LEGAL_LINK_TAGS)) {
    if ('url' in target) tags[tag] = link(() => open(target.url));
    else if ('doc' in target) tags[tag] = link(() => router.push(LEGAL_PATHS[target.doc] as Href));
    else if ('app' in target) tags[tag] = link(() => router.push(target.app as Href));
    else tags[tag] = link(() => open(`${SITE_URL}${localizedPath(i18n.locale as Locale, target.web)}`));
  }
  const values = { ...legalValues(t('ui.placeholder')), ...tags };
  const text = (key: string) => t.rich(key, values);

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
        <View ref={contentRef} style={styles.inner}>
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={i18n.t('common.back')}
              hitSlop={4}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
              <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
                <Path
                  d="M15 18l-6-6 6-6"
                  stroke={colors.text}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </Pressable>
            <Text style={styles.title} accessibilityRole="header">
              {t(`${base}.title`)}
            </Text>
          </View>

          <View style={styles.tabs} accessibilityLabel={t('ui.otherDocs')}>
            {LEGAL_DOCS.map((d) => {
              const current = d === doc;
              return (
                <Pressable
                  key={d}
                  accessibilityRole="link"
                  aria-current={current ? 'page' : undefined}
                  onPress={() => !current && router.replace(LEGAL_PATHS[d] as Href)}
                  style={({ pressed }) => [styles.tab, current && styles.tabCurrent, pressed && styles.pressed]}>
                  <Text style={[styles.tabText, current && styles.tabTextCurrent]}>{t(`links.${d}`)}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.updated}>{t('ui.updated', { date: formatLegalDate(i18n) })}</Text>
          <Text style={styles.intro}>{text(`${base}.intro`)}</Text>
          <View style={styles.note}>
            <Text style={styles.noteText}>{t('ui.frenchPrevails')}</Text>
          </View>

          <View style={styles.toc}>
            <Text style={styles.tocTitle}>{t('ui.toc')}</Text>
            {sections.map((section, index) => (
              <Pressable
                key={section.id}
                accessibilityRole="link"
                onPress={() => scrollToSection(section.id)}
                style={({ pressed }) => [styles.tocRow, pressed && styles.pressed]}>
                <Text style={styles.tocNumber}>{index + 1}.</Text>
                <Text style={styles.tocText}>{t(`${base}.sections.${section.id}.title`)}</Text>
              </Pressable>
            ))}
          </View>

          {sections.map((section, index) => {
            const key = `${base}.sections.${section.id}`;
            return (
              <View
                key={section.id}
                ref={(view) => {
                  sectionRefs.current[section.id] = view;
                }}
                style={styles.section}>
                <Text style={styles.sectionTitle} accessibilityRole="header">
                  {index + 1}. {t(`${key}.title`)}
                </Text>
                {section.blocks.map((block) => {
                  if (block.kind === 'list') {
                    return (
                      <View key={block.keys[0]} style={styles.list}>
                        {block.keys.map((k) => (
                          <View key={k} style={styles.listItem}>
                            <Text style={styles.bullet} aria-hidden>
                              •
                            </Text>
                            <Text style={styles.paragraph}>{text(`${key}.${k}`)}</Text>
                          </View>
                        ))}
                      </View>
                    );
                  }
                  if (block.kind === 'plans') {
                    return (
                      <View key={block.key} style={styles.list}>
                        <Text style={styles.paragraph}>{text(`${key}.${block.key}`)}</Text>
                        {PLANS.map((plan) => {
                          const p = planText(i18n, plan);
                          return (
                            <View key={plan.id} style={styles.plan}>
                              <Text style={styles.planName}>
                                {p.name} · {formatPlanPrice(i18n, plan)}{' '}
                                <Text style={styles.planBilling}>
                                  {t(plan.billing === 'event' ? 'ui.perTournament' : 'ui.perYear')}
                                </Text>
                              </Text>
                              <Text style={styles.planText}>{p.description}</Text>
                              {p.features.map((f) => (
                                <Text key={f.label} style={styles.planFeature}>
                                  ✓ {f.label}
                                </Text>
                              ))}
                            </View>
                          );
                        })}
                      </View>
                    );
                  }
                  return (
                    <Text key={block.key} style={styles.paragraph}>
                      {text(`${key}.${block.key}`)}
                    </Text>
                  );
                })}
              </View>
            );
          })}

          <Pressable
            accessibilityRole="button"
            onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
            style={({ pressed }) => [styles.top, pressed && styles.pressed]}>
            <Text style={styles.link}>↑ {t('ui.backToTop')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 40,
  },
  inner: { gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.75 },
  title: {
    flex: 1,
    fontFamily: fontFamily.display,
    fontSize: 26,
    lineHeight: 32,
    color: colors.text,
  },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabCurrent: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabText: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    color: colors.textMuted,
  },
  tabTextCurrent: {
    fontFamily: fontFamily.bodySemiBold,
    color: colors.onAccent,
  },
  updated: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    color: colors.textMuted,
  },
  intro: {
    fontFamily: fontFamily.body,
    fontSize: 16,
    lineHeight: 24,
    color: colors.textMuted,
  },
  note: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  noteText: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
  },
  toc: { padding: 16, borderRadius: 18, backgroundColor: colors.card, gap: 2 },
  tocTitle: {
    fontFamily: fontFamily.display,
    fontSize: 15,
    color: colors.text,
    marginBottom: 6,
  },
  tocRow: { flexDirection: 'row', gap: 8, paddingVertical: 5 },
  tocNumber: {
    width: 24,
    textAlign: 'right',
    fontFamily: fontFamily.body,
    fontSize: 14,
    color: colors.textMuted,
  },
  tocText: {
    flex: 1,
    fontFamily: fontFamily.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.accent,
  },
  section: {
    gap: 10,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  sectionTitle: {
    fontFamily: fontFamily.display,
    fontSize: 20,
    lineHeight: 26,
    color: colors.text,
  },
  paragraph: {
    flex: 1,
    fontFamily: fontFamily.body,
    fontSize: 15,
    lineHeight: 23,
    color: colors.text,
  },
  bold: { fontFamily: fontFamily.bodySemiBold },
  link: {
    fontFamily: fontFamily.bodySemiBold,
    color: colors.accent,
    textDecorationLine: 'underline',
  },
  list: { gap: 8 },
  listItem: { flexDirection: 'row', gap: 8 },
  bullet: {
    fontFamily: fontFamily.body,
    fontSize: 15,
    lineHeight: 23,
    color: colors.accent,
  },
  plan: {
    gap: 4,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  planName: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 15,
    color: colors.text,
  },
  planBilling: { fontFamily: fontFamily.body, color: colors.textMuted },
  planText: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
  },
  planFeature: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.text,
  },
  top: { alignSelf: 'flex-start', paddingVertical: 8 },
}));
