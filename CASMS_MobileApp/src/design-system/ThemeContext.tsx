import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, useColorScheme } from 'react-native';

import {
  type ColorSchemeMode,
  type DesignTokens,
  getThemeTokens,
  type ThemePreference,
} from './tokens';

const THEME_PREF_KEY = 'ocevie.ui.themePreference.v1';

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

async function readStoredPreference(): Promise<ThemePreference | null> {
  try {
    if (Platform.OS === 'web') {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_PREF_KEY) : null;
      return isThemePreference(raw) ? raw : null;
    }
    const raw = await SecureStore.getItemAsync(THEME_PREF_KEY);
    return isThemePreference(raw) ? raw : null;
  } catch {
    return null;
  }
}

async function writeStoredPreference(pref: ThemePreference): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_PREF_KEY, pref);
      return;
    }
    await SecureStore.setItemAsync(THEME_PREF_KEY, pref);
  } catch {
    // Non-critical UI preference; fail silently without affecting app flows.
  }
}

type DesignSystemContextValue = {
  preference: ThemePreference;
  scheme: ColorSchemeMode;
  tokens: DesignTokens;
  setPreference: (next: ThemePreference) => void;
};

const defaultLightTokens = getThemeTokens('light');

const DesignSystemContext = createContext<DesignSystemContextValue>({
  preference: 'system',
  scheme: 'light',
  tokens: defaultLightTokens,
  setPreference: () => {},
});

/**
 * Provides semantic Light & Dark Mode tokens across Customer and POS modules.
 * Defaults to system color scheme and persists explicit user choice safely.
 */
export function DesignSystemProvider({
  initialPreference = 'system',
  children,
}: {
  initialPreference?: ThemePreference;
  children: ReactNode;
}) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);

  useEffect(() => {
    let active = true;
    void readStoredPreference().then(stored => {
      if (active && stored) setPreferenceState(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void writeStoredPreference(next);
  }, []);

  const scheme: ColorSchemeMode =
    preference === 'system'
      ? (systemScheme === 'dark' ? 'dark' : 'light')
      : preference;

  const value = useMemo<DesignSystemContextValue>(
    () => ({
      preference,
      scheme,
      tokens: getThemeTokens(scheme),
      setPreference,
    }),
    [preference, scheme, setPreference],
  );

  return (
    <DesignSystemContext.Provider value={value}>
      {children}
    </DesignSystemContext.Provider>
  );
}

export function useDesignSystem(): DesignSystemContextValue {
  return useContext(DesignSystemContext);
}

export function useThemeTokens(): DesignTokens {
  return useContext(DesignSystemContext).tokens;
}
