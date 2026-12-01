import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { translate, type TranslationKey } from './translations';
import type { Locale } from './types';

export interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'uk',
  setLocale: () => {},
  t: (key, params) => translate('uk', key, params),
});

interface I18nProviderProps {
  locale: Locale;
  onChangeLocale: (next: Locale) => void;
  children: React.ReactNode;
}

export const I18nProvider: React.FC<I18nProviderProps> = ({
  locale,
  onChangeLocale,
  children,
}) => {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale: onChangeLocale,
      t,
    }),
    [locale, onChangeLocale, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
