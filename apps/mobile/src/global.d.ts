import type { Locale, Messages } from '@tournois/i18n';

// Clés des messages vérifiées à la compilation : `t('auth.signIn.title')`.
declare module 'use-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
