import { withAlpha } from '@tournois/core';
import { useRouter, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocale, useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { webNoOutline } from '@/components/form';
import { CheckIcon, ChevronLeftIcon, CloseIcon } from '@/components/icons';
import { useErrorText } from '@/lib/i18n';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/*
 * Briques visuelles du back-office mobile (maquettes Tournoi-*, Creation-*, Equipes-Saisie).
 * Couleurs uniquement via le thème.
 */

/** Écran défilant avec marge haute, et barre d'actions collée en bas (facultative). */
export function Screen({ children, footer, bottomInset = true }: { children: ReactNode; footer?: ReactNode; bottomInset?: boolean }) {
  const styles = useStyles();
  const paddingTop = useScreenTopPadding();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingTop, paddingBottom: footer ? 24 : 32 }]}>
        {children}
      </ScrollView>
      {footer && (
        <View style={[styles.footer, { paddingBottom: bottomInset ? Math.max(insets.bottom, 16) + 16 : 16 }]}>
          <View style={styles.footerInner}>{footer}</View>
        </View>
      )}
    </View>
  );
}

/** En-tête : bouton rond (retour / fermer), sur-titre en capitales, titre. */
export function ScreenHeader({
  icon = 'back',
  fallback,
  onBack,
  kicker,
  plainKicker,
  title,
  titleAccent,
  right,
}: {
  icon?: 'back' | 'close' | null;
  fallback?: Href;
  onBack?: () => void;
  kicker?: string;
  /** Sur-titre en casse normale (« Étape 1 sur 3 ») */
  plainKicker?: boolean;
  title: string;
  titleAccent?: string;
  right?: ReactNode;
}) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('common');
  const locale = useLocale();
  const back = () => {
    if (onBack) return onBack();
    if (router.canGoBack()) router.back();
    else if (fallback) router.replace(fallback);
  };
  return (
    <View style={styles.header}>
      {icon && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={icon === 'close' ? t('close') : t('back')}
          onPress={back}
          hitSlop={4}
          style={({ pressed }) => [styles.round, pressed && styles.pressed]}>
          {icon === 'close' ? <CloseIcon color={colors.text} /> : <ChevronLeftIcon color={colors.text} />}
        </Pressable>
      )}
      <View style={styles.headerText}>
        {!!kicker && (
          <Text style={plainKicker ? styles.kickerPlain : styles.kicker} numberOfLines={1}>
            {plainKicker ? kicker : kicker.toLocaleUpperCase(locale)}
          </Text>
        )}
        <Text style={styles.headerTitle} accessibilityRole="header">
          {title}
          {titleAccent ? <Text style={styles.accentText}> {titleAccent}</Text> : null}
        </Text>
      </View>
      {right}
    </View>
  );
}

export function H2({ children, aside, action }: { children: ReactNode; aside?: string; action?: { label: string; onPress: () => void } }) {
  const styles = useStyles();
  return (
    <View style={styles.h2Row}>
      <Text style={styles.h2} accessibilityRole="header">
        {children}
      </Text>
      {!!aside && <Text style={styles.aside}>{aside}</Text>}
      {action && (
        <Text accessibilityRole="link" onPress={action.onPress} style={styles.link}>
          {action.label}
        </Text>
      )}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Muted({ children, small }: { children: ReactNode; small?: boolean }) {
  const styles = useStyles();
  return <Text style={[styles.muted, small && styles.mutedSmall]}>{children}</Text>;
}

export function InfoBox({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.info}>
      {icon}
      <Text style={styles.infoText}>{children}</Text>
    </View>
  );
}

export function Strong({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <Text style={styles.strong}>{children}</Text>;
}

export function WarningCard({ title, text, action }: { title: string; text?: string; action?: { label: string; onPress: () => void } }) {
  const styles = useStyles();
  return (
    <View style={styles.warning}>
      <Text style={styles.warningTitle}>{title}</Text>
      {!!text && <Text style={styles.warningText}>{text}</Text>}
      {action && (
        <Text accessibilityRole="link" onPress={action.onPress} style={styles.warningAction}>
          {action.label} →
        </Text>
      )}
    </View>
  );
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'warning' | 'accent' }) {
  const styles = useStyles();
  return (
    <View style={[styles.badge, tone === 'warning' && styles.badgeWarning, tone === 'accent' && styles.badgeAccent]}>
      <Text style={[styles.badgeText, tone === 'warning' && styles.badgeWarningText, tone === 'accent' && styles.badgeAccentText]}>{label}</Text>
    </View>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const styles = useStyles();
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View
      style={styles.progress}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}>
      {pct > 0 && <View style={[styles.progressFill, { width: `${pct}%` }]} />}
    </View>
  );
}

export function StatTile({ label, value, hint, accent }: { label: string; value: string | number; hint?: string; accent?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, accent && styles.accentText]}>{value}</Text>
      {!!hint && (
        <Text style={styles.statHint} numberOfLines={2}>
          {hint}
        </Text>
      )}
    </View>
  );
}

/** Petit bouton arrondi (plein ou contour), casse normale. */
export function PillButton({
  label,
  onPress,
  variant = 'primary',
  disabled,
  icon,
  grow,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline';
  disabled?: boolean;
  icon?: ReactNode;
  grow?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        variant === 'primary' ? styles.pillPrimary : styles.pillOutline,
        grow && styles.grow,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}>
      {icon}
      <Text style={[styles.pillText, variant === 'primary' && styles.pillTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      aria-pressed={selected}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}>
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View role="radiogroup" aria-label={label} style={styles.segmented}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          onPress={() => onChange(o.value)}
          style={[styles.segment, o.value === value && styles.segmentSelected]}>
          <Text style={styles.segmentText}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Ligne « libellé — − valeur + ». */
export function StepperRow({
  label,
  hint,
  value,
  suffix,
  min,
  max,
  onStep,
  last,
}: {
  label: string;
  hint?: string;
  value: number;
  suffix?: string;
  min: number;
  max: number;
  onStep: (direction: 1 | -1) => void;
  last?: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations('common');
  return (
    <View style={[styles.stepperRow, !last && styles.divider]}>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{label}</Text>
        {!!hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <View style={styles.stepper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('decrease', { label })}
          disabled={value <= min}
          onPress={() => onStep(-1)}
          style={[styles.stepButton, value <= min && styles.faded]}>
          <Text style={styles.stepSign}>−</Text>
        </Pressable>
        <Text style={styles.stepValue}>
          {value}
          {suffix ? <Text style={styles.rowHint}> {suffix}</Text> : null}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('increase', { label })}
          disabled={value >= max}
          onPress={() => onStep(1)}
          style={[styles.stepButton, value >= max && styles.faded]}>
          <Text style={styles.stepSign}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Ligne avec case à cocher (point décisif, inscriptions). */
export function CheckRow({
  label,
  hint,
  checked,
  onChange,
  disabled,
  badge,
  last,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange?: (value: boolean) => void;
  disabled?: boolean;
  badge?: string;
  last?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      role="checkbox"
      aria-checked={checked}
      aria-disabled={disabled}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onChange?.(!checked)}
      style={[styles.checkRow, !last && styles.divider, disabled && styles.disabled]}>
      <View style={styles.flex}>
        <View style={styles.inline}>
          <Text style={styles.rowTitle}>{label}</Text>
          {!!badge && <Badge label={badge} />}
        </View>
        {!!hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <View style={[styles.box, checked && styles.boxChecked]}>{checked && <CheckIcon size={16} color={colors.onAccent} />}</View>
    </Pressable>
  );
}

/** Interrupteur (équipes visibles sur la page publique). */
export function SwitchRow({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable
      role="switch"
      aria-checked={value}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={[styles.switchRow, disabled && styles.disabled]}>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{label}</Text>
        {!!hint && <Text style={styles.rowHint}>{hint}</Text>}
      </View>
      <View style={[styles.switchTrack, value && styles.switchOn]}>
        <View style={styles.switchKnob} />
      </View>
    </Pressable>
  );
}

/** Champ de saisie compact (formulaire d'équipe, horaires). */
export function SmallInput({ invalid, center, style, ...props }: TextInputProps & { invalid?: boolean; center?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={colors.placeholder}
      autoCorrect={false}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      aria-invalid={invalid}
      style={[styles.smallInput, webNoOutline, center && styles.center, focused && styles.inputFocused, invalid && styles.inputError, style]}
      {...props}
    />
  );
}

/** Sélecteur : bouton qui ouvre la liste des choix dans une feuille modale. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('common');
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} : ${current?.label ?? ''}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.select, pressed && styles.pressed]}>
        <Text style={styles.selectText} numberOfLines={1}>
          {current?.label ?? t('choose')}
        </Text>
        <Text style={styles.selectChevron}>▾</Text>
      </Pressable>
      {open && (
      <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel={t('close')}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.sheetTitle}>{label}</Text>
            <ScrollView>
              {options.map((o) => (
                <Pressable
                  key={o.value}
                  role="radio"
                  aria-checked={o.value === value}
                  onPress={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
                  <Text style={[styles.optionText, o.value === value && styles.optionSelected]}>{o.label}</Text>
                  {o.value === value && <CheckIcon size={18} color={colors.accent} />}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
      )}
    </>
  );
}

/** Message d'erreur : texte, ou clé traduisible (messages zod, DataError). */
export function ErrorText({ message }: { message?: string | null }) {
  const styles = useStyles();
  const errorText = useErrorText();
  if (!message) return null;
  return (
    <Text style={styles.error} role="alert">
      {errorText(message)}
    </Text>
  );
}

export function SuccessText({ message }: { message?: string | null }) {
  const styles = useStyles();
  if (!message) return null;
  return (
    <Text style={styles.success} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

/** Chargement / erreur réseau d'un écran de données. */
export function LoadState({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations('common');
  const errorText = useErrorText();
  if (loading) return <ActivityIndicator color={colors.accent} style={styles.loader} />;
  if (!error) return null;
  return (
    <View style={styles.loadError} role="alert">
      <Text style={styles.errorBox}>{errorText(error)}</Text>
      <Text accessibilityRole="button" onPress={onRetry} style={styles.link}>
        {t('retry')}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, gap: 16 },
  footer: { borderTopWidth: 1, borderTopColor: c.borderSubtle, backgroundColor: c.background, paddingTop: 12, paddingHorizontal: 20 },
  footerInner: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 10 },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  center: { textAlign: 'center' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.55 },
  faded: { opacity: 0.3 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: c.fieldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1 },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, letterSpacing: 1, color: c.textMuted },
  kickerPlain: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  headerTitle: { fontFamily: fontFamily.display, fontSize: 22, lineHeight: 26, color: c.text },
  accentText: { color: c.accent },
  h2Row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginTop: 4 },
  h2: { flexShrink: 1, fontFamily: fontFamily.display, fontSize: 20, lineHeight: 25, color: c.text },
  aside: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  card: { borderRadius: 18, backgroundColor: c.card },
  muted: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.textMuted },
  mutedSmall: { fontSize: 13, lineHeight: 18 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.glow },
  infoText: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  warning: { gap: 4, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface },
  warningTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  warningText: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  warningAction: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.warning },
  badge: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 14, backgroundColor: withAlpha(c.text, 0.07), alignSelf: 'flex-start', flexShrink: 1, maxWidth: '100%' },
  badgeWarning: { backgroundColor: c.warningSurface, borderWidth: 1, borderColor: c.warningBorder },
  badgeAccent: { backgroundColor: c.accent },
  badgeText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12, color: c.text },
  badgeWarningText: { color: c.warning },
  badgeAccentText: { color: c.onAccent },
  progress: { height: 6, borderRadius: 3, backgroundColor: withAlpha(c.text, 0.08), flexDirection: 'row', overflow: 'hidden' },
  progressFill: { borderRadius: 3, backgroundColor: c.accent },
  stat: { flexBasis: '47%', flexGrow: 1, padding: 14, borderRadius: 18, backgroundColor: c.card, gap: 4 },
  statLabel: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  statValue: { fontFamily: fontFamily.display, fontSize: 34, lineHeight: 38, color: c.text },
  statHint: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  pill: { minHeight: 48, paddingHorizontal: 18, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  pillPrimary: { backgroundColor: c.accent },
  pillOutline: { borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card },
  pillText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  pillTextPrimary: { color: c.onAccent },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: c.fieldBorder, backgroundColor: c.card, justifyContent: 'center' },
  chipSelected: { borderWidth: 2, borderColor: c.accent, backgroundColor: c.accent },
  chipText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  chipTextSelected: { color: c.onAccent },
  segmented: { flexDirection: 'row', padding: 4, borderRadius: 26, backgroundColor: withAlpha(c.text, 0.08) },
  segment: { flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  segmentSelected: { backgroundColor: c.card },
  segmentText: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, paddingLeft: 16, paddingRight: 8 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  rowTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  rowHint: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 16, color: c.textMuted },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  stepButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepSign: { fontFamily: fontFamily.bodySemiBold, fontSize: 22, color: c.accent },
  stepValue: { minWidth: 30, textAlign: 'center', fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 },
  box: { width: 24, height: 24, borderRadius: 5, borderWidth: 1.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
  boxChecked: { backgroundColor: c.accent, borderColor: c.accent },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 18, backgroundColor: c.card },
  switchTrack: { width: 52, height: 30, borderRadius: 15, padding: 3, backgroundColor: c.border, justifyContent: 'center', alignItems: 'flex-start' },
  switchOn: { backgroundColor: c.accent, alignItems: 'flex-end' },
  switchKnob: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.card },
  smallInput: {
    height: 48,
    minWidth: 0,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: c.fieldBorder,
    borderRadius: 12,
    backgroundColor: c.background,
    fontFamily: fontFamily.body,
    fontSize: 15,
    color: c.text,
  },
  inputFocused: { borderColor: c.accent },
  inputError: { borderColor: c.danger },
  select: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: c.fieldBorder,
    borderRadius: 12,
    backgroundColor: c.background,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectText: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.text },
  selectChevron: { fontSize: 14, color: c.textMuted },
  backdrop: { flex: 1, backgroundColor: withAlpha(c.backgroundDeep, 0.85), justifyContent: 'flex-end' },
  sheet: { maxHeight: '70%', width: '100%', maxWidth: 560, alignSelf: 'center', padding: 20, paddingBottom: 36, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: c.card, gap: 8 },
  sheetTitle: { fontFamily: fontFamily.display, fontSize: 18, color: c.text, marginBottom: 4 },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  optionText: { flex: 1, fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  optionSelected: { fontFamily: fontFamily.bodySemiBold, color: c.accent },
  error: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.danger },
  success: { fontFamily: fontFamily.body, fontSize: 14, color: c.accent },
  loader: { marginTop: 40 },
  loadError: { gap: 10 },
  errorBox: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.danger, backgroundColor: c.card, fontFamily: fontFamily.body, fontSize: 14, color: c.danger },
}));
