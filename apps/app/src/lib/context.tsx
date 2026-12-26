import type { Membership } from '@eq/contracts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { Loading } from '../components/ui';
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
  // `undefined` = jeszcze nie odczytano zapisanego wyboru.
  const [selected, setSelected] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    void AsyncStorage.getItem(KEY).then(setSelected, () => setSelected(null));
  }, []);

  const select = (organizationId: string | null) => {
    setSelected(organizationId);
    void AsyncStorage.setItem(KEY, organizationId ?? '');
  };
  const memberships = me.data?.memberships.filter((m) => m.status === 'ACTIVE') ?? [];
  // Bez zapisanego wyboru: osoba z zespołu ośrodka zaczyna w ośrodku, pozostali u siebie.
  const fallback = selected === null ? (memberships.find((m) => m.role !== 'CLIENT') ?? (me.data?.intent === 'RIDE' ? memberships[0] : undefined)) : undefined;
  const membership = memberships.find((m) => m.organizationId === selected) ?? fallback ?? null;

  // Bez tego odświeżenie strony lub deep link odsyłałby z ekranów ośrodka na start.
  if (selected === undefined || me.isPending) return <Loading />;
  return <Context value={{ membership, memberships, select }}>{children}</Context>;
}

export const useAppContext = () => use(Context);
