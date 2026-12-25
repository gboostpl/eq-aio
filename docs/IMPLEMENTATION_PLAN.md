# EQ-AIO — plan implementacji z Claude Code

**Repozytorium:** `gboostpl/eq-aio`  
**Status:** start od nowego projektu (na dostarczonym screenie repozytorium jest puste i publiczne; stan rzeczywisty do sprawdzenia przy rozpoczęciu).  
**Plan:** 15 etapów, 15 głównych promptów. Pierwsze płatne/prywatne wdrożenie pilotażowe po E06, wydanie sklepowe po E15.  
**Źródło produktu:** dostarczony PRD „Equestrian_AIO_Strategia_i_specyfikacja.pdf”, 41 stron, 25.12.2026. Ten plik jest wykonawczym uszczegółowieniem, nie zastępuje wymagań PRD.  
**Zakres 1.0:** wszystkie M00–M19 w użytecznej wersji; brak diet, diagnostyki, automatycznego leczenia, zaawansowanej analizy biomechanicznej z wideo i niepotwierdzonych integracji z rejestrami. Nie budujemy własnego silnika księgowego/infrastruktury płatniczej.

## 1. Decyzje techniczne

- Jeden produkt, trzy platformy: Android, iOS i web. Universal React Native + Expo Router + TypeScript + React Native Web. Bez WebView całej strony. Native build przez EAS (iOS na zdalnym runnerze macOS, Android AAB), web eksport produkcyjny. Na komputerze układ desktop z tabelami, sidebarami, skrótami, wieloma kolumnami; na telefonie bottom nav, duże cele, szybki zapis, kamera, native push i prosty offline. Jeden backend i wspólne modele; komponenty platformowe tylko gdzie potrzebne. Nie budujemy Next.js jako drugiej aplikacji na początku.
- Backend: Node LTS, TypeScript, Fastify jako modularny monolit, Prisma ORM + PostgreSQL. Oficjalnie wspierane wersje kompatybilne z Expo SDK, przypięty lockfile i wersja Node. Kod domenowy według feature modules, nie mikroserwisy. API REST z walidacją Zod i wspólnymi DTO, wersja /v1. Transakcje bazodanowe, istotne constraints; pieniądze w najmniejszych jednostkach waluty (grosze), czas w UTC + strefa obiektu.
- Auth: Better Auth z oficjalnym Expo pluginem (sprawdź aktualne wymagania integracji z Fastify i Prisma). Klient native z SecureStore, web z bezpieczną sesją/cookie, ochrona CSRF i CORS zgodnie z biblioteką. Login e-mail, hasło, potwierdzenie adresu i reset; nie implementować własnej kryptografii. Nie dodawać social login, dopóki rzeczywiście potrzebny. Rotacja sesji, rate limit, unieważnienie po zmianie uprawnień, dostęp po rolach i relacjach.
- Frontend: Expo Router; TanStack Query, komponenty RN, React Hook Form + Zod. Design tokens dla spacing, typografii, kolorów, stanów, responsywnych breakpointów; oryginalny, naturalny styl EQ-AIO. Osobna web/mobilna nawigacja, motyw jasny/ciemny. Interfejs PL, wszystkie teksty przez prosty i18n (EN gotowe na później); dynamiczne menu zależne od scope i entitlement.
- Storage: lokalny emulator S3 w dev (np. MinIO) i magazyn S3-compatible z prywatnymi obiektami, krótkimi signed URL i autoryzacją. Produkcyjnie preferowany zewnętrzny storage w odpowiednim regionie UE. Baza dokumentów nie jest publicznym folderem.
- Worker: prosty osobny proces TS w tym samym repo, trwałe zadania/outbox w Postgres; wystarczająca kolejka na start, retry/backoff, idempotencja, dead letter, monitoring. Nie dodawać Redis/Elastic/Kubernetes, dopóki nie ma potrzeby. Powiadomienia z worker; awarie bez utraty zadań.
- AI: wspólna bramka serwerowa do wybranego modelu (klasa economical dla OCR/ekstrakcji, mocniejszy tylko gdy potrzebny), jawny budżet, cache, dane minimalne, narzędzia z ACL. Nie wpisywać kluczy w aplikacji mobilnej ani repo. Żadnej autonomicznej decyzji medycznej czy finansowej. Text/OCR do szkicu, zapis po potwierdzeniu.
- Offline native: SQLite + kolejka idempotentnych operacji, cache tylko minimum danych dla pracy. Dane wrażliwe szyfrowane/ograniczone albo niedostępne offline; klucz w SecureStore, nie przechowywać tam całych kartotek. Wyczyszczenie cache po wylogowaniu; widoczna wersja instrukcji i ostatnia synchronizacja. Offline nie wolno potwierdzić rezerwacji, płatności ani zleconego leczenia przy nieaktualnych instrukcjach; rozwiązywanie konfliktów jawne. Web: proste cache i komunikat o sieci, bez wymogu pełnej offline synchronizacji na start.
- Native: expo-notifications (APNs/FCM), camera/image/document picker, audio recording dla notatek, deep links, w razie E10 jawna zgoda i location permissions. Od E01 dev build, nie polegać na Expo Go (zwłaszcza push). EAS profile development, preview, production. Źródła i metryki lokalne, wersjonowanie API i kompatybilność aktualizacji.
- VPS: Docker Compose, reverse proxy Caddy lub istniejące autoryzowane proxy, HTTPS, Postgres i worker w sieci prywatnej, web statyczny, API pod domeną, backup poza VPS, monitoring /health. Osobna instancja lub wyizolowany stack; nie zakładać, że istniejący VPS ma Docker/zasoby. Audyt tylko odczyt przed wdrożeniem, nie naruszać innych projektów.

### Struktura repozytorium

```text
eq-aio/
  apps/
    app/                  # Expo Router — Android, iOS, web
    api/                  # Fastify, moduły domenowe
    worker/               # outbox, e-mail, AI, eksporty
  packages/
    contracts/            # DTO, schema, typy API
    domain/               # wspólne reguły i modele biznesowe
    ui/                   # tokeny, komponenty współdzielone
    i18n/
    config/
  prisma/                 # jedna baza + migracje
  infra/                  # Docker, reverse proxy, deploy, backup
  docs/
    product/PRD.pdf       # oryginał wymagań
    IMPLEMENTATION_PLAN.md
    PROGRESS.md            # jeden aktualny licznik etapów
    RELEASE.md
  AGENTS.md
  CLAUDE.md
  README.md
  compose.yaml
  .env.example             # bez wartości rzeczywistych
  pnpm-workspace.yaml
  pnpm-lock.yaml
```

Nie mnożyć plików tylko dla tej struktury: tworzyć wtedy, gdy są potrzebne. Kod może mieć prostszy układ, ale nie może łamać granic odpowiedzialności.

## 2. Zasady pracy dla Claude Code

**Model:** Claude Sonnet (najnowsza dostępna stabilna wersja w Claude Code) dla wszystkich standardowych etapów. Opus wyłącznie na trudny, faktycznie nierozwiązany błąd architektury/ACL/płatności lub publikacji, nie domyślnie. Nie rób długich analiz przed każdym zadaniem. Oszczędzaj kontekst: czytaj PRD i plan, potem tylko związane pliki oraz aktualny PROGRESS.md.

1. Jeden prompt = jeden etap, jeden działający przyrost, jeden commit lub logiczna grupa commitów. Jeden odbiór etapu. Nie twórz odrębnych etapów „audyt na wszelki wypadek”. Przy dużym zakresie działaj porcjami wewnątrz tego samego etapu, zapisuj checkpointy w PROGRESS.md i nie przerywaj bez konkretnego blokera.
2. Pracuj w istniejącym repozytorium. Przed zmianami krótko sprawdź branch i status; nie usuwaj istniejących zmian. Jeśli repo puste, inicjalizuj. Jeżeli publiczne, rekomendacja dla Adama: zmień na private przed umieszczeniem produktu i dokumentów. Nie zmieniaj widoczności samodzielnie ani nie publikuj sekretów. Lokalny commit; push tylko do uzgodnionego, autoryzowanego repo i gałęzi, bez przymusowego nadpisywania.
3. Kodowanie funkcji przed dokumentacją. Maksymalnie krótkie README z uruchomieniem, migracją i zmiennymi; brak generatora raportów, zbędnych abstrakcji, kilkudziesięciu testów jednostkowych lub wielu warstw naraz. Nie generuj fikcyjnych danych jako produkcyjnych wyników. Seed demonstracyjny odrębny od prod; UI pokazuje rzeczywiste API i bazę.
4. Na koniec etapu uruchom raz typecheck/build odpowiednich modułów, migrację na dev i jedną ścieżkę smoke z tabeli. Dodatkowe automatyczne testy tylko krytyczne: izolacja tenantów i konia, idempotencja wykonania/rozliczenia, równoczesna rezerwacja, pieniądze, weryfikacja uprawnień/zakupu, synchronizacja, backup/restore. Nie omijaj błędów wykonania, nie usuwaj testów, aby uzyskać zielony wynik. Pełny odbiór urządzeń dopiero E13/E15.
5. Każda widoczna funkcja działa od UI do API do bazy. Nie zostawiaj przycisków bez akcji, fałszywych integracji, ekranów z lorem ipsum czy danych „wymyślonych”. Nieukończony moduł ukryj flagą, nie reklamuj jako ukończonego.
6. Zawsze centralny Horse ID, Organization/Location, Membership, HorseRelationship/Stay, SharingGrant. ACL server-side na każdym odczycie/zapisie, pobieraniu pliku i odczycie AI; scope nie wynika z wyboru samego klienta. Role są kontekstowe. Entitlement może włączyć funkcję, nigdy rozszerzyć danych. Osobne prywatne i organizacyjne rekordy, kontrolowane udostępnienie, revocation i historia.
7. Dostęp/finanse/zdrowie ważniejsze od szybkości. Wykonanie, koszt i ruchy magazynowe powiązane jednym źródłem, retry nie duplikuje. Ustawienia leków i zakresu opieki wynikają z zatwierdzonych instrukcji człowieka; nie tworzyć diet ani diagnoz.
8. Nie kupuj usług, nie wysyłaj aplikacji do zewnętrznych sklepów ani nie zmieniaj produkcyjnego VPS bez zgody i właściwych uprawnień. Gdy brak konta/sekretu, przygotuj kompletną konfigurację i opisz dokładnie jedną rzecz, którą Adam musi zrobić. Nie używaj znaków potwierdzających wykonanie nieprzeprowadzonych działań.

### Stała końcówka każdego promptu

Zapisz w docs/PROGRESS.md: ukończone możliwości, rzeczywiste komendy/wyniki, pozostałe blokery i SHA. W odpowiedzi maksymalnie 8–12 linijek: co działa, jak uruchomić/sprawdzić, niezbędne decyzje, gotowość do następnego etapu. Nie zaczynaj kolejnego etapu. Licznik: E[n]/15, pozostało 15−n etapów, 0 promptów w bieżącym po akceptacji. Jeśli blokada, licznik nie zmienia statusu na ukończony; pozostał 1 prompt danego etapu.

## 3. Mapa etapów

| Etap | Główny rezultat | Moduły PRD | Minimalny odbiór |
|---|---|---|---|
| E01 | Repo, aplikacja universal, API, auth i dev launch | M00 | Rejestracja i login web; dev build do sprawdzenia na urządzeniu |
| E02 | Horse Core, organizacje, role, zaproszenia i pliki | M00, fundament M10 | Prywatny koń + dołączenie; brak cross-tenant access |
| E03 | Pensjonat, opieka, komunikacja, zdrowie | M01, M02, M10 | Przyjęcie → zadanie → wykonanie → historia właściciela |
| E04 | Kalendarz i rezerwacje obiektów | M04 | Równoczesna rezerwacja ostatniego miejsca daje jeden sukces |
| E05 | Magazyn, infrastruktura, personel | M03, M06, M08 | Przyjęcie siana → wykonanie → ruch → niski stan |
| E06 | Finanse stajni i prywatny budżet | M07, M09, M11 | Usługa → jedna należność → zestawienie → płatność |
| E07 | Szkółka i karnety | M05 | Rezerwacja → obecność → pojedyncze wejście |
| E08 | Treningi, trenerzy i specjaliści | M12, M13, M14 | Trening → historia pary → rozliczenie; wizyta specjalisty |
| E09 | Zawody, transport, hodowla i dzierżawa | M15, M16, M17 | Zawody/wyjazd + wspólne koszty + udostępniony dokument |
| E10 | Bezpieczeństwo jazdy i GPS | M18 | Jawne udostępnianie trasy, stop, widoczny brak połączenia |
| E11 | Głos, OCR, asystent AI, analityka | M19 i rozwinięcie M09 | Dokument/głos → szkic → akceptacja, ACL asystenta |
| E12 | Pakiety, płatności SaaS i admin | Entitlements M00–M19 | Zmiana pakietu, uczestnik bez dopłaty, zweryfikowany zakup |
| E13 | Finalizacja UX, offline, push, prywatność | Wszystkie | Smoke na Android/iOS/web na fizycznych urządzeniach |
| E14 | VPS staging i produkcja | Infra | HTTPS, backup/restore, migracja, realny login/operacja |
| E15 | Google Play i App Store | Release | Build podpisany → test track/TestFlight → złożenie do review |

**Po E06:** można uruchomić ograniczoną wersję pilota na osobnym stagingu, ale nie wymagamy publicznego wydania. E14 zawiera docelowe wdrożenie produkcyjne. Jeżeli potrzebny wczesny podgląd z telefonu poza siecią lokalną, przenieś minimalny staging z E14 wcześniej za zgodą (bez zwiększania zakresu).  
**Po E13:** wszystkie moduły działają w zatwierdzonej wersji lub są jawnie ukryte z listą braków.  
**Po E15:** ukończenie procesu zależy od faktycznej akceptacji sklepów, nie tylko od uploadu; czas review i weryfikacji kont jest zewnętrzny.

## 4. Prompty wykonawcze (15)

Skopiuj plan i PRD do repo zgodnie ze strukturą z pkt 1 lub udostępnij je Claude'owi w sesji. Na każdym etapie podaj właściwy prompt poniżej. Każdy prompt dziedziczy zasady sekcji 1–2. Nie składaj całego planu w jeden agent run.

### E01 / P01 — fundament i uruchomienie

**Stan przed wykonaniem:** 15 etapów do końca, 1 prompt obecnego etapu. Model: Sonnet.

```text
Pracujesz nad eq-aio w gboostpl/eq-aio. To nowy system operacyjny branży jeździeckiej zgodny z docs/product/PRD.pdf i docs/IMPLEMENTATION_PLAN.md (przeczytaj oba; jeśli nie są w repo, poproś o wskazanie załączonych plików). Wykonaj WYŁĄCZNIE E01. Stosuj zasady wspólne planu. Nie zatrzymuj się po scaffoldingu.

Zbuduj pnpm monorepo z uniwersalną aplikacją Expo Router/React Native/TypeScript (Android, iOS, web), modułowym Fastify API, PostgreSQL/Prisma, Better Auth (oficjalna integracja Expo), wspólnymi kontraktami, wspólnymi tokenami UI i podstawowym i18n po polsku. Zdefiniuj app config i roboczy bundle/package ID com.gboost.eqaio (do potwierdzenia przed rejestracją sklepową), profiles EAS development/preview/production, nie wymagaj Maca lokalnie. Dodaj dev Compose, realne health endpoint, migrację i .env.example. Nie instaluj ciężkiego stacku, którego nie używasz.

Zrób kompletny działający pion: rejestracja e-mail/hasło, login, wylogowanie, tryb resetu i weryfikacji e-mail zależny od skonfigurowanego dostawcy (dev dostarczenie lokalnie, brak fałszywych potwierdzeń). Bezpieczne przechowywanie sesji native, web cookies. Po zalogowaniu ekran startowy z prawdziwym stanem użytkownika, responsywny shell desktop i mobile, podstawowy profil/ustawienia, rzeczywiste komunikaty błędów, ładowanie i nawigacja. Oryginalny design EQ-AIO, bez kopiowania UI konkurencji. Przygotuj krótkie README, CLAUDE.md, AGENTS.md i PROGRESS.md. Nie buduj jeszcze modułów domenowych ani fikcyjnych dashboardów.

Uruchom dev na dostępnej infrastrukturze: pnpm install, migracja, web/api, sprawdź jedną rejestrację/login/logout, typecheck i build/check export web. Przygotuj native dev build configuration; jeśli EAS/Apple/Google credentials są niedostępne, zapisz konkretne kroki użytkownika, nie udawaj zbudowanego binarium. Jeśli konta są dostępne, wykonaj dev build zgodnie z uzgodnieniem. Nie uruchamiaj produkcji ani nie wysyłaj do sklepów.

Zakończ lokalnym commitem po kodowaniu. Push tylko do uzgodnionej gałęzi i autoryzowanego repo. Krótko raportuj rzeczywiste wyniki. Licznik: E01/15; jeśli ukończone, pozostaje 14 etapów, 0 promptów E01. Nie zaczynaj E02.
```

### E02 / P02 — Horse Core, uprawnienia i organizacje

```text
Wykonaj E02 zgodnie z planem i PRD. Kontynuuj istniejący kod E01. Zbuduj Organization, Location, Membership, Role, Horse, HorseRelationship, Stay, SharingGrant, dokumenty, zaproszenia z wygaśnięciem i akceptacją oraz oś czasu zdarzeń. Użytkownik może działać prywatnie, jako stajnia, pracownik, trener lub klient różnych organizacji; kontekst nie oznacza prawa do wszystkich koni. Serwerowy ACL z wymaganym scope; test negatywny odczytu i zapisu konia/pliku innego tenanta. Identyfikatory UELN/chip opcjonalne, deduplikacja sugerowana, bez automatycznego merge.

UI: onboarding „mam własnego konia / jeżdżę / prowadzę stajnię / trener”, szybkie dodanie konia, tworzenie organizacji, przełączanie kontekstów, zapraszanie osoby i łączenie istniejącego konia ze stajnią, udostępnienie sekcji i odwołanie dostępu. Rozdziel rekord prywatny od rekordu organizacyjnego. Prywatne pliki z podpisanym dostępem, źródłem, zakresem. Minimalny moduł entitlement-aware menu i audit event. Eksport podstawowych danych. Nie buduj jeszcze pełnego billing.

Smoke: osoba A tworzy konia, stajnia B zaprasza i otrzymuje wyłącznie zatwierdzone dane; odwołanie dostępu działa, osoba C nie widzi danych przez API ani URL pliku. Dodaj tylko kilka testów ACL tam, gdzie jest ryzyko. E02/15 → pozostaje 13 etapów po ukończeniu.
```

### E03 / P03 — pensjonat, opieka, komunikacja, zdrowie

```text
Wykonaj E03. Zbuduj pełny pensjonat: wolne/aktywne boksy, lista oczekujących, pobyt/umowa z wersją, przyjęcie, zmiana boksu, wyjazd i zamknięcie pobytu, dane awaryjne. CarePlanVersion: zatwierdzone instrukcje karmienia, ściółki, derkowania, padokowania, opieki i zabiegów. TaskTemplate/Task/Execution, serie, wyjątki, okna czasu, potwierdzenie wykonania, przypisanie pracownika, statusy i eskalacja. Do medykacji tylko rejestr źródłowych zaleceń i ręczne potwierdzenie; AI/dawki poza zakresem. Dziennik zdrowia, wizyty, szczepienia, kowal, fizjoterapia, dokumenty, terminy i alerty. Portal właściciela widzi tylko właściwe dane.

Wnioski o usługi dodatkowe: klient składa, stajnia zatwierdza, wykonanie tworzy trwałe zdarzenie do przyszłego ledger/magazynu. Komunikacja: ogłoszenia, wątki przy koniu/zadaniu, wiadomości, załączniki, potwierdzenie odczytu ważnych zmian, inbox, zgłoszenie nadużycia, blokowanie niechcianego kontaktu zgodnie z kontekstem i mod/admin obsługujący zgłoszenia. Zachowaj możliwość bezpiecznej komunikacji obowiązkowej stajni. Powiadomienia in-app i e-mail przez worker; status dostawy. Native push do pełnego podpięcia E13. Widoki: „Dzisiaj”, plan boksów, koń, „Moje zadania” z szybkim zapisem, „Mój koń”, wnioski. Nie wprowadzaj cen bez wersji umowy, nie twórz finansowej logiki drugi raz.

Smoke: przyjęcie konia → zatwierdzenie planu opieki → konkretne zadanie pracownika → zapis wykonania (retry nie duplikuje) → właściciel widzi udostępnioną historię. E03/15 → 12 etapów.
```

### E04 / P04 — kalendarz i silnik rezerwacji

```text
Wykonaj E04. Jeden silnik Resource/ResourcePolicy/Availability/Block/Booking/Allocation. Hala, plac, lonżownik, myjka, karuzela, boks gościnny, trener, koń i inne zasoby, niezależnie od modułu. Dostępność, pojemność, współdzielona/wyłączna rezerwacja, typ zajęć, bufory, cykle, opłata (źródło dla E06), blackout, lista rezerwowa z holdem. Rezerwacja transakcyjna wszystkich zasobów, bez kolizji; kontrola pojemności pod lockiem i idempotencja. Tworzenie/rezygnacja/zmiana/no-show/realizacja. Dzienny, tygodniowy i listowy kalendarz, filtry; UI mobile szybki slot, desktop grafik. Uwzględnij zdrowotne blokady konia; nie ujawniaj przyczyny niedostępności osobom bez prawa. Eksport iCal oraz powiadomienia. Offline nie potwierdza dostępności.

Smoke + jeden test równoległy: dwa żądania o ostatni slot, jeden sukces, brak podwójnego wpisu/opłaty; anulowanie zwalnia wszystkie zasoby. E04/15 → 11 etapów.
```

### E05 / P05 — magazyn, pastwiska, infrastruktura i pracownicy

```text
Wykonaj E05. Magazyn: SKU, jednostki/przeliczniki, partie, dostawcy, stan, rezerwacja, lokalizacja, własność stajni lub klienta. Append-only ruchy przyjęcie/wydanie/transfer/strata/korekta; połączenie z wykonaniem zadania, rzeczywiste vs planowane zużycie; odrębna blokada partii, zamówienie, przyjęcie dostawy, cena/kg, progi i deterministyczna prognoza dni zapasu i terminu zamówienia. Rejestr siana, słomy, ściółki, pasz i sprzętu. Nie ustalaj dawek.

Zespół: grafiki, role, dostępność, kompetencje, zmiany, nieobecność/zastępstwo, listy zadań, handover/otwarte wyjątki, eksport godzin bez własnego payroll. Infrastruktura: budynki, pastwiska, grupy koni, rotacja, stan, awarie, serwis, sprzęt, obornik, zadania sezonowe. Usterka zasobu tworzy blokadę E04; odpowiednie reguły i powiadomienia, nie autoanuluj opłat. Start z prostym planem/listą stref, bez ciężkiego edytora map 3D. UI kierownika i stajennego z realnymi danymi.

Smoke: 200 kg przyjęte, 7,5 kg wydane (lub odpowiednie źródło), stan 192,5 kg, powiązanie z zadaniem, alarm progu; awaria obiektu blokuje slot. E05/15 → 10 etapów.
```

### E06 / P06 — finanse ośrodka i właściciela konia

```text
Wykonaj E06. Zbuduj katalog usług i wersje cen/umów, charges ze źródła wykonania/rezerwacji, okresowe zestawienia, korekty, zwroty, należności, wpłaty ręczne i uzgodnienie, eksport CSV/PDF. Kompletna logika cyklicznych opłat pensjonatowych, proporcjonalnych okresów zgodnie z umową, usług dodatkowych i zamknięcia okresu. Ledger pieniędzy w groszach z unikatem źródła i transakcjami; anulowania/korekty ze śladem; nie nazywaj zestawienia fakturą podatkową. Prywatny budżet konia: wydatki, kategorie, cykliczne koszty, faktura dokument, współwłasność, udziały, zobowiązania i rozliczenia częściowe, przyjęcie kosztu z rozrachunku stajni bez podwójnego liczenia. Raporty: przychody, należności, wydatki, marża wg kluczy rzeczywistych, koszt konia/okres, budżet/przyszłe koszty. Nie implementuj banku, KSeF ani złożonej księgowości. Bramkę płatności online dopniemy E12.

Smoke: wykonaj 9 z 10 usług po 8 zł przy regule „za wykonanie”, zamknij miesiąc z 72 zł, ponów zamknięcie bez duplikacji; właściciel przyjmuje wydatek raz, płatność rozlicza saldo, zwrot to osobne zdarzenie. Jeden test ledgera. E06/15 → 9 etapów. Po tym etapie produkt ma pierwszy pełny pion pensjonatowy możliwy do pilota.
```

### E07 / P07 — szkółka, zajęcia i karnety

```text
Wykonaj E07. Publiczne/klienckie terminy zajęć, typy zajęć, grupy i poziom, cykliczne grafiki, instruktor, koń szkółkowy, zasoby E04. Rodzic/dziecko z relacją opiekuna, zgody, karnet i saldo, obecność, odwołanie/no-show, lista rezerwowa, zastępstwa, przypisanie konia z limitami zdefiniowanymi przez zespół i alertem faktycznego obciążenia. Nie zalecaj automatycznie wymiaru pracy konia. Wspólny ledger E06 dla opłat, ledger wejść dla karnetów; integracja z rezerwacjami, dostęp bez podwójnego paywalla. Instruktor szybko oznacza temat, postęp, cel i uwagi, klient/opiekun widzi właściwą część. Portal kliencki i desktopowy grafik szkółki.

Smoke: zakup karnetu (dev/ręczne rozliczenie), rezerwacja lekcji, obecność, odjęcie jednego wejścia; anulacja zgodna z regułą, konflikt konia/hali blokuje rezerwację. E07/15 → 8 etapów.
```

### E08 / P08 — trener, sportowa karta pary i specjaliści

```text
Wykonaj E08. Trener może działać samodzielnie bez stajni. Praktyka/CRM, klienci, dyspozycyjność, usługi/cennik, terminarz, dojazdy, pakiety, trening grupowy/indywidualny, rezerwacja z użyciem E04. Para koń-jeździec, plan/cel, sesja plan vs wykonana, dyscyplina, aktywność, notatka, materiały i historia, prywatny dziennik i współdzielona historia. Wpis treningu zasila oś czasu konia bez nadawania dostępu do całej kartoteki. Ręczne obciążenia i ograniczenia, bez diagnoz i układania terapii.

Specjaliści: profile, usługi, terminy, zaproszenie czasowe do konia, zlecenie, potwierdzenie, wspólne wizyty w stajni z rozdzieleniem danych, raport i termin kontrolny, płatne usługi przez ledger E06. Trener i specjalista mogą prowadzić własny kontekst i uczestniczyć w cudzej stajni. Nie buduj publicznego marketplace i weryfikacji kwalifikacji bez dostępu do wiarygodnych źródeł; deklarowany status musi być jawny.

Smoke: trening konia prywatnego w obcym ośrodku → sesja → historia pary → rozliczenie; lekarz/kowal otrzymuje jedynie zaproszony zakres i raport własnej wizyty. E08/15 → 7 etapów.
```

### E09 / P09 — zawody, transport, hodowla, sprzedaż/dzierżawa

```text
Wykonaj E09. Sport: kalendarz zawodów, wpisy, checklisty, wyniki, osoby, wyposażenie, dokumenty i koszty podzielone między konie/osoby. Transport: koń/pojazd/przyczepa/kierowca, trasa, harmonogram, wyjazd/powrót, dokumenty/checklista, koszt i podział, rezerwacja zasobów E04. Oficjalne rejestry IRZ/PZJ/FEI jedynie linki, ręczne potwierdzenia, wersjonowane przypomnienia z autorytatywnym źródłem — bez udawania zgłoszeń i potwierdzania dopuszczenia.

Hodowla: rodowody, powiązania rodzicielskie, rejestr kryć/inseminacji, wizyt, odchowu i przypomnień źródłowych od specjalisty. Nie planuj leczenia/rozrodu automatycznie. Sprzedaż/dzierżawa: prywatny proces oferty, terminy prób, selektywne udostępnianie dokumentów z terminem wygaśnięcia, historia relacji i warunków, przekazanie profilu z odrębnymi uprawnieniami i potwierdzeniem stron. Zachowaj istniejące rozrachunki i granice danych; nie twórz publicznej giełdy na start. Wykorzystaj wspólne zadania/zasoby/ledger, bez kolejnej kartoteki konia.

Smoke: zawody z transportem i kosztami dwóch koni, eksport checklisty, selektywnie udostępniony dokument; zmiana właściciela/przeniesienie profilu nie przenosi danych prywatnych bez zgody. E09/15 → 6 etapów.
```

### E10 / P10 — bezpieczeństwo jazdy i GPS

```text
Wykonaj E10. Bezpieczna funkcjonalna wersja M18: plan jazdy w teren, kontakt awaryjny, określony czas, start/stop, opcjonalne śledzenie GPS tylko w aktywnej sesji i po odpowiedniej zgodzie, zarejestrowana trasa/odległość/czas, link dla wskazanej osoby z wygaśnięciem, check-in/check-out, widoczne statusy ostatniej lokalizacji i połączenia. Bez stałego śledzenia ludzi ani domyślnego udostępniania. Native location permissions, rozważ ograniczenia działania w tle i wymagania sklepów; jeśli background tracking wymaga odrębnego review, włącz foreground oraz plan/check-in jako pierwszą wersję i nie deklaruj nieistniejącej ochrony. Nie obiecuj SOS w braku sieci, baterii czy danych. Żadna funkcja nie zastępuje pomocy ratunkowej. Ograniczony dostęp, retencja lokalizacji, usunięcie sesji. Web ma planner i podgląd uprawnionych sesji.

Smoke na dev build: zgoda → start → punkty → stop; link wygasa, brak sieci jawny, odrzucenie uprawnienia nie psuje innych modułów. E10/15 → 5 etapów.
```

### E11 / P11 — AI i automatyzacje

```text
Wykonaj E11. Zbuduj rzeczywistą bramkę AI po stronie serwera z adapterem wybranego modelu, kosztami i limitami na osobę/organizację. Trwałe jobs z retry i idempotencją. Zdjęcie/paragon/PDF, OCR/ekstrakcja do szkicu wydatku, dokumentu lub instrukcji, transkrypcja głosowa jako szkic notatki/zadania, rozpoznanie istniejącego konia po ID/kontekście, pewność i brakujące pola. Pokaż oryginał obok szkicu, zapis po ręcznej akceptacji. Brak automatycznej zmiany dawkowania, diety, leczenia, formalnych zgłoszeń, wydatku i należności.

Asystent realnych danych: pytania o historię, zadania, zapasy, koszty, dostępność. Narzędzia serwerowe z ACL i ograniczonym scope, obliczenia SQL/kod deterministyczny, odpowiedzi z linkami do istniejących zdarzeń; brak danych jawny. Prompt injection z dokumentów jako dane niezaufane, żadnego globalnego RAG bez ACL, żadnych kluczy na froncie. Szkic briefingu porannego, wieczornego i tygodniowego oraz powiadomienia i propozycje działań. Wzmocnij prognozy z E05/E06 na rzeczywistych danych, a nie LLM zgadujący liczby. Nie dodawaj ciężkiego wektorowego stacku, jeśli wystarczy SQL.

Smoke: dokument → sugestie → poprawka → akceptacja; asystent nie może odczytać innego konia/tenanta; gdy brak klucza lub quota, normalne formularze działają. E11/15 → 4 etapy.
```

### E12 / P12 — abonamenty, entitlement, płatności i panel admin

```text
Wykonaj E12. ProductModule M00–M19, Package, Subscription, Entitlement, UsageEvent, org/personal scope, zależności modułów i limity, wersje planów, ręczna licencja pilota, trial/grace period, zmiana i anulowanie. Pakiet to zbiór uprawnień, a nie osobna aplikacja. Użytkownik może mieć prywatny plus B2B i uczestniczyć w cudzym opłaconym module bez dopłat; ACL niezależny od pakietu. Ceny z PRD jako hipotezy konfigurowalne, nie zakodowane na stałe. Native IAP mapuj na skończony katalog zatwierdzonych SKU/pakietów lub dodatków; nie generuj dynamicznego produktu sklepowego dla każdej kombinacji modułów. B2B może składać ofertę w web zgodnie z regulaminami i uprawnieniami. Nie blokuj krytycznych instrukcji ani eksportu przy wygaśnięciu. Admin platformy z kontem wąsko uprawnionym, zarządzanie klientami/planami/flagami, audyt, limity, statusy i metryki bez wycieku danych.

Rozdziel trzy rzeczy: abonament cyfrowy EQ-AIO, pieniądze za fizyczne usługi stajni i budżet/rozrachunek. Web B2B: Stripe Billing (albo uzgodniony PSP) z podpisanymi webhookami. Zakupy cyfrowe w native: domyślnie Apple IAP i Google Play Billing, np. zweryfikowane SDK RevenueCat jako ułatwienie po decyzji właściciela, server-side entitlement z walidacją zakupów, restore purchases, refund, revoke; nie rób zewnętrznego checkout cyfrowych modułów w app z naruszeniem zasad sklepów. Kwestie B2B/consumer i regionalnych wyjątków zweryfikuj przed review; nie zakładaj automatycznej zgody na jeden model. Płatności za pensjonat/jazdy fizyczne oddzielnie: ręczne przelewy na start, opcjonalny zatwierdzony PSP i konta odbiorców (nie gromadź sam środków stajni). Włączaj realne checkouty dopiero z danymi i kontami, wcześniej sandbox/manual pilot. Nie pobieraj pieniędzy bez zgody.

Smoke: zmiana pakietu/wygaśnięcie, zaproszony pracownik zachowuje udział w cudzym module, backend egzekwuje uprawnienie; podpisany webhook nie duplikuje aktywacji; sandbox IAP/restore i cofnięcie, jeśli konta dostępne. W razie ich braku ukryj zakup i jawnie odnotuj brak. E12/15 → 3 etapy.
```

### E13 / P13 — użytkowość, rzeczywiste urządzenia i finalna funkcjonalność

```text
Wykonaj E13 bez przebudowy aplikacji od zera. Przejdź użytkowe ścieżki na desktop i mobile, dopracuj spójność: onboarding, kontekst ról, Today, szybkie zadanie, wyszukiwanie, karta konia, usługi, rezerwacja, formularze i skan dokumentu. Dopnij bezpieczny mobile SQLite/cache/outbox, retry i konflikt wersji, brak sieci jawny; zadania robocze offline, rezerwacje/płatności online. Push APNs/FCM, deep links, preferencje, godziny ciszy, status wysyłki, fallback tylko jeśli kanał skonfigurowany; nie zastępuj pilnych telefonów. Wydruki awaryjne, dostępność podstawowa, daty EUR/PLN poprawnie, ustawienia konta, eksport danych, żądanie usunięcia konta z poziomu app i publiczna strona w web; zgłaszanie treści i nadużyć, moderacja, blokowanie adekwatne do komunikacji, kontakt wsparcia; zachowanie obligatoryjnych danych z wyjaśnieniem, polityka prywatności/regulamin/support do uzupełnienia prawdziwymi danymi właściciela. Użytkownicy nie mogą zobaczyć prywatnych danych przy przełączeniu scope lub logout.

Sprawdź fizyczny Android, iOS (TestFlight/dev build jeśli dostępny) i web; tylko najważniejsze ścieżki z E02–E12, brak rozbudowanej masowej automatyzacji. Krytyczne błędy napraw, kosmetykę nieblokującą odnotuj. Ukryj moduły faktycznie niegotowe. Przygotuj EAS konfigurację release, ikony, splash, assety oryginalne. Jeśli fizycznego urządzenia/kont brak, podaj dokładnie co Adam musi sprawdzić, nie twierdź że przetestowano. E13/15 → 2 etapy.
```

### E14 / P14 — VPS i produkcyjne wdrożenie

```text
Wykonaj E14. Najpierw read-only audit autoryzowanego VPS: OS, CPU/RAM/dysk, Docker/Compose i uprawnienia, porty, istniejące reverse proxy/kontenery, domeny/TLS i backup; nie odczytuj sekretów i nie modyfikuj istniejących stacków. Jeśli Docker niedostępny, brak miejsca, konflikt lub brak dostępu, zatrzymaj rzeczywiste wdrożenie i przygotuj konfigurację + jedną konkretną listę decyzji. Preferuj dedykowaną instancję lub izolowany stack, nie instaluj na serwerze współdzielonym w ciemno. Proponowany punkt startu pilota 2–4 vCPU, 4–8 GB RAM, 60–100 GB SSD (szacunek do pomiaru, pliki na S3), bez lokalnych modeli AI.

Przygotuj production Dockerfiles/Compose z prebuilt artifacts, API/worker/web/Postgres, prywatne sieci, named volumes, publiczne 80/443 przez Caddy/uzgodnione proxy, healthchecks, TLS, domeny do zatwierdzenia (np. app i api własnej domeny EQ-AIO — nie zakładaj kupionej domeny), kontrola migracji i rollback, log rotation, nie-root, firewall w zakresie autoryzacji. Sekrety poza Git i buildem native; storage S3, e-mail, push, AI, PSP tylko ze skonfigurowanymi kontami. Backup dzienny poza VPS, 1 faktyczne odtworzenie na izolowanej bazie; alerty braku miejsca/health/worker, proste logi. Staging i prod separuj, nie kopiuj produkcyjnych danych do dev. Przed uruchomieniem prod potwierdź zgodę/target, politykę danych i zakres.

Po uzyskaniu dostępu wdróż staging, wygeneruj web build, migrację, sprawdź HTTPS, rejestrację/login, koń/zadanie/rezerwację/rozrachunek, prawdziwy e-mail/push po konfiguracji. Następnie produkcja i rollback runbook. Skrypt deploy: pobierz istniejącą autoryzowaną rewizję/tag/obrazy, backup, migracja, health, w razie błędu bez destrukcji. Nie wymagaj ciężkiej CI, ale dokumentuj SHA i uruchamianie. Nie wystawiaj portu Postgresa. Nie twierdź, że domeny lub VPS działają, jeśli nie zweryfikowane. E14/15 → 1 etap.
```

### E15 / P15 — Google Play i Apple App Store

```text
Wykonaj E15. Zweryfikuj aktualne oficjalne reguły obu sklepów: wymagane target SDK/wersje Xcode, minimalną funkcjonalność, prywatność, usuwanie konta, dane dzieci, komunikacja/treści użytkowników (zgłaszanie, blokowanie, moderacja), GPS/background permission, płatności cyfrowe oraz fizyczne usługi, konto organizacyjne/weryfikację, D-U-N-S gdzie potrzebne i wymagania testów. Wersja aplikacji w app config, identyfikator potwierdzony przed pierwszym release, signing przez EAS z danymi kontrolowanymi przez właściciela, oddzielne credentials/test i prod. App działa rzeczywiście jako natywna aplikacja, nie WebView; backend HTTPS na produkcji dostępny dla reviewerów.

Przygotuj store listing PL (EN przyszłościowo), ikony i screenshoty z faktycznej działającej aplikacji bez danych prawdziwych klientów, opisy, kategorie, support i privacy URL oraz account deletion URL. Formularze App Privacy/Data safety na podstawie realnie użytych SDK i danych; nie zaznaczaj z automatu braku danych. Review notes z demo kontem z nieprawdziwymi danymi i dostępem do kluczowych modułów. Jeśli sprzedaż digital w app, skonfiguruj realne produkty IAP/Play Billing, restore, test sandbox, wymagane umowy; jeśli brak, ukryj zakup i zastosuj zgodny wariant bez płatnej funkcji, do review. Nie podawaj kart, tokenów i kluczy w Git.

Po zatwierdzeniu kont i kosztów zbuduj EAS production Android AAB i iOS IPA; wewnętrzna dystrybucja Google Play oraz TestFlight, test na urządzeniach, napraw tylko blokery. Przy nowym osobistym koncie Play Console uwzględnij wymagany zamknięty test (aktualne zasady do sprawdzenia), nie próbuj go omijać. Przygotuj/wykonaj submit po autoryzacji; w razie brakujących danych pokaż jasne kroki ręczne. Wysłanie builda nie jest publikacją — odnotuj status submission/review/approved i datę na podstawie faktycznych konsol. E15/15 → 0 etapów dopiero gdy zaakceptowano i aplikacja dostępna w obu sklepach; w oczekiwaniu status „REVIEW PENDING”. 
```

## 5. Minimalne kontrole i odbiór (bez mnożenia testów)

Codzienne kodowanie: jedno uruchomienie typecheck/build po etapie, jeden smoke, krótka weryfikacja migracji. Automatyzacja wyłącznie tam, gdzie regresja byłaby poważna:

- ACL: dwie organizacje i prywatny koń; brak dostępu obcego usera do rekordów, plików, wyszukiwania/AI; odebranie uprawnienia.
- Zadania/stock: retry i offline nie tworzą drugiego wykonania/ruchu/opłaty, konflikt wersji jawny.
- Rezerwacje: jeden zasób w tym samym czasie, prawidłowe zwolnienie.
- Ledger: jeden charge, prawidłowa korekta/zwrot/rozrachunek, karnety.
- Entitlement: brak samodzielnego podnoszenia pakietu i przecieku danych, weryfikacja potwierdzenia zakupu/webhooka.
- Wdrożenie: prawdziwy restore backupu i minimalne uruchomienie HTTPS.
- Sklepy: realne urządzenie Android i iPhone, login, powiadomienie, kluczowe ścieżki, ustawienia/usunięcie konta i brak pustych ekranów/crashy. Obowiązków Google/Apple nie omijamy.

Nie rób wielotygodniowego audytu na każdym etapie. Po wykryciu blokera napraw go w tym samym etapie. Jeżeli brak danych/kont, skonfiguruj bezpieczne sandbox środowisko lub ukryj niedostępny moduł. Nie używaj mocka jako produkcyjnego potwierdzenia.

## 6. Konta, infrastruktura i rzeczy do przygotowania przez Adama

| Kiedy | Co potrzebne |
|---|---|
| Teraz | Zdecydować o private visibility repo (obecnie public na screenie), podpiąć Claude Code i repo, oba pliki plan/PRD, wybrać roboczy identyfikator aplikacji. |
| Wczesne etapy | Expo/EAS, Apple Developer Program (organizacja jeśli kwalifikujesz się), Google Play Console (organizacja jeśli kwalifikujesz się). D-U-N-S i weryfikacja to możliwy lead time. Weź konto na własną firmę i kontroluj signing. |
| E06 / pilot | Opcjonalny osobny VPS/staging oraz subdomena i DNS; dane syntetyczne lub uzgodnione z pilotem. |
| E11 | Klucz modelu AI, limity wydatków, docelowa konfiguracja dostawcy, zgody i przetwarzanie danych. |
| E12 | Konto billing/PSP, konsolowe produkty cyfrowe IAP/Play Billing, sandbox i webhooki; decyzja o modelu B2B/B2C i cenach. |
| E14 | VPS z autoryzowanym dostępem Docker, domena, HTTPS, storage S3, backup lokalizacja, SMTP/email, APNs/FCM, właściwe sekrety. |
| E15 | Własność kont sklepów, ostateczna marka/nazwa, weryfikacja dostępności prawnej, publiczne polityki, dane firmy, support, testujący i akceptacja wysyłki. |

Orientacyjne opłaty oficjalne: Apple Developer Program 99 USD/rok (lokalna cena może się różnić), Google Play 25 USD jednorazowo dla pełnej rejestracji. Nie doliczono kwot VPS, EAS, e-mail/SMS, storage, PSP/AI — zależą od użycia, kraju i planów. Nie kupować nic bez zgody. Dla nowych osobistych kont Play Console utworzonych po 13.11.2023 obowiązuje według dokumentacji zamknięty test z co najmniej 12 testerami zapisanymi nieprzerwanie przez 14 dni przed wnioskiem o production access. Wydanie zależy od decyzji sklepów. Organizacyjny typ konta wybieramy zgodnie z rzeczywistym statusem firmy, nie w celu obejścia zasad.

## 7. Źródła aktualnej ścieżki technicznej/sklepowej

Zweryfikowane oficjalne źródła publiczne 25.12.2026. Ponownie sprawdzić wymagania przy E15.

- Expo Router: https://docs.expo.dev/router/introduction/
- Expo Build: https://docs.expo.dev/build/
- Store submission: https://docs.expo.dev/deploy/submit-to-app-stores/
- iOS submit: https://docs.expo.dev/submit/ios/
- Development builds: https://docs.expo.dev/develop/development-builds/introduction/
- Native notifications: https://docs.expo.dev/versions/latest/sdk/notifications/
- SQLite: https://docs.expo.dev/versions/latest/sdk/sqlite/
- Better Auth / Expo: https://better-auth.com/docs/integrations/expo
- Apple App Review Guidelines (m.in. 2.1, 3.1, 4.2, 5.1): https://developer.apple.com/app-store/review/guidelines/
- Apple account deletion: https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/
- Apple enrollment: https://developer.apple.com/help/account/membership/program-enrollment
- Google Play closed tests: https://support.google.com/googleplay/android-developer/answer/14151465
- Google Play account deletion: https://support.google.com/googleplay/android-developer/answer/13327111
- Google Play Payments policy: https://support.google.com/googleplay/android-developer/answer/10281818
- Google Play organization account: https://support.google.com/googleplay/android-developer/answer/13628312
- Google Play registration: https://support.google.com/android-developer-console/answer/16604405

## 8. Licznik i granica planu

Start: **0/15 etapów ukończonych; 15 do końca; 1 prompt w E01.**  
Każdy ukończony etap otrzymuje jeden commit/PR i krótką akceptację. Plan minimum testów nie oznacza pominięcia obowiązkowych bramek bezpieczeństwa i sklepów. Nie deklaruj release, jeśli pozostał błąd krytyczny lub oczekuje review. Terminu ukończenia nie gwarantujemy przed sprawdzeniem pracy Claude, zasobów VPS i dostępu do kont. Planowanie i research wykonano w tej rozmowie; nie zmieniono repo, VPS ani nie rozpoczęto zakupów/publikacji.
