import { newPasswordSchema, validateForm, type FieldErrors, type NewPasswordInput } from '@tournois/core';
import { getAuthError } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { useTranslations } from 'use-intl';

import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { supabase } from '@/lib/supabase';
import { createThemedStyles } from '@/theme';

/**
 * Choix d'un nouveau mot de passe, ouvert par le lien de récupération (la session est
 * déjà active après verifyOtp). Même style que les maquettes Auth-*.
 */
export default function NewPasswordScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('auth');
  const confirmRef = useRef<TextInputInstance>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors<NewPasswordInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const result = validateForm(newPasswordSchema, { password, confirmPassword });
    setFormError(null);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: result.data.password });
      if (error) setFormError(getAuthError(error).message);
      else router.replace('/accueil');
    } catch (error) {
      setFormError(getAuthError(error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthScreen
      title={t('newPassword.title')}
      subtitle={t('newPassword.subtitle')}
      back="/accueil">
      <View style={styles.form}>
        <TextField
          label={t('fields.newPassword')}
          password
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          placeholder={t('fields.passwordPlaceholder')}
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="next"
          onSubmitEditing={() => confirmRef.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          inputRef={confirmRef}
          label={t('fields.confirmPassword')}
          password
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          error={errors.confirmPassword}
          placeholder={t('fields.confirmPlaceholder')}
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        <FormMessage message={formError} />
        <Button label={t('newPassword.submit')} onPress={submit} loading={loading} />
      </View>
    </AuthScreen>
  );
}

const useStyles = createThemedStyles(() => ({
  form: { gap: 14 },
}));
