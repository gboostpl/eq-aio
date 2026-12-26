# EQ-AIO — postęp implementacji

- Etapy ukończone: **13/15** (E01–E13)
- Ostatni etap: **E13 / P13 — użytkowość, offline, przygotowanie wydania** + **P13.1 — przebudowa UX/UI** (czeka na akceptację właściciela)
- Etapy do końca: **2** (E14–E15). E14 nie został rozpoczęty – czekamy na uwagi właściciela po podglądzie.

## P13.1 — przebudowa UX/UI i nawigacji (26.12.2026)

- Nowy system projektowy (`packages/ui`, `components/ui.tsx`, `kit.tsx`): jasny motyw domyślnie, ciepłe tło, zieleń, Inter + Fraunces, tabele, panele boczne / bottom sheets.
- Nawigacja wg ról (`lib/nav.ts`, `components/shell.tsx`): zwijany sidebar i zakładki obszaru na komputerze, dolny pasek i „Więcej” na telefonie, przełącznik kontekstu, wyszukiwarka, szybkie akcje.
- Przebudowane układy: logowanie, pulpity 6 ról, zadania (w tym działania zbiorcze), konie i karta konia, kalendarz, magazyn, należności, boksy, grafik personelu, wiadomości, rejestry.
- Druga tura (26.12.2026) — nowe układy pozostałych ekranów: szkółka, treningi, wizyty, sport, dzierżawa/hodowla/sprzedaż, jazdy, budżet, pastwiska (kafelki obsady), pakiety, asystent, ustawienia, profil, zasoby, lokalizacje ośrodka. Długie karty zastąpione listami z panelem szczegółów; demo ma dane dla tych ekranów.
- Bez zmian układu (mają tylko nowy system projektowy): usługi, infrastruktura, powiadomienia, zaproszenia, moderacja, panel operatora, ICE, onboarding.
- Podgląd: `pnpm demo:local` (PGlite, bez Dockera), http://localhost:8310.
- Backend: jedna poprawka — sprawdzanie dostępu do konia w rezerwacji korzysta z tej samej transakcji (inaczej zakleszczenie na bazie z jednym połączeniem).

### Kontrole P13.1

| Kontrola | Wynik |
|---|---|
| `pnpm typecheck`, `pnpm build` | OK |
| `expo export --platform android --platform ios` | oba bundle JS powstały (to nie są binaria) |
| Chromium 1440 px i telefon (emulacja) | przejrzane wybrane ekrany ról; kliknięte: wyszukiwarka, szybkie dodawanie, odhaczenie i działania zbiorcze zadań, panele zadania/konia/wydarzenia/magazynu, przełącznik kontekstu i ról |
| `pnpm smoke` | 87 ✔, exit 0 (Postgres z Compose w środowisku w chmurze) |

Druga tura: `pnpm typecheck` i `pnpm build` OK, bundle JS Android/iOS powstały, zrzuty Chromium (komputer i emulacja telefonu) wybranych ekranów, kliknięte panele szczegółów, potwierdzenie treningu z wiersza, formularz wydatku, przykład pytania w asystencie i przełączenie motywu. `pnpm smoke` nie powtarzany (backend bez zmian).

Nie sprawdzone: fizyczne telefony i native dev build, ciemny motyw poza ustawieniami, tryb offline po przebudowie, zapis większości formularzy, nie każda zakładka i rola na każdym ekranie, nagrywanie jazdy GPS.

## Ustalenia właściciela po E12

- Wszystkie moduły dostępne w trybie pilotażowym; bez sprzedaży i rzeczywistych płatności.
- Subskrypcje mobilne docelowo przez RevenueCat, sprzedaż webowa przez Stripe (z zasadami sklepów).
- Ceny, limity i zakresy pakietów są robocze – do zmiany po ocenie całej aplikacji.
- Płatności online za usługi stajni odłożone; na pierwsze wydanie wystarczy ewidencja przelewów i gotówki.
- Teraz bez konfiguracji zewnętrznych płatności i kont deweloperskich.

## E13 — co działa

- Nowy wygląd: paleta, ikony, pogrupowana nawigacja, ekran startowy z licznikami i skrótami, awatary koni, wyszukiwanie koni, splash.
- Offline: kopia zadań, startu, koni i karty opieki (SQLite na telefonie, pamięć przeglądarki w web); potwierdzenie zadania i zgłoszenie problemu czekają w kolejce; konflikt wersji zostaje widoczny do odrzucenia; baner braku sieci. Rezerwacje i płatności wymagają sieci. Wylogowanie usuwa kopię.
- Karta awaryjna z wydrukiem (te same uprawnienia co karta opieki).
- Powiadomienia: wyłączanie e-mail/push, godziny ciszy, status wysyłki; push przez usługę Expo z linkiem do ekranu (domyślnie wyłączony).
- Konto: eksport danych, prośba o usunięcie konta, publiczne strony `/account-deletion`, `/legal/privacy`, `/legal/terms`, `/legal/support`.
- Zgłaszanie i moderacja wiadomości oraz blokowanie były już wcześniej.
- Dane demonstracyjne: `pnpm demo` (README).

### Kontrole E13 (26.12.2026)

| Kontrola | Wynik |
|---|---|
| `pnpm typecheck`, `pnpm build` | OK |
| `pnpm smoke` (E01–E13) | 88 ✔, exit 0 (przed powiązaniem tokenu push z sesją; po zmianie ponownie tylko E13) |
| Migracje na czystej bazie + `migrate diff` | OK |
| `expo export` Android i iOS | powstały bundle JS (to nie są binaria) |
| `pnpm dev` + `pnpm demo` na pustej bazie | OK |
| Chromium 390 px i 1366 px | logowanie, start, zadania, konie, karta konia, magazyn, pensjonat, rezerwacje, karta awaryjna i okno wydruku, ustawienia, strony publiczne |
| Offline w przeglądarce | zatrzymane API → potwierdzenie w kolejce → po starcie API wysłane; po wylogowaniu brak kopii |

### Niesprawdzone i braki

- **Żaden test na telefonie** (Android ani iOS) i brak dev/TestFlight builda. SQLite offline, splash, wydruk, mikrofon, aparat i GPS na urządzeniu – niesprawdzone.
- **Push nigdy nie został wysłany** (brak projektu EAS i kluczy APNs/FCM); linki z powiadomień i godziny ciszy przy wysyłce niesprawdzone.
- Ciemnego motywu nie obejrzano po zmianie wyglądu. Nie wszystkie ekrany modułów obejrzano.
- Usunięcie konta to prośba do operatora; samo usuwanie/anonimizacja jest ręczne i nie ma do niego narzędzia (przed publikacją).
- Polityka prywatności, regulamin i dane kontaktowe to szkice z polami „do uzupełnienia”; potrzebna weryfikacja prawna.
- W web aplikacja otwarta od zera bez sieci nie wystartuje (sprawdzenie sesji wymaga serwera).

### Do sprawdzenia przez właściciela na telefonie

1. Android i iPhone: instalacja builda, logowanie, Zadania w trybie samolotowym i po powrocie sieci.
2. Aparat (zdjęcie konia, skan dokumentu), mikrofon, GPS jazdy.
3. Po skonfigurowaniu EAS: push, dotknięcie powiadomienia, godziny ciszy.
4. Wydruk karty awaryjnej z telefonu.

## E12 — co działa

- Katalog modułów M00–M19 i pakiety (z wersjami cen i limitów) w bazie; ceny z PRD jako robocza konfiguracja, edytowana w panelu.
- Licencje osobiste i organizacyjne, dodatki, okres próbny, kody promocyjne, licencje ręczne (pilotaż, bezpłatne, indywidualne warunki).
- Backend egzekwuje moduły i limity przy tworzeniu nowych rzeczy. Odczyt, eksport, wykonywanie zadań, zdrowie, usterki i plany bezpieczeństwa działają zawsze. Nic nie jest kasowane po obniżeniu pakietu.
- Stripe Billing: Checkout, zmiana, rezygnacja, zwrot, karencja; webhooki z podpisem i idempotencją. Zakupy sklepowe: webhook RevenueCat (aktywacja, odnowienie, zwrot, wygaśnięcie).
- AI: limity operacji, skanów i transkrypcji per pakiet, budżety użytkownika, ośrodka i całej platformy oraz modele ustawiane w panelu.
- Ekran „Pakiety” (konfigurator, porównanie, wykorzystanie, historia, zgłoszenia) i panel operatora (klienci, licencje, oferta, płatności, AI, koszty, konfiguracja, zgłoszenia, audyt, metryki). Panel nie ma dostępu do danych o koniach, dokumentów ani finansów klientów.

### Włączenie sprzedaży

- **Egzekwowanie pakietów jest domyślnie wyłączone** (pilotaż). Operator włącza je w panelu, gdy istnieje sposób zakupu.
- `PLATFORM_ADMIN_EMAILS` – konta operatora.
- Web: `STRIPE_SECRET_KEY` (testowy), `STRIPE_WEBHOOK_SECRET`; webhook na `/v1/webhooks/stripe` (zdarzenia `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`). **Nie wykonano żadnego wywołania prawdziwego Stripe** – testy na lokalnym udawanym serwerze.
- Mobile: **zakupu w aplikacji nie ma**. Brakuje kont deweloperskich, produktów w sklepach, decyzji o RevenueCat i SDK w aplikacji (także przywracania zakupów). Gotowy jest serwer: `REVENUECAT_WEBHOOK_AUTH`, `storeSku` w wersji pakietu, `app_user_id` = identyfikator konta. W aplikacji mobilnej oferta i ceny są ukryte.

### Zasady sklepów (sprawdzone 26.12.2026)

- Apple 3.1.1 / 3.1.3(b): funkcje kupione w sieci można udostępniać w aplikacji iOS tylko, gdy są też dostępne przez IAP. 3.1.3(c) obejmuje sprzedaż wyłącznie organizacjom dla pracowników/uczniów, nie konsumentom. Usługi fizyczne (jazdy, pensjonat) – poza IAP (3.1.3(e)). **Przed publikacją na iOS trzeba dodać IAP albo ograniczyć dostęp do funkcji kupionych w sieci.** Wyjątki US/UE do oceny przy E14/E15.
- Google Play: **nie zweryfikowano** (strony pomocy niedostępne z tej sieci).

Kontrole: migracje na pustej bazie zgodne ze schematem, `typecheck`, `build`, `expo export` Android/iOS OK; smoke E01–E11 OK przy wyłączonym egzekwowaniu; E12 – 10 scenariuszy OK; ekrany przeklikane w przeglądarce.

Ograniczenia: minuty transkrypcji szacowane z rozmiaru nagrania; limit SMS jest w katalogu, ale SMS-ów aplikacja nie wysyła; MRR nie rozbija zniżek czasowych (kod obniża cenę na cały okres subskrypcji); płatności online za usługi stajni (operator i konta odbiorców) nie są zbudowane – działają potwierdzenia przelewu i gotówki z E06; ceny i zakresy pakietów to hipotezy do decyzji właściciela.

## E11 — co działa

- Warstwa AI w API (`apps/api/src/lib/ai`): modele wg zadania (`AI_MODEL_FAST`, `AI_MODEL_STANDARD`), ponowienia, kolejka skanów (API i worker), zapis tokenów i kosztu, limity na użytkownika i ośrodek, cache powtarzalnych tekstów. Klucze tylko na serwerze.
- Asystent: pytania o dane przez narzędzia korzystające z tras API z sesją użytkownika (te same uprawnienia), z listą źródeł.
- Szybki wpis (tekst/głos) i skan zdjęć/PDF → propozycje z polami do poprawienia; zapis dopiero po zatwierdzeniu, przez zwykłe trasy modułów; oryginał dokumentu zostaje; ostrzeżenia o duplikatach.
- Analizy stajni, zapasów, finansów i treningu liczone bez modelu (szacunki oznaczone); rozwiązanie → szkic zadania; opcjonalne streszczenie AI.
- Szkice ogłoszeń, odpowiedzi, streszczeń, tłumaczeń i raportów – nic nie jest wysyłane automatycznie.
- Automatyzacje z włącznikami: niski zapas, jutrzejsza wizyta, eskalacja zadań, nieobsadzona zmiana, podsumowanie treningu, koniec miesiąca.

### Czego brakuje do działania z prawdziwym modelem

- `ANTHROPIC_API_KEY` w środowisku API i workera. **Nie wykonano ani jednego wywołania prawdziwego modelu** – jakość odpowiedzi i zgodność formatu z API do sprawdzenia po dodaniu klucza. Domyślny model standardowy wymaga w organizacji 30-dniowej retencji danych.
- Transkrypcja głosu: `AI_TRANSCRIBE_URL` i `AI_TRANSCRIBE_KEY` (zewnętrzna usługa mowy na tekst; do wyboru przez właściciela).
- Przed produkcją: umowa powierzenia i zgoda na wysyłanie danych do dostawców AI (dokumenty mogą zawierać dane osobowe).

Kontrole (26.12.2026): migracje na pustej bazie OK i zgodne ze schematem, `typecheck`, `build` OK, `pnpm smoke` (E01–E11) 75 kroków OK (E11 z lokalnym serwerem udającym model i transkrypcję), `expo export` Android/iOS OK, przeklikane w przeglądarce: analiza zapasów → szkic → zatwierdzenie, brak klucza.

Ograniczenia: nagrywanie głosu i aparat niesprawdzone na telefonie; asystent bez strumieniowania; cennik modeli zapisany w kodzie; przyjęcie z dokumentu trafia do pierwszego magazynu; limity to bramka przed wywołaniem (równoległe żądania mogą ją nieznacznie przekroczyć); pakiety płatne AI w E12.

## E09 — co działa

- Zawody: kalendarz sezonu, plan startów par, klasy, terminy, odpowiedzialni, wyniki (trafiają do historii konia), notatki i cele, pliki, filtry i podsumowania. Zgłoszenia są wewnętrzne.
- Przygotowania: własne szablony list, pozycje z terminem i osobą; pokazywany zapisany termin szczepienia, bez oceny dopuszczenia.
- Transport: wyjazdy wielu koni, pojazd ośrodka rezerwowany we wspólnym silniku (pojemność), kolizje z zadaniami i treningami, nieobecność w kalendarzu.
- Koszty zawodów i wyjazdów w istniejącym budżecie, podział wg koni, udziałów lub kwot.
- Rodowód (kartoteki i przodkowie ręczni), dziennik hodowlany z przypomnieniami, źrebię z wyźrebienia.
- Prywatna sprzedaż: oferta, zainteresowani, link z wybranymi polami i plikami, wygasający i cofalny (`/sale/<token>`).
- Zmiana właściciela z akceptacją: nowa strona widzi tylko wybraną historię; finanse i wiadomości nie przechodzą, nic nie jest usuwane.
- Dzierżawa i współdzierżawa: dni, zakres danych, rezerwacje tylko w swoje dni, opłata miesięczna.

Kontrole (26.12.2026): migracja `sport_ownership`, `typecheck`, `build` OK, `pnpm smoke` (E01–E10) OK, `expo export` Android/iOS OK, przeklikane w przeglądarce: start, hodowla, oferta z linku.

Ograniczenia: brak integracji z PZJ/FEI/organizatorami; ekrany niesprawdzone na urządzeniu; rodowód do 4 pokoleń w formie listy; podział kosztów trafia do prywatnych budżetów (nie jako należności ośrodka); dni dzierżawcy blokują rezerwacje dzierżawcy, nie właściciela; konto drugiej strony rozpoznawane po e-mailu.

## E10 — co działa

- Nagrywanie jazdy w trybie pierwszoplanowym (włączony ekran): czas, dystans, prędkość, postoje, przewyższenie jako szacunek; filtr błędnych odczytów; pauza.
- Punkty najpierw na urządzeniu, potem na serwer paczkami bez duplikatów.
- Zapis do istniejącego dziennika (także jako wykonanie planu), para, notatki, intensywność, zdjęcia; trasa dla trenera tylko za zgodą.
- Historia, porównanie, ulubione trasy, GPX, retencja punktów, usuwanie jazdy.
- Plany wyjazdu w kalendarzu, kontakty alarmowe, potwierdzenie powrotu, przypomnienie, powiadomienie po terminie (worker), SMS/telefon alarmowy z urządzenia.
- Udostępnianie pozycji linkiem z wygaśnięciem i cofaniem (`/live/<token>`).

### Mapy

MapLibre (web i native). Podkład ustawia `EXPO_PUBLIC_MAP_STYLE_URL`; bez niego trasa jest rysowana na pustym tle. Stadia Maps i MapTiler wymagają do użytku komercyjnego płatnego planu i klucza (orientacyjnie od ok. 20–25 USD/mies., sprawdzić przed zakupem). Kafle `tile.openstreetmap.org` nie nadają się do produkcji.

### Lokalizacja a sklepy

Aplikacja prosi tylko o lokalizację „podczas używania”. Nagrywanie w tle wymagałoby `ACCESS_BACKGROUND_LOCATION` (deklaracja, film i ujawnienie w Google Play) oraz trybu `location` w iOS (kontrola 2.5.4) i testów na urządzeniach.

Kontrole (26.12.2026): migracje na pustej bazie OK i zgodne ze schematem, `typecheck`, `build` OK, `pnpm smoke` (E01–E08, E10) 61/61 (alarm po terminie wymaga działającego workera), `expo export` Android/iOS OK; w przeglądarce z symulowanym GPS: brak zgody, pauza, utrata sieci, synchronizacja, podgląd z linku, zapis.

Ograniczenia: **nie sprawdzono na telefonie ani dev buildzie** (GPS, bateria, MapLibre native, SMS); zablokowanie ekranu lub zmiana aplikacji przerywa ślad; przypomnienia i alarm to e-mail i skrzynka w aplikacji, bez push i SMS z serwera; konto kontaktu rozpoznawane po zweryfikowanym e-mailu; podgląd z linku pokazuje ostatnią wysłaną pozycję (co ok. 15 s).

## E08 — co działa

- Dziennik i plan w jednym rekordzie: szybki wpis, zadania od trenera, potwierdzanie, cykle tygodniowe, zdjęcia i filmy, cele, statystyki, „kto trenował danego dnia”, widok w kalendarzu.
- Pary koń–jeździec z trenerem, programem i celami; para nie daje dostępu do kartoteki.
- Trener i specjalista bez stajni (praktyka): profil, usługi, klienci (kod praktyki), pakiety i cenniki indywidualne z modułów E06/E07.
- Wizyta: prośba → propozycja → akceptacja (rezerwacja) → raport → należność → termin kontrolny w kartotece; dzień wizyt w stajni.
- Czasowe udostępnienie wybranych części kartoteki (30 dni po wizycie), cofalne w „Dostęp”.

Kontrole (26.12.2026): migracja, `typecheck`, `build` OK, `pnpm smoke` (E01–E08) 56/56, przeklikane: dziennik, statystyki, profil.

Ograniczenia: klient łączy się z praktyką kodem; dojazd to jedna kwota; zmiana dostępności wykonawcy odbywa się w „Zasobach”; pliki wideo do 50 MB na dysku serwera; wysyłanie filmów nie sprawdzone na telefonie.

## E07 — co działa

- Oferta (rodzaje zajęć z ceną, limitem, poziomem, zasadami anulowania) i karnety.
- Zajęcia to rezerwacje wspólnego silnika (instruktor, plac); cykle, stałe grupy, zmiana terminu i instruktora, odwołanie.
- Zapisy z listą rezerwową i akceptacją automatyczną lub ręczną; rodzic zarządza podopiecznymi.
- Konie szkółkowe z limitami pracy i dniami odpoczynku; propozycja konia, zatwierdza instruktor; ten sam koń nie trafi na dwie jazdy.
- Karnety: rezerwacja, wykorzystanie, zwrot, korekta, przedłużenie, zamrożenie, przeniesienie, wygaśnięcie; jedno wejście na udział.
- Obecność, notatki po treningu, historia jeźdźca i konia, analityka, publiczny formularz `/book/<kod>`.

Kontrole (25.12.2026): migracje na pustej bazie OK i zgodne ze schematem, `typecheck` i `build` OK, `pnpm smoke` (E01–E07) 51/51, `expo export` Android/iOS OK, przeklikane: oferta, grafik, zapis rodzica, formularz publiczny.

Ograniczenia: publiczny formularz tworzy zgłoszenie (personel zapisuje ręcznie), limit zgłoszeń w pamięci jednego procesu; zakładanie karnetu nie pobiera płatności; instruktor widzi listę wszystkich jeźdźców ośrodka z kontaktem alarmowym.

## E06 — co działa

- Należności, wpłaty (dodatnie i zwroty) i koszty osobno; grosze jako liczby całkowite; saldo i statusy z rozliczania najstarszych pozycji.
- Naliczanie: wykonane usługi (od razu), abonamenty (miesiąc/dzień, proporcja, rabat, nieobecności, usługi w cenie), rezerwacje klientów, wydane produkty z ceną sprzedaży. Jeden `sourceKey` na zdarzenie.
- Częściowe wykonanie i brak ceny → szkic do wyceny. Cennik wersjonowany, ceny indywidualne działają od nowych zamówień, bez zmian wstecz.
- Zestawienia PDF i CSV, ręczne wpłaty, przypomnienia, korekty.
- Koszty z magazynu, serwisu, godzin pracy i wpisów ręcznych; rentowność koni i pakietów, trend, prognoza.
- Prywatny budżet: wydatki (cykliczne, planowane, paragony), limity, należności stajni bez duplikowania, podział współwłasności, rozliczenia z potwierdzeniem, eksport.

Kontrole (25.12.2026): migracja `finance` OK, `typecheck` i `build` OK, `pnpm smoke` (E01–E06) OK, przeklikane: naliczenie, raport, budżet, opłaty klienta; PDF sprawdzony wzrokowo.

Ograniczenia: brak bramki płatniczej, banku i KSeF (celowo); zestawienia nie są fakturami; abonament nalicza dni do dziś i dopisuje wyrównanie przy kolejnym zamknięciu; koszt „siana i ściółki” to zużycie wg ceny zakupu; rentowność usług pokazuje przychód (koszt pracy nie jest rozbijany na usługi).

## E05 — co działa

- Magazyn: produkty z przelicznikami, magazyny, partie i terminy, ruchy (stan = suma ruchów), spis, rezerwacje, prywatne produkty koni.
- Zużycie z zadań i planów opieki: raz na zadanie; bez pomiaru oznaczone jako szacunek.
- Prognoza z ruchów z 30 dni (sezonowość, czas dostawy, zapas bezpieczeństwa), powiadomienia z workera, dostawcy, oferty, zamówienia z kontrolą i przyjęciem.
- Personel: kartoteki, grafik i szablony, nieobecności z zastępstwem, godziny (migawka stawki), przekazanie zmiany, braki i zaległości.
- Pastwiska: pojemność, odpoczynek, grupy zatwierdzane przez człowieka, wypuszczanie, historia.
- Infrastruktura: obiekty, serwis z kosztami, dokumenty, usterki; wyłączenie blokuje zasób i powiadamia rezerwujących.
- Prace gospodarcze: nowe typy zadań we wspólnym silniku.

Kontrole (25.12.2026): migracja `operations` OK, `pnpm typecheck` i `build` OK, `pnpm smoke` (E01–E05) OK, przeklikane: magazyn, usterka, padok, grafik.

Ograniczenia: zamówienie w UI ma do 3 pozycji, przyjęcie przyjmuje zamówione ilości do pierwszego magazynu (API pozwala podać inne); zużycie z zadania może zejść poniżej zera do czasu spisu; harmonogram padoków to zadania cykliczne, bez osobnego planera.

## E04 — co działa

- Jeden silnik zasobów (`apps/api/src/lib/booking.ts`): godziny, dni, pojemność, współdzielenie, bufory, min/max, role, ceny za godzinę, blokady.
- Rezerwacje: pojedyncze i cotygodniowe, wyłączne/współdzielone/otwarte grupowe, akceptacja ręczna, zmiana terminu, anulowanie (także serii), obecność, nieobecność, historia.
- Wiele zasobów, koni i osób w jednej transakcji pod blokadami; uwzględnia nieobecności i ograniczenia konia, zadania pokazuje jako ostrzeżenia.
- Następne wolne terminy, zamienniki, lista oczekujących z ofertą na 2 h (worker zwalnia wygasłe).
- Kalendarz dzień/tydzień/miesiąc/lista, filtry, wydarzenia, grafik dnia na desktopie, cudze terminy jako „Zajęte”, eksport iCal.
- Zdarzenia `booking.*` w `DomainEvent` dla przyszłych modułów.

### Kontrole E04 (25.12.2026)

| Komenda | Wynik |
|---|---|
| `prisma migrate deploy` na pustej bazie | OK, zgodna ze schematem |
| `pnpm typecheck`, `pnpm build` | OK |
| `pnpm smoke` (E01–E04) | 32/32 |
| Przeglądarka 1280/390 px | zasób → rezerwacja → konflikt → grafik → iCal → anulowanie: OK |
| `expo export` Android i iOS | bundle JS się budują |

### Ograniczenia E04

- Jedna strefa czasowa: `Europe/Warsaw` (pole `Location.timezone` nie jest jeszcze używane).
- iCal to pobierany plik, nie stała subskrypcja.
- Filtry po trenerze i osobie: trener przez filtr zasobu; API ma `userId` i `locationId`, UI ich nie pokazuje.
- Ekrany niesprawdzone na urządzeniu Android/iOS.

## E03 — co działa

- Pensjonat: boksy (budynek, strefa, pojemność, blokada), przydział bez przekroczenia pojemności, historia zmian, lista oczekujących, pakiety, wersjonowane warunki pobytu, nieobecności, dane awaryjne i kontakty właściciela.
- Instrukcje opieki w wersjach (szkic → zatwierdzenie), godziny, dni, wyjątki, osoba odpowiedzialna, potwierdzenie zapoznania.
- Zadania: z planów, ręczne, grupowe i cykliczne; wykonane / częściowo / pominięte z powodem, problemy, zdjęcia; jedno wykonanie na zadanie; zapis w historii konia i `DomainEvent`.
- Zdrowie: wpisy, korekty bez nadpisywania, załączniki, potwierdzanie zaleceń, przypomnienia. Bez diagnoz i dawek.
- Usługi: katalog → zamówienie → akceptacja → zadania → wykonanie.
- Komunikacja: prywatne, grupy, ogłoszenia z potwierdzeniem, wątki konia i zamówienia, załączniki, zgłoszenia i moderacja, blokady, skrzynka powiadomień.
- Worker (`apps/api/src/worker.ts`): e-maile z ponawianiem, zadania dnia, eskalacja zaległych, przypomnienia zdrowotne.
- Przyjęcie konia dodaje właściciela do ośrodka jako klienta bez uprawnień.

### Kontrole E03 (25.12.2026)

| Komenda | Wynik |
|---|---|
| `prisma migrate deploy` (`stable_care`) | OK |
| `pnpm typecheck`, `pnpm build` | OK |
| `node scripts/smoke-e03.mjs` | 7/7 (przyjęcie → instrukcja → zadanie → wykonanie → właściciel; uprawnienia; równoległy boks i potrójne potwierdzenie) |
| Przeglądarka 1280/390 px | boks → instrukcja → zadanie → „Dzisiaj” → zdrowie → wiadomość → powiadomienia: OK |
| Worker + Mailpit | wysyła e-maile |

### Ograniczenia E03

- Brak push (później). Wątek zadania ma API, bez przycisku w UI.
- Boks przypisuje się z karty konia; nie ma graficznego planu boksów.
- Ekrany niesprawdzone na urządzeniu Android/iOS.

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
