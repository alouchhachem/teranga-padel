import { BRAND_NAME, THEME_PREFERENCES, themePreferenceText } from '@tournois/core';
import { LOCALE_NAMES, LOCALES } from '@tournois/i18n';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useTranslations } from 'use-intl';

import { ThemeSwatch } from '@/components/theme-swatch';
import { useCoreI18n, useLocaleSettings, type LocalePreference } from '@/lib/i18n';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Langue et thème de l'application. Les changements s'appliquent immédiatement ; la langue est aussi
 * enregistrée sur le compte (e-mails) quand l'utilisateur est connecté (ProfileLocaleSync).
 */
export default function AppearanceScreen() {
  const router = useRouter();
  const styles = useStyles();
  const { colors, preference, setPreference } = useTheme();
  const t = useTranslations('appearance');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const language = useLocaleSettings();
  const languageOptions: { id: LocalePreference; name: string; hint?: string }[] = [
    { id: 'device', name: common('language.device'), hint: LOCALE_NAMES[language.deviceLocale] },
    ...LOCALES.map((id) => ({ id, name: LOCALE_NAMES[id] })),
  ];

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={common('back')}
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
            {t('title')}
          </Text>
        </View>

        <Text style={styles.sectionLabel} nativeID="language-label">
          {t('languageLegend').toLocaleUpperCase(language.locale)}
        </Text>
        <View role="radiogroup" aria-labelledby="language-label" style={styles.languages}>
          {languageOptions.map((option, index) => {
            const selected = option.id === language.preference;
            return (
              <Pressable
                key={option.id}
                role="radio"
                aria-checked={selected}
                aria-label={option.hint ? `${option.name}, ${option.hint}` : option.name}
                onPress={() => language.setPreference(option.id)}
                style={({ pressed }) => [
                  styles.languageRow,
                  index < languageOptions.length - 1 && styles.languageDivider,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.cardText}>
                  <Text style={styles.cardName}>{option.name}</Text>
                  {option.hint && <Text style={styles.cardDescription}>{option.hint}</Text>}
                </View>
                <View style={[styles.radio, selected && styles.radioSelected]}>
                  {selected && <View style={styles.radioDot} />}
                </View>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.hint}>{t('languageHintApp')}</Text>

        <Text style={styles.sectionLabel} nativeID="theme-label">
          {t('themeLegend').toLocaleUpperCase(language.locale)}
        </Text>
        <View role="radiogroup" aria-labelledby="theme-label" style={styles.list}>
          {THEME_PREFERENCES.map((id) => {
            const selected = id === preference;
            const option = { id, ...themePreferenceText(i18n, id) };
            return (
              <Pressable
                key={option.id}
                role="radio"
                aria-checked={selected}
                aria-label={`${option.name}, ${option.description}`}
                onPress={() => setPreference(option.id)}
                style={({ pressed }) => [
                  styles.card,
                  selected && styles.cardSelected,
                  pressed && styles.pressed,
                ]}>
                <ThemeSwatch preference={option.id} />
                <View style={styles.cardText}>
                  <Text style={styles.cardName}>{option.name}</Text>
                  <Text style={styles.cardDescription}>{option.description}</Text>
                </View>
                <View style={[styles.radio, selected && styles.radioSelected]}>
                  {selected && <View style={styles.radioDot} />}
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.preview} accessibilityLabel={t('previewLabel')}>
          <Text style={styles.previewBrand}>
            {BRAND_NAME.start}
            <Text style={styles.previewAccent}>{BRAND_NAME.end}</Text>
          </Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{t('preview').toLocaleUpperCase(language.locale)}</Text>
          </View>
        </View>

        <Text style={styles.note}>{t('noteApp')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  content: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 8 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 34, color: colors.text },
  sectionLabel: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 13,
    letterSpacing: 1,
    color: colors.textMuted,
  },
  list: { gap: 10 },
  languages: { borderRadius: 18, backgroundColor: colors.card },
  languageRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  languageDivider: { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  hint: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 19, color: colors.textMuted, marginTop: -6 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.card,
  },
  cardSelected: { borderColor: colors.accent },
  pressed: { opacity: 0.85 },
  cardText: { flex: 1, gap: 2 },
  cardName: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: colors.text },
  cardDescription: { fontFamily: fontFamily.body, fontSize: 13, color: colors.textMuted },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { borderColor: colors.accent },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.accent },
  preview: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 18,
    borderRadius: 18,
    backgroundColor: colors.card,
  },
  previewBrand: { fontFamily: fontFamily.display, fontSize: 24, color: colors.text },
  previewAccent: { color: colors.accent },
  badge: {
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  badgeText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 12,
    letterSpacing: 1,
    color: colors.onAccent,
  },
  note: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
    textAlign: 'center',
  },
}));
