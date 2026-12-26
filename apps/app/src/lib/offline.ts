import { useSyncExternalStore } from 'react';
import { storage } from './storage';

/**
 * Tryb offline: kopia ostatnich danych do pracy w stajni i kolejka potwierdzeń zadań.
 * Rezerwacje, rozliczenia i płatności zawsze wymagają sieci.
 * Kopia i kolejka są przypisane do użytkownika; wylogowanie usuwa kopię.
 */
export type Queued = { id: string; path: string; body: unknown; taskId: string; title: string; at: string; error?: string };

const CACHEABLE = [
  /^\/v1\/me$/,
  /^\/v1\/horses(\?.*)?$/,
  /^\/v1\/horses\/[^/]+$/,
  /^\/v1\/reminders$/,
  /^\/v1\/orgs\/[^/]+\/(tasks|dashboard|members|emergency)(\?.*)?$/,
  /^\/v1\/orgs\/[^/]+\/care\/[^/]+$/,
];
export const cacheable = (path: string) => CACHEABLE.some((p) => p.test(path));

let userId: string | null = null;
let state: { offline: boolean; queue: Queued[] } = { offline: false, queue: [] };
const listeners = new Set<() => void>();
const update = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

export const useOffline = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => state,
  );

export const setOffline = (offline: boolean) => {
  if (state.offline !== offline) update({ offline });
};

const cacheKey = (user: string, path: string) => `c:${user}:${path}`;
const queueKey = (user: string) => `o:${user}`;

export async function cachePut(path: string, data: unknown) {
  if (userId && cacheable(path)) await storage.setItem(cacheKey(userId, path), JSON.stringify(data)).catch(() => {});
}
export async function cacheGet<T>(path: string): Promise<T | null> {
  if (!userId || !cacheable(path)) return null;
  const raw = await storage.getItem(cacheKey(userId, path)).catch(() => null);
  return raw ? (JSON.parse(raw) as T) : null;
}
export async function cacheDrop(path: string) {
  if (userId) await storage.removeItem(cacheKey(userId, path)).catch(() => {});
}

/** Wywoływane przy każdej zmianie sesji: cudza lub nieaktualna kopia znika z urządzenia. */
export async function setOfflineUser(next: string | null) {
  if (next === userId && next !== null) return;
  userId = next;
  update({ queue: [] });
  const keys = await storage.getAllKeys();
  for (const key of keys) {
    if (key.startsWith('c:') && !key.startsWith(`c:${next}:`)) await storage.removeItem(key);
  }
  if (!next) return;
  const raw = await storage.getItem(queueKey(next));
  if (userId === next) update({ queue: raw ? (JSON.parse(raw) as Queued[]) : [] });
}

async function save(queue: Queued[]) {
  update({ queue });
  if (userId) await storage.setItem(queueKey(userId), JSON.stringify(queue));
}
export const enqueue = (item: Omit<Queued, 'id' | 'at'>) =>
  save([...state.queue, { ...item, id: `${Date.now()}-${state.queue.length}`, at: new Date().toISOString() }]);
export const discard = (id: string) => save(state.queue.filter((q) => q.id !== id));

let flushing = false;
/** Wysyła kolejkę po kolei. Konflikt z serwera zostaje widoczny, dopóki użytkownik go nie odrzuci. */
export async function flush(send: (item: Queued) => Promise<'sent' | 'retry' | { error: string }>) {
  if (flushing) return false;
  flushing = true;
  let sent = false;
  try {
    for (const item of state.queue.filter((q) => !q.error)) {
      const owner = userId;
      const result = await send(item);
      if (userId !== owner || result === 'retry') break;
      if (result === 'sent') {
        sent = true;
        await save(state.queue.filter((q) => q.id !== item.id));
      } else {
        await save(state.queue.map((q) => (q.id === item.id ? { ...q, error: result.error } : q)));
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
