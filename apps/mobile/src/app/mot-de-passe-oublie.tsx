import { forgotPasswordSchema, validateForm, type FieldErrors, type ForgotPasswordInput } from '@tournois/core';
import { getAuthError } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { AuthScreen, FooterLink } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { authRedirectUrl } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { createThemedStyles } from '@/theme';

/** Demande d'un lien pour choisir un nouveau mot de passe (maquette Auth-MotDePasse). */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('auth');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<FieldErrors<ForgotPasswordInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const result = validateForm(forgotPasswordSchema, { email: email.trim() });
    setFormError(null);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(result.data.email, {
        redirectTo: authRedirectUrl(true),
      });
      if (error) setFormError(getAuthError(error).message);
      else router.replace({ pathname: '/email-envoye', params: { email: result.data.email, type: 'recuperation' } });
    } catch (error) {
      setFormError(getAuthError(error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthScreen
      title={t('forgot.title')}
      subtitle={t('forgot.subtitle')}
      back="/connexion"
      footer={
        <FooterLink text={t('forgot.remember')} linkLabel={t('forgot.signIn')} onPress={() => router.replace('/connexion')} />
      }>
      <View style={styles.form}>
        <TextField
          label={t('fields.email')}
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          placeholder={t('fields.emailPlaceholder')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="send"
          onSubmitEditing={submit}
        />
        <FormMessage message={formError} />
        <Button label={t('forgot.submit')} onPress={submit} loading={loading} />
      </View>
    </AuthScreen>
  );
}

const useStyles = createThemedStyles(() => ({
  form: { gap: 16 },
}));
