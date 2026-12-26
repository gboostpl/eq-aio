import AsyncStorage from '@react-native-async-storage/async-storage';
import { breakpoints } from '@eq/ui';
import { useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';

export function useLayout() {
  const { width } = useWindowDimensions();
  return { width, desktop: width >= breakpoints.desktop, columns: width >= breakpoints.columns };
}

/** Zapamiętany wybór użytkownika (widok, filtr, zwinięty panel). */
export function usePersisted<T extends string>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    void AsyncStorage.getItem(`eqaio.ui.${key}`).then((saved) => saved && setValue(saved as T));
  }, [key]);
  return [
    value,
    (next: T) => {
      setValue(next);
      void AsyncStorage.setItem(`eqaio.ui.${key}`, next);
    },
  ] as const;
}
