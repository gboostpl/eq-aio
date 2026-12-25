import { palettes, type Palette } from '@eq/ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

export type ThemeMode = 'system' | 'light' | 'dark';
const KEY = 'eqaio.theme';

const ThemeContext = createContext<{
  colors: Palette;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}>({ colors: palettes.light, isDark: false, mode: 'system', setMode: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');

  useEffect(() => {
    void AsyncStorage.getItem(KEY).then((value) => {
      if (value === 'light' || value === 'dark' || value === 'system') setModeState(value);
    });
  }, []);

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    void AsyncStorage.setItem(KEY, next);
  };
  const isDark = mode === 'dark' || (mode === 'system' && system === 'dark');

  return (
    <ThemeContext value={{ colors: isDark ? palettes.dark : palettes.light, isDark, mode, setMode }}>
      {children}
    </ThemeContext>
  );
}

export const useTheme = () => use(ThemeContext);
