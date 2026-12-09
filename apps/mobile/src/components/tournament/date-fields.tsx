import {
  daysBetween,
  formatDateShort,
  formatMonth,
  isIsoDate,
  isTime,
  parseIsoDate,
  toIsoDate,
  weekdayInitials,
  withAlpha,
} from '@tournois/core';
import { useState } from 'react';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { webNoOutline } from '@/components/form';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/icons';
import { useErrorText } from '@/lib/i18n';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Champ date : affiche « lun. 9 nov. 2026 » et ouvre un calendrier (sans module natif,
 * identique sur iOS, Android et le web). Valeur ISO « AAAA-MM-JJ ».
 */
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  error,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  error?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('common');
  const locale = useLocale();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const start = isIsoDate(value) ? parseIsoDate(value) : new Date();
  const [month, setMonth] = useState({ y: start.getUTCFullYear(), m: start.getUTCMonth() });

  const first = new Date(Date.UTC(month.y, month.m, 1));
  const offset = (first.getUTCDay() + 6) % 7; // lundi = 0
  const daysInMonth = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => toIsoDate(new Date(Date.UTC(month.y, month.m, i + 1)))),
  ];
  while (cells.length % 7) cells.push(null);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(month.y, month.m + n, 1));
    setMonth({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
  };
  const allowed = (iso: string) => (!min || daysBetween(min, iso) >= 0) && (!max || daysBetween(iso, max) >= 0);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} : ${isIsoDate(value) ? formatDateShort(locale, value) : t('choose')}`}
        onPress={() => {
          const d = isIsoDate(value) ? parseIsoDate(value) : new Date();
          setMonth({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
          setOpen(true);
        }}
        style={[styles.input, !!error && styles.inputError]}>
        <Text style={styles.inputText} numberOfLines={1}>
          {isIsoDate(value) ? formatDateShort(locale, value) : t('choose')}
        </Text>
      </Pressable>
      {!!error && <Text style={styles.error}>{errorText(error)}</Text>}
      {open && (
      <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.sheetTitle}>{label}</Text>
            <View style={styles.monthRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('previousMonth')} onPress={() => shift(-1)} style={styles.navButton}>
                <ChevronLeftIcon color={colors.text} />
              </Pressable>
              <Text style={styles.monthLabel}>{formatMonth(locale, month.y, month.m)}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('nextMonth')} onPress={() => shift(1)} style={styles.navButton}>
                <ChevronRightIcon color={colors.text} />
              </Pressable>
            </View>
            <View style={styles.week}>
              {weekdayInitials(locale).map((d, i) => (
                <Text key={i} style={styles.weekday}>
                  {d}
                </Text>
              ))}
            </View>
            <View style={styles.grid}>
              {cells.map((iso, i) =>
                iso ? (
                  <Pressable
                    key={iso}
                    accessibilityRole="button"
                    accessibilityLabel={formatDateShort(locale, iso)}
                    accessibilityState={{ selected: iso === value, disabled: !allowed(iso) }}
                    disabled={!allowed(iso)}
                    onPress={() => {
                      onChange(iso);
                      setOpen(false);
                    }}
                    style={[styles.day, iso === value && styles.daySelected, !allowed(iso) && styles.dayDisabled]}>
                    <Text style={[styles.dayText, iso === value && styles.dayTextSelected]}>{Number(iso.slice(8))}</Text>
                  </Pressable>
                ) : (
                  <View key={`vide-${i}`} style={styles.day} />
                ),
              )}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      )}
    </View>
  );
}

/** Champ heure « HH:MM » (clavier numérique ; « 830 » devient « 08:30 »). */
export function TimeField({
  label,
  value,
  onChange,
  error,
  compact,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  compact?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('common');
  const errorText = useErrorText();
  const [focused, setFocused] = useState(false);
  const normalize = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 4);
    if (digits.length === 3) return `0${digits[0]}:${digits.slice(1)}`;
    if (digits.length === 4) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
    return text;
  };
  return (
    <View style={[styles.field, compact && styles.compact]}>
      {!compact && <Text style={styles.label}>{label}</Text>}
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          const next = normalize(value);
          if (next !== value) onChange(next);
        }}
        keyboardType="numbers-and-punctuation"
        placeholder={t('timePlaceholder')}
        placeholderTextColor={colors.placeholder}
        maxLength={5}
        aria-invalid={!!error || (!!value && !isTime(value) && !focused)}
        style={[styles.input, styles.inputText, compact && styles.compactInput, webNoOutline, focused && styles.inputFocused, !!error && styles.inputError]}
      />
      {!!error && !compact && <Text style={styles.error}>{errorText(error)}</Text>}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  field: { flex: 1, gap: 6 },
  compact: { flex: 0, width: 92 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  input: {
    height: 52,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: c.fieldBorder,
    borderRadius: 14,
    backgroundColor: c.card,
    justifyContent: 'center',
  },
  compactInput: { height: 44, borderRadius: 12, paddingHorizontal: 10, backgroundColor: c.background, textAlign: 'center' },
  inputText: { fontFamily: fontFamily.body, fontSize: 16, color: c.text },
  inputFocused: { borderColor: c.accent },
  inputError: { borderColor: c.danger },
  error: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.danger },
  backdrop: { flex: 1, backgroundColor: withAlpha(c.backgroundDeep, 0.85), justifyContent: 'center', padding: 20 },
  sheet: { width: '100%', maxWidth: 380, alignSelf: 'center', padding: 18, borderRadius: 24, backgroundColor: c.card, gap: 10 },
  sheetTitle: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  monthLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  week: { flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  daySelected: { backgroundColor: c.accent },
  dayDisabled: { opacity: 0.3 },
  dayText: { fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  dayTextSelected: { fontFamily: fontFamily.bodySemiBold, color: c.onAccent },
}));
