import type { Contact, HorseSummary, TaskInfo } from '@eq/contracts';
import { t } from '@eq/i18n';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { useApi } from '../lib/api';
import { useAppContext } from '../lib/context';
import type { NavItem } from '../lib/nav';
import { Avatar, Empty, Item } from './kit';
import { today } from './money';
import { Field, Sheet, Text } from './ui';

const fold = (s: string) => s.toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');

function Results({ screens, close }: { screens: NavItem[]; close: () => void }) {
  const { membership } = useAppContext();
  const org = membership?.organizationId;
  const [text, setText] = useState('');
  const horses = useApi<HorseSummary[]>(membership?.permissions.includes('horses.view') ? `/v1/horses?organizationId=${org}` : '/v1/horses');
  const tasks = useApi<TaskInfo[]>(membership?.permissions.includes('tasks.execute') ? `/v1/orgs/${org}/tasks?date=${today()}` : null);
  const contacts = useApi<Contact[]>(org ? `/v1/orgs/${org}/contacts` : null);
  const q = fold(text.trim());
  const match = (...values: (string | null | undefined)[]) => fold(values.filter(Boolean).join(' ')).includes(q);
  const open = (href: string) => {
    close();
    router.push(href as Href);
  };
  const found = {
    horses: (horses.data ?? []).filter((h) => q && match(h.name, h.breed)).slice(0, 6),
    tasks: (tasks.data ?? []).filter((x) => q && match(x.title, x.horseName)).slice(0, 6),
    contacts: (contacts.data ?? []).filter((c) => q && match(c.name)).slice(0, 6),
    screens: screens.filter((s) => match(t(s.label))).slice(0, q ? 8 : 12),
  };
  const none = q && !Object.values(found).some((list) => list.length);
  return (
    <>
      <Field label={t('search.label')} value={text} onChangeText={setText} autoFocus placeholder={t('search.placeholder')} />
      {none ? <Empty text={t('search.none')} /> : null}
      {found.horses.map((h) => (
        <Item key={h.id} title={h.name} subtitle={h.breed} left={<Avatar name={h.name} size={28} />} onPress={() => open(`/horses/${h.id}`)} />
      ))}
      {found.tasks.map((x) => (
        <Item key={x.id} icon="checkbox-outline" title={`${x.time} ${x.title}`} subtitle={x.horseName} onPress={() => open('/tasks')} />
      ))}
      {found.contacts.map((c) => (
        <Item key={c.userId} icon="person-outline" title={c.name} onPress={() => open('/messages')} />
      ))}
      {found.screens.length ? <Text variant="overline" muted>{t('search.screens')}</Text> : null}
      {found.screens.map((s) => (
        <Item key={s.href} title={t(s.label)} onPress={() => open(s.href)} />
      ))}
    </>
  );
}

export function SearchSheet({ open, onClose, screens }: { open: boolean; onClose: () => void; screens: NavItem[] }) {
  return (
    <Sheet open={open} title={t('common.search')} onClose={onClose}>
      <Results screens={screens} close={onClose} />
    </Sheet>
  );
}
