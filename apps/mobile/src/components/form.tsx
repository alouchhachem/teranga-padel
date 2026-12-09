import { useState, type ReactNode, type Ref } from 'react';
import {
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
  type TextStyle,
} from 'react-native';

import { useTranslations } from 'use-intl';

import { CheckIcon } from '@/components/icons';
import { useErrorText } from '@/lib/i18n';
import { createThemedStyles, fontFamily, useTheme } from '@/theme';

/**
 * Web : supprime le contour de focus du navigateur (la bordure passe à la couleur d'accent).
 * `outlineStyle: 'none'` n'existe pas dans les types React Native, d'où la conversion.
 */
export const webNoOutline = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

type TextFieldProps = Omit<TextInputProps, 'style' | 'secureTextEntry'> & {
  label: string;
  error?: string;
  /** Champ mot de passe, avec bouton « Afficher / Masquer » */
  password?: boolean;
  inputRef?: Ref<TextInputInstance>;
};

/** Champ de saisie des maquettes : libellé, champ arrondi, message d'erreur dessous. */
export function TextField({ label, error, password, inputRef, onFocus, onBlur, ...input }: TextFieldProps) {
  const t = useTranslations('auth.fields');
  const errorText = useErrorText();
  const styles = useStyles();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputRow}>
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          aria-invalid={!!error}
          placeholderTextColor={colors.placeholder}
          secureTextEntry={password && !visible}
          autoCorrect={false}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            webNoOutline,
            password && styles.inputWithToggle,
            focused && styles.inputFocused,
            !!error && styles.inputError,
          ]}
          {...input}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? t('hidePassword') : t('showPassword')}
            onPress={() => setVisible((value) => !value)}
            style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
            <Text style={styles.toggleText}>{visible ? t('hide') : t('show')}</Text>
          </Pressable>
        )}
      </View>
      {!!error && (
        <Text style={styles.error} accessibilityLiveRegion="polite" role="alert">
          {errorText(error)}
        </Text>
      )}
    </View>
  );
}

/** Case à cocher (ex. acceptation des conditions d'utilisation). */
export function Checkbox({
  checked,
  onChange,
  error,
  accessibilityLabel,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  accessibilityLabel: string;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const errorText = useErrorText();
  return (
    <View style={styles.field}>
      <Pressable
        role="checkbox"
        aria-checked={checked}
        accessibilityLabel={accessibilityLabel}
        onPress={() => onChange(!checked)}
        style={styles.checkboxRow}>
        <View style={[styles.box, checked && styles.boxChecked, !!error && styles.inputError]}>
          {checked && <CheckIcon size={16} color={colors.onAccent} />}
        </View>
        <Text style={styles.checkboxText}>{children}</Text>
      </Pressable>
      {!!error && (
        <Text style={styles.error} accessibilityLiveRegion="polite" role="alert">
          {errorText(error)}
        </Text>
      )}
    </View>
  );
}

/** Message global d'un formulaire (erreur du serveur, réseau…), avec action facultative. */
export function FormMessage({
  message,
  actionLabel,
  onAction,
}: {
  message?: string | null;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const styles = useStyles();
  const errorText = useErrorText();
  if (!message) return null;
  return (
    <View style={styles.message} accessibilityLiveRegion="polite" role="alert">
      <Text style={styles.messageText}>{errorText(message)}</Text>
      {actionLabel && onAction && (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          hitSlop={8}
          style={({ pressed }) => pressed && styles.pressed}>
          <Text style={styles.messageAction}>{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  field: { gap: 6 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.text },
  inputRow: { position: 'relative', justifyContent: 'center' },
  input: {
    height: 52,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: 14,
    backgroundColor: colors.card,
    fontFamily: fontFamily.body,
    fontSize: 16,
    color: colors.text,
  },
  inputWithToggle: { paddingRight: 96 },
  inputFocused: { borderColor: colors.accent },
  inputError: { borderColor: colors.danger },
  toggle: {
    position: 'absolute',
    right: 4,
    top: 4,
    height: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  toggleText: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.accent },
  pressed: { opacity: 0.7 },
  error: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: colors.danger },
  checkboxRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkboxText: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  message: {
    gap: 6,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.card,
  },
  messageText: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: colors.danger },
  messageAction: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: colors.accent },
}));
