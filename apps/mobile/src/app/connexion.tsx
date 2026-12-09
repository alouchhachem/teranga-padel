import { signInSchema, validateForm, type FieldErrors, type SignInInput } from '@tournois/core';
import { getAuthError, type AuthErrorInfo } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { AuthScreen, FooterLink, TextLink } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { GoogleSignIn, OrSeparator } from '@/components/google-sign-in';
import { authRedirectUrl } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { createThemedStyles } from '@/theme';

/** Connexion par Google ou par e-mail et mot de passe (maquette Auth-Connexion). */
export default function SignInScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('auth');
  const locale = useLocale();
  const passwordRef = useRef<TextInputInstance>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors<SignInInput>>({});
  const [formError, setFormError] = useState<AuthErrorInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  async function submit() {
    const result = validateForm(signInSchema, { email: email.trim(), password });
    setFormError(null);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword(result.data);
      // En cas de succès, la session change et les routes protégées mènent au tableau de bord.
      if (error) setFormError(getAuthError(error));
      // La langue de l'app devient celle du compte (e-mails).
      else if (data.user) await supabase.from('profiles').update({ locale }).eq('id', data.user.id);
    } catch (error) {
      setFormError(getAuthError(error));
    } finally {
      setLoading(false);
    }
  }

  async function resendConfirmation() {
    const address = email.trim();
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: address,
        options: { emailRedirectTo: authRedirectUrl() },
      });
      if (error) setFormError(getAuthError(error));
      else router.push({ pathname: '/email-envoye', params: { email: address, type: 'inscription' } });
    } catch (error) {
      setFormError(getAuthError(error));
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthScreen
      title={t('signIn.title')}
      subtitle={t('signIn.subtitle')}
      footer={
        <FooterLink
          text={t('signIn.noAccount')}
          linkLabel={t('signIn.createAccount')}
          onPress={() => router.replace('/inscription')}
        />
      }>
      <GoogleSignIn />
      <OrSeparator />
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
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          inputRef={passwordRef}
          label={t('fields.password')}
          password
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <TextLink label={t('signIn.forgot')} align="flex-end" onPress={() => router.push('/mot-de-passe-oublie')} />
        <FormMessage
          message={formError?.message}
          actionLabel={
            formError?.kind === 'email_not_confirmed'
              ? resending
                ? t('emailSent.sending')
                : t('signIn.resendConfirmation')
              : undefined
          }
          onAction={resending ? undefined : resendConfirmation}
        />
        <Button label={t('signIn.submit')} onPress={submit} loading={loading} />
      </View>
    </AuthScreen>
  );
}

const useStyles = createThemedStyles(() => ({
  form: { gap: 14 },
}));
