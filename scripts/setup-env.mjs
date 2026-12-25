import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

if (existsSync('.env')) {
  console.log('.env już istnieje – bez zmian');
} else {
  const secret = randomBytes(32).toString('base64url');
  const env = readFileSync('.env.example', 'utf8').replace(
    'BETTER_AUTH_SECRET=',
    `BETTER_AUTH_SECRET=${secret}`,
  );
  writeFileSync('.env', env, { mode: 0o600 });
  console.log('Utworzono .env z losowym sekretem');
}
