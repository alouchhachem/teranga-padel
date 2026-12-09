import { signUpSchema, validateForm, type FieldErrors, type SignUpInput } from '@tournois/core';
import { AUTH_ERROR_MESSAGES, getAuthError, isExistingUserSignUp } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, View, type TextInputInstance } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { AuthScreen, FooterLink } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { Checkbox, FormMessage, TextField } from '@/components/form';
import { GoogleSignIn, OrSeparator } from '@/components/google-sign-in';
import { authRedirectUrl } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

/** Création de compte (maquette Auth-Inscription). */
export default function SignUpScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('auth');
  const locale = useLocale();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<SignUpInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const result = validateForm(signUpSchema, {
      displayName,
      email: email.trim(),
      password,
      acceptTerms,
    });
    setFormError(null);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: result.data.email,
        password: result.data.password,
        options: {
          // `locale` : langue du profil et des e-mails (modèles de supabase/templates).
          data: { display_name: result.data.displayName, locale },
          emailRedirectTo: authRedirectUrl(),
        },
      });
      if (error) {
        setFormError(getAuthError(error).message);
      } else if (isExistingUserSignUp(data.user)) {
        setFormError(AUTH_ERROR_MESSAGES.user_already_exists);
      } else if (!data.session) {
        // Confirmation par e-mail requise : le compte s'active depuis le lien reçu.
        router.replace({ pathname: '/email-envoye', params: { email: result.data.email, type: 'inscription' } });
      }
      // Avec une session (confirmations désactivées), les routes protégées mènent au tableau de bord.
    } catch (error) {
      setFormError(getAuthError(error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthScreen
      title={t('signUp.title')}
      subtitle={t('signUp.subtitle')}
      back="/connexion"
      gap={18}
      footer={
        <FooterLink text={t('signUp.hasAccount')} linkLabel={t('signUp.signIn')} onPress={() => router.replace('/connexion')} />
      }>
      <GoogleSignIn
        terms={
          <Text style={styles.googleTerms}>
            {t.rich('google.terms', {
              terms: (chunks) => (
                <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/conditions')}>
                  {chunks}
                </Text>
              ),
              privacy: (chunks) => (
                <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/confidentialite')}>
                  {chunks}
                </Text>
              ),
            })}
          </Text>
        }
      />
      <OrSeparator />
      <View style={styles.form}>
        <TextField
          label={t('fields.displayName')}
          value={displayName}
          onChangeText={setDisplayName}
          error={errors.displayName}
          placeholder={t('fields.displayNamePlaceholder')}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          maxLength={50}
          returnKeyType="next"
          onSubmitEditing={() => emailRef.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          inputRef={emailRef}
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
          placeholder={t('fields.passwordPlaceholder')}
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
        />
        <Checkbox
          checked={acceptTerms}
          onChange={setAcceptTerms}
          error={errors.acceptTerms}
          accessibilityLabel={t('signUp.termsLabel')}>
          {t.rich('signUp.terms', {
            terms: (chunks) => (
              <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/conditions')}>
                {chunks}
              </Text>
            ),
            privacy: (chunks) => (
              <Text style={styles.link} accessibilityRole="link" onPress={() => router.push('/confidentialite')}>
                {chunks}
              </Text>
            ),
          })}
        </Checkbox>
        <FormMessage message={formError} />
        <Button label={t('signUp.submit')} onPress={submit} loading={loading} />
      </View>
    </AuthScreen>
  );
}

const useStyles = createThemedStyles((colors) => ({
  form: { gap: 12 },
  link: { fontFamily: fontFamily.body, color: colors.accent, textDecorationLine: 'underline' },
  googleTerms: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: colors.textMuted, textAlign: 'center' },
}));
