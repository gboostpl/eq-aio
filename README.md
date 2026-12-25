# EQ-AIO

Modułowy system operacyjny branży jeździeckiej. Android, iOS i web (Expo) + API (Fastify, Prisma, PostgreSQL, Better Auth).

Dokumenty: [PRD](docs/product/PRD.pdf) · [plan i prompty E01–E15](docs/IMPLEMENTATION_PLAN.md) · [postęp](docs/PROGRESS.md)

## Uruchomienie dev

Wymagane: Node 22.13+, pnpm 10 (`corepack enable`), Docker z Compose.

```bash
pnpm bootstrap
```

```bash
pnpm dev
```

- Web: http://localhost:8081
- API: http://localhost:3000 (`/health`)
- Lokalna skrzynka e-mail (Mailpit): http://localhost:8025 – tu trafiają linki weryfikacji i resetu

`pnpm bootstrap` tworzy `.env` z losowym sekretem, instaluje zależności, uruchamia Postgres (port 5433) i Mailpit, generuje klienta Prisma i wykonuje migracje. Zmienne opisuje [.env.example](.env.example).

## Komendy

| Komenda | Co robi |
|---|---|
| `pnpm typecheck` | TypeScript we wszystkich pakietach |
| `pnpm build` | bundle API (`apps/api/dist`) i eksport web (`apps/app/dist`) |
| `pnpm dev:worker` | worker: e-maile, zadania dnia, eskalacje, przypomnienia (`pnpm dev` uruchamia go razem z API) |
| `pnpm smoke` | smoke etapów na działającym `pnpm dev:api` i Mailpit (konta testowe w bazie dev) |
| `pnpm db:migrate:dev` | nowa migracja po zmianie `prisma/schema.prisma` |
| `pnpm db:migrate` | zastosowanie migracji |
| `pnpm infra:down` | zatrzymanie Postgresa i Mailpit (dane zostają) |

## Native (dev build, nie Expo Go)

Build powstaje w chmurze EAS – Mac nie jest potrzebny. Potrzebne konto Expo; dla iPhone'a także płatne Apple Developer Program.

```bash
cd apps/app
npx eas-cli login
```

```bash
npx eas-cli init
```

`init` wyświetli identyfikator projektu; dopisz go w `app.config.ts` jako `extra: { eas: { projectId: '…' } }`.

```bash
npx eas-cli build --profile development --platform android
```

Dla iOS najpierw zarejestruj telefon (`npx eas-cli device:create`), potem `--platform ios`.

Po instalacji builda: telefon i komputer w tej samej sieci, w `.env` ustaw `API_URL=http://<IP-komputera>:3000` (dla linków z e-maili), a w `apps/app/.env` `EXPO_PUBLIC_API_URL=http://<IP-komputera>:3000`. Uruchom `pnpm dev:api` i `pnpm dev:native`.

Profile `preview` i `production` wymagają zmiennej `EXPO_PUBLIC_API_URL` (HTTPS) w środowiskach EAS – serwer powstanie w E14.

`com.gboost.eqaio` to identyfikator roboczy – potwierdź go przed rejestracją w sklepach.

## Układ

```text
apps/app          Expo Router (web, Android, iOS)
apps/api          Fastify, /v1
packages/contracts, ui, i18n
prisma/           schemat i migracje
```
