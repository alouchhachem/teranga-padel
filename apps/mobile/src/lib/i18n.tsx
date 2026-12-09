import AsyncStorage from '@react-native-async-storage/async-storage';
import { translateMessage, type CoreI18n, type Translate } from '@tournois/core';
import { LOCALE_STORAGE_KEY, isLocale, matchLocale, type Locale, type Messages } from '@tournois/i18n';
import de from '@tournois/i18n/messages/de.json';
import en from '@tournois/i18n/messages/en.json';
import es from '@tournois/i18n/messages/es.json';
import fr from '@tournois/i18n/messages/fr.json';
import nl from '@tournois/i18n/messages/nl.json';
import pl from '@tournois/i18n/messages/pl.json';
import { useLocales } from 'expo-localization';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { IntlProvider, useLocale, useTranslations } from 'use-intl';

/*
 * Langue de l'application : celle de l'appareil (expo-localization), anglais si elle n'est pas prise
 * en charge, ou celle choisie dans « Apparence et langue » (mémorisée dans AsyncStorage, comme le
 * thème). Les messages sont ceux du site (@tournois/i18n), formatés par use-intl (ICU).
 */

const MESSAGES: Record<Locale, Messages> = { fr, en, es, de, pl, nl } as Record<Locale, Messages>;

/** Choix de l'utilisateur : une langue précise, ou `device` (suit la langue de l'appareil). */
export type LocalePreference = Locale | 'device';

type LocaleContextValue = {
  /** Langue affichée */
  locale: Locale;
  /** Langue de l'appareil (ou anglais si elle n'est pas prise en charge) */
  deviceLocale: Locale;
  preference: LocalePreference;
  setPreference: (preference: LocalePreference) => void;
  /** `false` tant que le choix enregistré n'a pas été lu */
  ready: boolean;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

/** Fuseau des dates de clôture et horaires des tournois (comme le site). */
const TIME_ZONE = 'Africa/Dakar';

export function LocaleProvider({ children }: { children: ReactNode }) {
  const deviceLocales = useLocales();
  const deviceLocale = matchLocale(deviceLocales.map((l) => l.languageTag));
  const [preference, setPreferenceState] = useState<LocalePreference>('device');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(LOCALE_STORAGE_KEY)
      .then((stored) => {
        if (!cancelled && isLocale(stored)) setPreferenceState(stored);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const locale = preference === 'device' ? deviceLocale : preference;

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      deviceLocale,
      preference,
      ready,
      setPreference: (next) => {
        setPreferenceState(next);
        (next === 'device' ? AsyncStorage.removeItem(LOCALE_STORAGE_KEY) : AsyncStorage.setItem(LOCALE_STORAGE_KEY, next)).catch(() => {});
      },
    }),
    [locale, deviceLocale, preference, ready],
  );

  return (
    <LocaleContext value={value}>
      <IntlProvider
        locale={locale}
        messages={MESSAGES[locale]}
        timeZone={TIME_ZONE}
        onError={(error) => {
          if (__DEV__) console.warn(error.message);
        }}>
        {children}
      </IntlProvider>
    </LocaleContext>
  );
}

export function useLocaleSettings(): LocaleContextValue {
  const value = use(LocaleContext);
  if (!value) throw new Error('useLocaleSettings() doit être utilisé dans <LocaleProvider>.');
  return value;
}

/** Traduction « racine » sous la forme attendue par @tournois/core (clés construites dynamiquement). */
export function asTranslate(t: ReturnType<typeof useTranslations>): Translate {
  return t as unknown as Translate;
}

/** Traduction et langue pour les libellés de @tournois/core (`phaseLabel(i18n, 'r8')`…). */
export function useCoreI18n(): CoreI18n {
  const t = useTranslations();
  const locale = useLocale();
  return useMemo(() => ({ t: asTranslate(t), locale }), [t, locale]);
}

/** Traduit un message d'erreur (clé produite par `msg` : zod, DataError, erreurs d'authentification). */
export function useErrorText(): (message: string | null | undefined) => string {
  const t = useTranslations();
  return useMemo(() => (message: string | null | undefined) => translateMessage(asTranslate(t), message), [t]);
}
