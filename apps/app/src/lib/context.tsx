import type { Membership } from '@eq/contracts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { useMe } from './api';

const KEY = 'eqaio.context';

const Context = createContext<{
  /** Aktywny ośrodek; null = kontekst osobisty. */
  membership: Membership | null;
  memberships: Membership[];
  select: (organizationId: string | null) => void;
}>({ membership: null, memberships: [], select: () => {} });

/** Kontekst wpływa tylko na widok i menu – uprawnienia zawsze sprawdza serwer. */
export function ContextProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    void AsyncStorage.getItem(KEY).then(setSelected);
  }, []);

  const select = (organizationId: string | null) => {
    setSelected(organizationId);
    void AsyncStorage.setItem(KEY, organizationId ?? '');
  };
  const memberships = me.data?.memberships.filter((m) => m.status === 'ACTIVE') ?? [];
  const membership = memberships.find((m) => m.organizationId === selected) ?? null;

  return <Context value={{ membership, memberships, select }}>{children}</Context>;
}

export const useAppContext = () => use(Context);
