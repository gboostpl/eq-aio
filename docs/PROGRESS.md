# EQ-AIO — postęp implementacji

- Etapy ukończone: **2/15**
- Ostatni etap: **E02 / P02 — Horse Core, organizacje i uprawnienia** (w E02 zostało 0 promptów)
- Etapy do końca: **13**

## E02 — co działa

- Jedno konto, wiele kontekstów: ośrodki z lokalizacjami, rolami i uprawnieniami; przełącznik kontekstu i menu zależne od uprawnień.
- Dołączanie kodem ośrodka (akceptacja), zaproszenia e-mail z wygaśnięciem (14 dni), usuwanie członków, historia zmian.
- Centralny profil konia (jeden `Horse.id`): dane, zdjęcie, identyfikatory, właściciele/współwłaściciele/dzierżawcy/opiekunowie/jeźdźcy, dokumenty, oś czasu, historia pobytów, profil roboczy ośrodka.
- Udostępnianie po kategoriach (odczyt/zapis), dostęp czasowy, odwołanie. Cały ACL w `apps/api/src/lib/access.ts`.
- Prywatne pliki z podpisanym adresem (60 s), uprawnienie sprawdzane ponownie przy pobraniu.
- Onboarding, Moje konie, profil, ośrodki, członkowie, zaproszenia, dokumenty, historia; eksport własnych danych (JSON).

### Kontrole E02 (25.12.2026)

| Komenda | Wynik |
|---|---|
| `prisma migrate` (`horse_core`) | OK |
| `pnpm typecheck` | OK |
| `node scripts/smoke-e02.mjs` | 9/9 (dołączenie, zakres, odwołanie, izolacja osób i ośrodków, linki do plików, CSRF) |
| Przeglądarka 1280 px / 390 px | onboarding → ośrodek → koń → dokument → wpis → wniosek → przyjęcie → odwołanie: OK |

### Ograniczenia E02

- Pliki na dysku serwera (`FILES_DIR`), nie S3 — adapter S3 w E14.
- Wybór zdjęcia i aparat na Android/iOS niesprawdzone (brak dev builda).
- Brak przenoszenia własności jednym krokiem: nowy właściciel przez zaproszenie, stary usuwa się sam.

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

## Niesprawdzone / blokery (E01)

- **Brak native dev build i testu na urządzeniu** — wymaga konta Expo (iOS: także Apple Developer). Kroki w README.
- `expo install --check` tylko offline (`api.expo.dev` niedostępne w środowisku).
- Produkcyjny dostawca SMTP i domena: przed E14.
- Błąd wysyłki po udanym sprawdzeniu SMTP trafia tylko do logu; trwała kolejka z ponowieniami (worker) w E03. Rate limit w pamięci procesu (jedna instancja).

## Decyzje właściciela

- Repozytorium jest publiczne — zalecana zmiana na prywatne.
- Potwierdzić identyfikator `com.gboost.eqaio` przed rejestracją sklepową.

## Commit

Kod E01: `50d32b7`
