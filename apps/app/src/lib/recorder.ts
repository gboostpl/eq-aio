// Rejestrator jazdy: punkty najpierw na urządzeniu, potem w paczkach na serwer.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type GpsPoint } from '@eq/contracts';
import * as Location from 'expo-location';
import { useSyncExternalStore } from 'react';
import { api } from './api';

export type Draft = {
  id: string;
  userId: string;
  horseId: string | null;
  pairId: string | null;
  planId: string | null;
  type: string;
  goal: string | null;
  startedAt: number;
  segment: number;
  seq: number;
  /** Czas aktywny z zamkniętych odcinków (bez pauz). */
  activeMs: number;
  resumedAt: number | null;
  endedAt: number | null;
  points: GpsPoint[];
  /** Ile punktów serwer już potwierdził. */
  synced: number;
  created: boolean;
};

export type RecorderState = {
  draft: Draft | null;
  gps: 'off' | 'waiting' | 'ok' | 'denied' | 'error';
  accuracy: number | null;
  speed: number | null;
  syncError: boolean;
  syncedAt: number | null;
};

const KEY = 'eq.ride';
let state: RecorderState = { draft: null, gps: 'off', accuracy: null, speed: null, syncError: false, syncedAt: null };
const listeners = new Set<() => void>();
let watch: Location.LocationSubscription | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let syncing: Promise<boolean> | null = null;

function set(patch: Partial<RecorderState>) {
  state = { ...state, ...patch };
  if ('draft' in patch) void (state.draft ? AsyncStorage.setItem(KEY, JSON.stringify(state.draft)) : AsyncStorage.removeItem(KEY));
  listeners.forEach((l) => l());
}

export const useRecorder = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => state,
  );

/** Po ponownym otwarciu aplikacji: niedokończona jazda wraca jako wstrzymana. */
export async function restore(userId: string) {
  if (state.draft) return;
  const raw = await AsyncStorage.getItem(KEY);
  const draft = raw ? (JSON.parse(raw) as Draft) : null;
  if (!draft || draft.userId !== userId) return;
  const lastSeen = draft.points.at(-1)?.t ?? draft.resumedAt;
  set({ draft: { ...draft, activeMs: draft.activeMs + (draft.resumedAt && lastSeen ? Math.max(0, lastSeen - draft.resumedAt) : 0), resumedAt: null } });
}

export const activeSeconds = (d: Draft, now = Date.now()) => Math.round((d.activeMs + (d.resumedAt ? now - d.resumedAt : 0)) / 1000);

async function listen() {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return set({ gps: 'denied' });
  set({ gps: 'waiting' });
  try {
    // Co ok. 3 s i 5 m: wystarcza do śladu, oszczędza baterię.
    watch = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 5 },
      ({ coords, timestamp }) => {
        const d = state.draft;
        if (!d?.resumedAt) return;
        const point: GpsPoint = {
          seq: d.seq,
          segment: d.segment,
          t: Math.round(timestamp),
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy,
          altitude: coords.altitude,
          altitudeAccuracy: coords.altitudeAccuracy,
          speed: coords.speed !== null && coords.speed >= 0 ? coords.speed : null,
        };
        set({ draft: { ...d, seq: d.seq + 1, points: [...d.points, point] }, gps: 'ok', accuracy: coords.accuracy, speed: point.speed });
      },
      () => set({ gps: 'error' }),
    );
  } catch {
    set({ gps: 'error' });
  }
}

function silence() {
  watch?.remove();
  watch = null;
}

export async function start(input: Pick<Draft, 'userId' | 'horseId' | 'pairId' | 'planId' | 'type' | 'goal'>) {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return set({ gps: 'denied' });
  const now = Date.now();
  set({ draft: { ...input, id: uuid(), startedAt: now, segment: 0, seq: 0, activeMs: 0, resumedAt: now, endedAt: null, points: [], synced: 0, created: false }, syncedAt: null });
  timer ??= setInterval(() => void sync(), 15_000);
  await listen();
  void sync();
}

export function pause() {
  const d = state.draft;
  if (!d?.resumedAt) return;
  silence();
  set({ draft: { ...d, activeMs: d.activeMs + Date.now() - d.resumedAt, resumedAt: null }, gps: 'off', speed: null });
}

export async function resume() {
  const d = state.draft;
  if (!d || d.resumedAt || d.endedAt) return;
  set({ draft: { ...d, segment: d.segment + 1, resumedAt: Date.now() } });
  timer ??= setInterval(() => void sync(), 15_000);
  await listen();
}

/** Zwraca true, gdy wszystko jest na serwerze. */
export function sync(): Promise<boolean> {
  syncing ??= (async () => {
    const d = state.draft;
    if (!d) return true;
    try {
      if (!d.created) {
        const { userId: _, segment: _s, seq: _q, activeMs: _a, resumedAt: _r, endedAt: _e, points: _p, synced: _y, created: _c, ...ride } = d;
        await api('POST', '/v1/rides', ride);
        set({ draft: { ...state.draft!, created: true } });
      }
      for (;;) {
        const current = state.draft!;
        const batch = current.points.slice(current.synced, current.synced + 500);
        if (!batch.length) break;
        await api('POST', `/v1/rides/${current.id}/points`, { points: batch });
        set({ draft: { ...state.draft!, synced: current.synced + batch.length } });
      }
      set({ syncError: false, syncedAt: Date.now() });
      return true;
    } catch {
      set({ syncError: true });
      return false;
    }
  })().finally(() => (syncing = null));
  return syncing;
}

/** Kończy nagranie i wysyła je; bez sieci jazda zostaje na urządzeniu do ponowienia. */
export async function finish() {
  const d = state.draft;
  if (!d) return null;
  if (!d.endedAt) {
    silence();
    set({ draft: { ...d, activeMs: d.activeMs + (d.resumedAt ? Date.now() - d.resumedAt : 0), resumedAt: null, endedAt: Date.now() }, gps: 'off', speed: null });
  }
  await syncing;
  if (!(await sync())) return null;
  const done = state.draft!;
  try {
    await api('POST', `/v1/rides/${done.id}/finish`, { endedAt: done.endedAt, totalSeconds: activeSeconds(done) });
  } catch {
    set({ syncError: true });
    return null;
  }
  discard();
  return done.id;
}

/** Usuwa tylko kopię na urządzeniu. */
export function discard() {
  silence();
  if (timer) clearInterval(timer);
  timer = null;
  set({ draft: null, gps: 'off', speed: null, accuracy: null, syncError: false });
}

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
