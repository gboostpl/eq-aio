// Podgląd demonstracyjny na jednym komputerze: `pnpm demo:local`.
// Prawdziwe API i interfejs, baza PostgreSQL wbudowana (PGlite) – bez Dockera, WSL i poczty.
// Osobne porty i katalog .data/demo, więc nie dotyka innych projektów ani zwykłej bazy deweloperskiej.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = join(root, '.data/demo');
const port = { db: Number(process.env.DEMO_DB_PORT ?? 5543), api: Number(process.env.DEMO_API_PORT ?? 3310), web: Number(process.env.DEMO_WEB_PORT ?? 8310) };
const API = `http://localhost:${port.api}`;
const WEB = `http://localhost:${port.web}`;
const flags = new Set(process.argv.slice(2));

if (flags.has('--reset')) rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const secretFile = join(dir, 'secret');
if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString('hex'), { mode: 0o600 });

// Wartości ustawione tutaj mają pierwszeństwo przed plikiem .env.
const env = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port.db}/postgres?sslmode=disable`,
  API_HOST: '127.0.0.1',
  API_PORT: String(port.api),
  API_URL: API,
  WEB_ORIGINS: WEB,
  WEB_ORIGIN: WEB,
  BETTER_AUTH_SECRET: readFileSync(secretFile, 'utf8'),
  FILES_DIR: join(dir, 'files'),
  SMTP_HOST: '',
  MAIL_DEV_INBOX_URL: '',
  NO_MAIL: '1',
  PUSH_ENABLED: 'false',
  ANTHROPIC_API_KEY: '',
  STRIPE_SECRET_KEY: '',
  EXPO_PUBLIC_API_URL: API,
  EXPO_PUBLIC_DEMO: '1',
};

const children = [];
function run(command, args, options = {}) {
  const child = spawn(command, args, { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32', ...options });
  children.push(child);
  return child;
}
const done = (child, name) =>
  new Promise((ok, fail) => {
    child.on('error', fail);
    child.on('exit', (code) => (code === 0 ? ok() : fail(new Error(`${name}: kod ${code}`))));
  });
const free = (p) =>
  new Promise((ok, fail) => {
    const probe = createServer().once('error', () => fail(new Error(`Port ${p} jest zajęty – ustaw inny przez DEMO_DB_PORT / DEMO_API_PORT / DEMO_WEB_PORT.`)));
    probe.listen(p, '127.0.0.1', () => probe.close(ok));
  });

for (const p of Object.values(port)) await free(p);

const pg = await PGlite.create(join(dir, 'pg'));
const socket = new PGLiteSocketServer({ db: pg, port: port.db, host: '127.0.0.1', maxConnections: 30 });
await socket.start();

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  await socket.stop().catch(() => {});
  await pg.close().catch(() => {});
  process.exit(code);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

try {
  console.log('▸ Baza i migracje');
  await done(run('pnpm', ['exec', 'prisma', 'generate']), 'prisma generate');
  await done(run('pnpm', ['exec', 'prisma', 'migrate', 'deploy']), 'prisma migrate');

  if (!flags.has('--skip-build') || !existsSync(join(dir, 'web/index.html'))) {
    console.log('▸ Budowanie interfejsu (ok. minuty)');
    await done(run('pnpm', ['--filter', '@eq/app', 'exec', 'expo', 'export', '--platform', 'web', '--clear', '--output-dir', join(dir, 'web')]), 'expo export');
  }

  console.log('▸ API');
  const api = run('pnpm', ['--filter', '@eq/api', 'exec', 'tsx', 'src/server.ts']);
  api.on('exit', (code) => void stop(code ?? 1));
  for (let i = 0; ; i++) {
    if (await fetch(`${API}/health`).then((r) => r.ok, () => false)) break;
    if (i > 150) throw new Error('API nie wystartowało');
    await new Promise((r) => setTimeout(r, 200));
  }

  console.log('▸ Dane demonstracyjne');
  env.API_URL = API;
  await done(run('node', ['scripts/demo-seed.mjs']), 'demo-seed');

  const webRoot = resolve(dir, 'web');
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
  createServer((req, res) => {
    let file = join(webRoot, normalize(decodeURIComponent(new URL(req.url, WEB).pathname)));
    if (!file.startsWith(webRoot) || !existsSync(file) || statSync(file).isDirectory()) file = join(webRoot, 'index.html');
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(readFileSync(file));
  }).listen(port.web, '127.0.0.1', () => {
    console.log(`\n  Podgląd: ${WEB}\n  Rolę przełączysz znacznikiem „Demo” w górnym pasku. Zatrzymanie: Ctrl+C.\n`);
  });
} catch (error) {
  console.error(error.message);
  await stop(1);
}
