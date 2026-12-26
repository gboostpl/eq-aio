import { z } from 'zod';
import { zDateTime, zId, zOptInt, zOptText, zText } from './common';
import { sessionTypes } from './pro';

export type GpsPoint = {
  /** Numer kolejny w obrębie jazdy – klucz idempotencji. */
  seq: number;
  /** Odcinek; rośnie po każdej pauzie. */
  segment: number;
  /** Czas z odbiornika (ms). */
  t: number;
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  altitudeAccuracy: number | null;
  speed: number | null;
};

const MAX_ACCURACY_M = 40;
const MAX_SPEED_MS = 20; // ~72 km/h: powyżej to błąd odczytu, nie jazda
const MOVING_MS = 0.5;
const STOP_AFTER_MS = 60_000;

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Odrzuca niedokładne odczyty, skoki pozycji i drżenie w miejscu. */
export function cleanTrack(points: GpsPoint[]) {
  const out: GpsPoint[] = [];
  let last: GpsPoint | undefined;
  for (const p of [...points].sort((a, b) => a.seq - b.seq)) {
    if (p.accuracy !== null && p.accuracy > MAX_ACCURACY_M) continue;
    if (last && last.segment === p.segment) {
      const dt = (p.t - last.t) / 1000;
      if (dt <= 0) continue;
      const d = metres(last, p);
      if (d / dt > MAX_SPEED_MS) continue;
      // Drżenie: przesunięcie mniejsze niż niepewność odczytu.
      if (d < Math.max(3, (p.accuracy ?? 0) / 2)) continue;
    }
    out.push(p);
    last = p;
  }
  return out;
}

/** Statystyki z oczyszczonego śladu. Przewyższenie jest szacunkiem z wysokości GPS. */
export function trackStats(points: GpsPoint[]) {
  const track = cleanTrack(points);
  let distance = 0;
  let movingMs = 0;
  let max = 0;
  let stops = 0;
  let ascent = 0;
  let base: number | null = null;
  let altitudes = 0;
  for (let i = 0; i < track.length; i++) {
    const p = track[i]!;
    const prev = track[i - 1];
    if (prev && prev.segment === p.segment) {
      const dt = p.t - prev.t;
      const d = metres(prev, p);
      distance += d;
      if (dt > STOP_AFTER_MS && d / (dt / 1000) < MOVING_MS) stops++;
      else if (d / (dt / 1000) >= MOVING_MS) {
        movingMs += dt;
        max = Math.max(max, p.speed !== null && p.speed >= 0 && p.speed <= MAX_SPEED_MS ? p.speed : d / (dt / 1000));
      }
    }
    if (p.altitude !== null && p.altitudeAccuracy !== null && p.altitudeAccuracy <= 15) {
      altitudes++;
      if (base === null || p.altitude < base) base = p.altitude;
      else if (p.altitude - base >= 5) {
        ascent += p.altitude - base;
        base = p.altitude;
      }
    }
  }
  return {
    distanceM: Math.round(distance),
    movingSeconds: Math.round(movingMs / 1000),
    avgSpeedKmh: movingMs ? Math.round((distance / (movingMs / 1000)) * 36) / 10 : 0,
    maxSpeedKmh: Math.round(max * 36) / 10,
    stops,
    ascentM: altitudes > 10 ? Math.round(ascent) : null,
  };
}

const xml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

export function toGpx(name: string, points: GpsPoint[]) {
  const segments = new Map<number, GpsPoint[]>();
  for (const p of points) segments.set(p.segment, [...(segments.get(p.segment) ?? []), p]);
  const body = [...segments.values()]
    .map((s) => `<trkseg>${s.map((p) => `<trkpt lat="${p.lat}" lon="${p.lng}">${p.altitude === null ? '' : `<ele>${p.altitude.toFixed(1)}</ele>`}<time>${new Date(p.t).toISOString()}</time></trkpt>`).join('')}</trkseg>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="EQ-AIO" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${xml(name)}</name>${body}</trk></gpx>\n`;
}

const zNum = z.number().finite();
export const pointSchema = z.object({
  seq: z.number().int().min(0),
  segment: z.number().int().min(0),
  t: z.number().int().positive(),
  lat: zNum.min(-90).max(90),
  lng: zNum.min(-180).max(180),
  accuracy: zNum.nullable(),
  altitude: zNum.nullable(),
  altitudeAccuracy: zNum.nullable(),
  speed: zNum.nullable(),
});
const zRef = z.string().nullish().transform((v) => v || null);
export const startRideSchema = z.object({
  id: z.uuid(),
  horseId: zRef,
  pairId: zRef,
  type: z.enum(sessionTypes),
  goal: zOptText(200),
  planId: zRef,
  startedAt: z.number().int().positive(),
});
export const pointsSchema = z.object({ points: z.array(pointSchema).max(1000) });
export const finishRideSchema = z.object({ endedAt: z.number().int().positive(), totalSeconds: z.number().int().min(0).max(172_800) });
export const saveRideSchema = z.object({
  note: zOptText(2000),
  intensity: zOptInt(1, 5),
  sessionId: zRef,
  pairId: zRef,
  shareWithTrainer: z.boolean().default(false),
});
export const emergencyContactSchema = z.object({
  name: zText(100),
  phone: zOptText(30),
  email: z.union([z.email('validation.email'), z.literal('')]).nullish().transform((v) => v || null),
});
export const ridePlanSchema = z.object({
  horseId: zRef,
  participants: zOptText(300),
  startPlace: zText(200),
  route: zOptText(2000),
  routeId: zRef,
  departAt: zDateTime,
  returnAt: zDateTime,
  contactId: zRef,
  sharedWith: z.array(zId).default([]),
});
export const liveShareSchema = z.object({
  rideId: z.uuid(),
  recipients: z.array(zId).default([]),
  hours: z.number().int().min(1).max(12).default(4),
});
export const favouriteSchema = z.object({ rideId: z.uuid(), name: zText(100) });
export const rideSettingsSchema = z.object({ retentionDays: zOptInt(1, 3650) });
