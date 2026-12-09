import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { webNoOutline } from '@/components/form';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

import { ErrorText, Muted } from './ui';

/**
 * Terrains nommés librement (maquette Creation-2-DateLieu) : un champ par terrain, × pour le
 * retirer (au moins un), « + Ajouter un terrain ». Les éléments peuvent porter un id (paramètres).
 */
export function CourtsEditor<T extends string | { id?: string; name: string }>({
  courts,
  onChange,
  errors,
  errorKey = (i) => `courts.${i}`,
}: {
  courts: T[];
  onChange: (courts: T[]) => void;
  errors: Record<string, string>;
  errorKey?: (index: number) => string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('tournament.wizard');
  const [focused, setFocused] = useState<number | null>(null);
  const nameOf = (c: T) => (typeof c === 'string' ? c : c.name);
  const withName = (c: T, name: string) => (typeof c === 'string' ? name : { ...(c as { id?: string; name: string }), name }) as T;
  const add = () => {
    let n = courts.length + 1;
    while (courts.some((c) => nameOf(c).trim().toLowerCase() === t('courtDefault', { number: n }).toLowerCase())) n++;
    const name = t('courtDefault', { number: n });
    onChange([...courts, (typeof courts[0] === 'object' ? { name } : name) as T]);
  };
  const itemError = Object.entries(errors).find(([k]) => /^courts\.\d+/.test(k))?.[1];
  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <Text style={styles.label}>{t('courts')}</Text>
        <Text style={styles.count}>{t('courtCount', { count: courts.length })}</Text>
      </View>
      <View style={styles.grid}>
        {courts.map((court, i) => (
          <View
            key={typeof court === 'object' && court.id ? court.id : `t-${i}`}
            style={[styles.item, focused === i && styles.itemFocused, !!errors[errorKey(i)] && styles.itemError]}>
            <TextInput
              value={nameOf(court)}
              onChangeText={(text) => onChange(courts.map((c, j) => (j === i ? withName(c, text) : c)))}
              onFocus={() => setFocused(i)}
              onBlur={() => setFocused(null)}
              accessibilityLabel={t('courtName', { number: i + 1 })}
              placeholder={t('courtNamePlaceholder')}
              placeholderTextColor={colors.placeholder}
              style={[styles.input, webNoOutline]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={nameOf(court) ? t('removeCourt', { court: nameOf(court) }) : t('removeThisCourt')}
              disabled={courts.length <= 1}
              onPress={() => onChange(courts.filter((_, j) => j !== i))}
              style={[styles.remove, courts.length <= 1 && styles.faded]}>
              <Text style={styles.removeText}>×</Text>
            </Pressable>
          </View>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={add} style={({ pressed }) => [styles.add, pressed && styles.faded]}>
        <Text style={styles.addText}>+ {t('addCourt')}</Text>
      </Pressable>
      <ErrorText message={itemError ?? errors.courts} />
      <Muted small>{t('courtsHint')}</Muted>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { gap: 8 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  count: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  item: {
    flexBasis: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.fieldBorder,
    backgroundColor: c.card,
  },
  itemFocused: { borderColor: c.accent },
  itemError: { borderColor: c.danger },
  input: { flex: 1, minWidth: 0, height: 46, paddingLeft: 14, fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  remove: { width: 44, height: 46, alignItems: 'center', justifyContent: 'center' },
  removeText: { fontSize: 18, color: c.textMuted },
  faded: { opacity: 0.35 },
  add: {
    height: 48,
    borderRadius: 14,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: c.fieldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
}));
