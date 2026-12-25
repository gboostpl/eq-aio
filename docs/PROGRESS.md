# EQ-AIO — postęp implementacji

- Etapy ukończone: **1/15**
- Ostatni etap: **E01 / P01 — fundament i uruchomienie** (w E01 zostało 0 promptów)
- Etapy do końca: **14**
- Następny: E02 / P02 — nie rozpoczęty, czeka na polecenie.

## E01 — co działa

- Monorepo pnpm: Expo Router (web/Android/iOS), Fastify `/v1`, PostgreSQL + Prisma (migracja `init_identity`), Better Auth z pluginem Expo.
- Rejestracja, weryfikacja e-mail, logowanie, wylogowanie, reset i zmiana hasła, wylogowanie pozostałych urządzeń.
- Sesja: web w ciasteczku HttpOnly, native w SecureStore. CORS, kontrola Origin, rate limit.
- E-mail przez SMTP (dev: Mailpit). Niedostępny SMTP → błąd 503 zamiast fałszywego potwierdzenia. Bez `SMTP_HOST` (tylko dev) weryfikacja i reset są wyłączone.
- Start z danymi z API, profil, ustawienia (motyw, hasło, sesje), shell desktop/mobile, PL przez i18n, `/health`.
- Konfiguracja EAS development/preview/production.

## Rzeczywiste kontrole (25.12.2026)

| Komenda | Wynik |
|---|---|
| `pnpm typecheck` | OK (5 pakietów) |
| `pnpm build` | OK (bundle API, eksport web) |
| `expo export --platform android --platform ios` | oba bundle JS powstały (to nie są binaria) |
| `prisma migrate` na Postgres 17 (Compose) | OK |
| `pnpm smoke` | 7/7 |
| Przeglądarka (Chromium, 1280 px i 390 px) | rejestracja → weryfikacja → profil → logout → błędne hasło → login → reset: OK |
| Żądania jak z aplikacji native (curl, `expo-origin`) | rejestracja, deep link `eqaio://`, login, `/v1/me`, logout: OK |

## Niesprawdzone / blokery

- **Brak native dev build i testu na urządzeniu** — wymaga konta Expo (iOS: także Apple Developer). Kroki w README.
- `expo install --check` tylko offline (`api.expo.dev` niedostępne w środowisku).
- Produkcyjny dostawca SMTP i domena: przed E14.
- Błąd wysyłki po udanym sprawdzeniu SMTP trafia tylko do logu; trwała kolejka z ponowieniami (worker) w E03. Rate limit w pamięci procesu (jedna instancja).

## Decyzje właściciela

- Repozytorium jest publiczne — zalecana zmiana na prywatne.
- Potwierdzić identyfikator `com.gboost.eqaio` przed rejestracją sklepową.

## Commit

Kod E01: `50d32b7`
