import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../env';

// Prywatne pliki poza webrootem, dostęp tylko przez krótko ważne podpisane adresy.
// Adapter S3 (produkcja) dojdzie w E14 – interfejs: save/load.
const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)), env.FILES_DIR);

export async function saveFile(data: Buffer) {
  const key = `${new Date().getUTCFullYear()}/${randomBytes(24).toString('hex')}`;
  const path = resolve(root, key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data, { mode: 0o600 });
  return key;
}

export const loadFile = (key: string) => readFile(resolve(root, key));

const sign = (payload: string) =>
  createHmac('sha256', env.BETTER_AUTH_SECRET).update(`file:${payload}`).digest('base64url');

export function signToken(data: object, seconds = 60) {
  const payload = Buffer.from(
    JSON.stringify({ ...data, exp: Date.now() + seconds * 1000 }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyToken<T>(token: string): T | null {
  const [payload = '', signature = ''] = token.split('.');
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as T & { exp: number };
  return data.exp > Date.now() ? data : null;
}

/** Typ na podstawie zawartości, nie deklaracji klienta. */
export function sniffMime(data: Buffer): string | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  if (data.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  if (data.toString('latin1', 4, 8) === 'ftyp') {
    const brand = data.toString('latin1', 8, 12);
    if (brand === 'qt  ') return 'video/quicktime';
    if (/^(isom|iso2|mp41|mp42|avc1|M4V |3gp)/.test(brand)) return 'video/mp4';
  }
  return null;
}
