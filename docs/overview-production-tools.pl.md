# GameWeld · Narzędzia produkcyjne w Przeglądzie

Projekt do implementacji · wersja 1 · punkt odniesienia `cfa909f` · [Otwórz interaktywną makietę](overview-production.html)

**Decyzja projektowa.** Zachowujemy obecny Przegląd jako ekran startowy. Dodajemy w nim cztery widoki odpowiadające na pytania producenta. Wszystkie korzystają z czynności, które zespół już wykonuje w GameWeld. Jedynie symulacja tempa wymaga wskazania porównywalnych warstw. Wybór służy wyłącznie osobie oglądającej wynik.

Nie wprowadzamy obowiązkowych pól, estymacji, terminów, sprintów, ocen ludzi ani automatycznych zmian Backlogu. Warstwa oznacza jeden element Backlogu. Każdy pomiar podaje jednostkę i populację. Liczba zadań nie jest miarą nakładu pracy.

## 1. Układ i pytania użytkownika

| Widok PL / EN | Co użytkownik chce ustalić | Narzędzia | Następna czynność |
| --- | --- | --- | --- |
| Stan projektu / Project status | Jak wygląda gra dzisiaj? | Dotychczasowe liczniki, priorytety, rodzaje zadań i mapa | Otworzyć element z mapy |
| Zakres / Scope | Czy ubywa tego, co uznajemy za konieczne? | **5.** Bilans Must Have, dwie linie i rozbicie zmiany | Obejrzeć warstwy, które weszły lub wyszły, i rozważyć priorytety |
| Przepływ / Flow | Jak często akceptujemy warstwy i gdzie czekają? | **1.** Akceptacje tygodniowo, **2.** czas do akceptacji, **3.** wiek aktywnych, **4.** oczekiwanie na akceptację | Wybrać tydzień lub przejść do najdłużej czekającej warstwy |
| Zmiany / Changes | Skąd bierze się dodatkowa praca? | **6.** Nowe zadania od aktywacji, **7.** ponowne otwarcia, **8.** udział ukończeń poza zakresem Tablicy | Obejrzeć dopisane zadania i ustalić, czy zmienił się cel warstwy |
| Tempo treści / Content pace | Ile podobnych elementów mieści się w pozostałym czasie? | **9.** Dobór próbki i symulacja na podstawie pierwszych akceptacji | Zmienić próbkę lub dostępny czas i porównać wynik z planem |

Numeracja nawiązuje do pierwotnej listy dziewięciu wskaźników. W interfejsie używamy nazw bez numerów. Rozdzielamy dwa znaczenia słowa „zakres”. Must Have to priorytet w Backlogu, a zakres Tablicy to aktualnie wybrane warstwy wszystkich priorytetów. Zespół może używać Must Have dla kamienia milowego lub premiery. Wykres nie przypisuje mu samodzielnie daty ani celu.

### Nawigacja i hierarchia

- Pod nagłówkiem Przeglądu umieścić lokalną nawigację. Bez zmiany głównego menu. Adres bazowy `/projects/:projectId/overview` otwiera stan projektu. Pozostałe widoki mają parametry `?view=scope|flow|changes|pace&weeks=4|8|12`. Obsłużyć Wstecz. Nieznany widok wraca do stanu projektu, błędna liczba tygodni w UI do 8.
- U góry zakres dat i strefa, poniżej maksymalnie trzy wyniki, wykres lub lista, następnie szczegóły. Etykieta „Teraz / Now” oznacza stan z chwili odczytu. Zmiana liczby tygodni nie filtruje tych wierszy.
- Wybranie tygodnia zmienia odczyt pod wykresem i listę zdarzeń tego tygodnia. Podsumowania całego okresu pozostają stałe. Domyślnie zaznaczyć ostatni tydzień. Po zmianie zakresu zachować wybraną datę, jeżeli nadal jest widoczna.
- Szczegóły otwierają się pod panelem. Widać tytuł, datę, rodzaj zmiany i wartość przed oraz po, jeśli dotyczy. Kliknięcie nazwy prowadzi do istniejącego `../breakdown/:itemId`. Dla archiwum pokazać etykietę i pominąć niedostępną akcję. Nie wyświetlać nazwisk, komentarzy ani powodów odrzucenia. Przy wyniku „Teraz” wiersze mają datę rozpoczęcia aktualnego stanu.
- Przy każdym wskaźniku link „Jak to liczymy? / How is this calculated?” rozwija definicję, jednostkę, zakres i liczbę wykluczonych pomiarów. Unikamy progów typu „zbyt wolno”. Przyczyny ocenia zespół.
- Ekran szeroki korzysta z istniejących paneli i kolorów Przeglądu. Na telefonie przyciski zawijają się, liczby i opisy układają pionowo, a daty pod wykresem zastępuje wybór tygodnia. Zawsze dostępne są tabela, obsługa klawiaturą i tekstowy odczyt zaznaczenia. Rozróżnienie serii linią przerywaną, pozycją i tekstem. Formatowanie dat, liczb i odmiana jednostek zgodne z PL/EN.

**Granice makiety.** Otwórz lokalny plik w przeglądarce. Startuje w „Zakresie”, zawiera skrót starego ekranu, przykładowe dane po polsku i wybrane przypadki z fikcyjnego Lanternfall. Można zmieniać okres, zaznaczyć tydzień, rozwinąć tabele, zmieniać próbkę i horyzont. Połączenie z API, historia konkretnych kart, uprawnienia, pełna lista kandydatów, lokalizacja EN i obsługa błędów należą do wdrożenia. Źródłem reguł jest ten dokument.

## 2. Czas, kompletność i znaczenie liczb

- Domyślnie 8 ostatnich **pełnych** tygodni od poniedziałku 00:00 do następnego poniedziałku 00:00 w strefie IANA z przeglądarki. Użytkownik może wybrać 4 lub 12. Bieżący, niepełny tydzień nie obniża średniej. Dla czasu zespołowego można później dodać wybór wspólnej strefy. Na start pokazujemy nazwę strefy obok dat.
- Serwer ustala jedno `asOf`. Wszystkie przedziały są lewostronnie domknięte `[from,to)`. Stan na granicy jest stanem **przed** zdarzeniami z tej granicy. Wyliczać kolejne poniedziałki w kalendarzu lokalnym, również przy zmianie czasu. Czasy trwania liczyć różnicą chwil UTC, z weekendami i nocami. Doba oznacza 24 h. Nie są to roboczogodziny.
- Mediana ze wszystkich kwalifikujących się obserwacji w okresie, dla parzystej próby średnia z dwóch środkowych. Nie uśredniać median tygodniowych. Pokazać liczebność `n` i liczbę pominiętych obserwacji. Brak próby daje „—”. Wartości poniżej godziny w minutach, dłuższe w godzinach lub dniach, zaokrąglenie dopiero przy prezentacji.
- Pełny tydzień z potwierdzonym brakiem zdarzeń ma zero. Tydzień przed założeniem projektu, z niepełną historią lub nieznanym stanem ma lukę i opis. Nie łączyć linii przez lukę. Dla sum cząstkowych podać np. „Dane z 6 z 8 tygodni”. Zmianę między początkiem i końcem pokazać tylko dla znanych granic, a rozbicie na przyczyny tylko przy pełnej historii między nimi.
- Każde narzędzie ma niezależne pokrycie danych. Import może uniemożliwić odtworzenie zakresu, choć daty późniejszych akceptacji pozostają poprawne. Nie uznawać daty utworzenia warstwy za jej aktywację. Nie wnioskować o historii z nazw własnych kolumn.
- Wszystkie widoki historyczne obejmują zdarzenia również dla później zarchiwizowanych warstw. „Teraz” pomija zarchiwizowane warstwy i tablice. Cofnięcie akceptacji nie usuwa pierwotnej obserwacji. Późniejsze zmiany priorytetu nie przepisują wcześniejszych tygodni.

## 3. Zakres · bilans Must Have (5)

**Odczyt.** Pierwsza linia pokazuje wszystkie niezarchiwizowane warstwy Must Have w danej chwili, druga zaakceptowane spośród nich. Odstęp to liczba pozostałych, łącznie z „Do przeglądu”. Obie linie mają wspólną oś od zera. W tabeli dodatkowo tygodniowa zmiana liczby pozostałych. U góry liczba pozostałych na ostatniej granicy oraz zmiany zakresu i liczby gotowych w całym okresie.

Dla każdej warstwy przed i po zdarzeniu policzyć dwa wskaźniki 0/1. `M = istnieje && !archived && category === 'must'`. `D = M && maWażnąAkceptację`. Sumy dają `total` i `done`. Dla każdego przejścia liczyć wyłącznie różnice stanu.

| Zdarzenie | Δ total | Δ done | Δ pozostało |
| --- | ---: | ---: | ---: |
| Utworzenie, przywrócenie lub wejście otwartej warstwy do Must Have | +1 | 0 | +1 |
| Wyjście lub archiwizacja otwartej warstwy | −1 | 0 | −1 |
| Akceptacja w Must Have | 0 | +1 | −1 |
| Unieważnienie akceptacji w Must Have | 0 | −1 | +1 |
| Wejście zaakceptowanej warstwy do Must Have | +1 | +1 | 0 |
| Wyjście zaakceptowanej warstwy z Must Have | −1 | −1 | 0 |
| Zmiana kolejności lub przejście otwarta ↔ do przeglądu | 0 | 0 | 0 |

Bilans wyjaśnia zmianę. `pozostało = total − done`. `Δtotal = wejścia − wyjścia`. `Δdone = akceptacje − wznowienia + wejścia gotowych − wyjścia gotowych`. Wejścia i wyjścia obejmują gotowe. Panel przyczyn rozdziela utworzenia, zmianę priorytetu, archiwizację i przywrócenie. Przesunięcie gotowej warstwy do Must Have nie daje dodatkowej akceptacji.

**Przykład kontrolny makiety, 26.10–20.12.2026.** Początek 55 warstw, w tym 31 gotowych. Dochodzi 26, wychodzi 6, wszystkie nieukończone. Zespół akceptuje 21 w Must Have, 4 akceptacje tracą ważność. Koniec 75 warstw, w tym 48 gotowych. Zostało 27 wobec 24 na początku. Zakres wzrósł o 20, liczba gotowych o 17. To powód do sprawdzenia nowych zobowiązań, choć zespół regularnie kończy pracę.

## 4. Przepływ · odbiory i kolejki (1–4)

| Miara | Początek i koniec pomiaru | Prezentacja i przypadki brzegowe |
| --- | --- | --- |
| 1. Akceptacje / Acceptances | Każdy wiersz `acceptances` z `accepted_at` w tygodniu, wszystkie priorytety. Pierwszą akceptację ustalić w całej historii warstwy. | Słupek rozdziela pierwsze i kolejne akceptacje. Suma liczy zdarzenia. Wiersz szczegółów podaje kolejny numer odbioru. |
| 2. Czas do akceptacji / Time to acceptance | Od ostatniego wejścia do zakresu Tablicy, które wciąż trwało w chwili akceptacji, do tej akceptacji. Próbę przypisać do tygodnia końca. | Mediana i n. Ponowne wejście zaczyna nowy pomiar. Wcześniejsze wycofane odcinki nie wchodzą. Akceptacja bez aktywacji liczy się w 1, wypada z 2 z uzasadnieniem. |
| 3. Wiek aktywnych warstw / Time in scope | `asOf − workboard_scope.added_at` tylko dla aktywnej Tablicy. Obejmuje również czekające na przegląd. | Lista malejąco według wieku, następnie według ID. Obok priorytet, stan i czas oczekiwania. Zadanie poza zakresem nie aktywuje warstwy. |
| 4. Oczekiwanie na akceptację / Review wait | Ostatnie nieprzerwane `ready_for_review → done`, od wejścia do gotowości do akceptacji. Dla aktualnie gotowych od wejścia do `asOf`. | Mediana zakończonych oczekiwań i osobna kolumna bieżących. Kolejka obejmuje też gotowe warstwy poza Tablicą. Wyświetlić raz każdą warstwę, również gdy pasuje do obu list. |

Czas oczekiwania może zawierać czas pracy osoby sprawdzającej. Jest częścią cyklu, o ile oba przedziały się pokrywają. Nie dodawać median. Sam komentarz odrzucenia `item.rejected` nie zmienia stanu. Dopiero przejście do `open` zamyka niezaakceptowaną próbę. Kolejne `item.ready_for_review` rozpoczyna nową. Dla bieżącej kolejki udostępnić sortowanie po czasie oczekiwania, brak pomiaru na końcu.

**Granice cyklu.** Wejście `scope.added` identyfikuje parę warstwa i tablica. Wyjście zamykają `scope.removed`, archiwizacja tablicy, archiwizacja warstwy lub akceptacja. Nie używać wpisu z `wasInScope=false` jako dowodu aktywacji. Przy akceptacji najpierw pobrać otwarty odcinek, dopiero potem go zamknąć. Automatyczne usunięcie z zakresu w tej samej transakcji nie tworzy drugiego pomiaru. Do obliczeń sięgać przed początek okna.

## 5. Zmiany · odkryta praca i wyjątki (6–8)

**6. Zadania dopisane od aktywacji / Tasks added since activation.** Dla każdej obecnie aktywnej warstwy liczyć różne ID z `task.created`, których `next.itemId` wskazuje tę warstwę, od bieżącego `scope.added` do teraz. Przy tej samej chwili rozstrzyga kolejność zdarzeń. To liczba utworzeń brutto. Późniejsze usunięcie lub przeniesienie zadania jej nie zmniejsza. W szczegółach zaznaczyć takie przypadki. Zadanie przeniesione z innej warstwy, przywrócone lub ponownie otwarte nie jest nowym zadaniem. Wiersze posortować malejąco po liczbie dopisanych. Przycisk otwiera listę konkretnych dopisków. Wzrost może wynikać z lepszego rozpoznania pracy.

**7. Ponownie otwarte / Reopened after acceptance.** W okresie liczyć różne `item_id`, dla których `acceptances.invalidated_at` należy do okresu. Obok liczba wszystkich unieważnień. Dwa powroty tej samej warstwy dają 1 warstwę i 2 zdarzenia. Suma tygodniowych unikalnych warstw może zawyżyć wynik okresu. W tabeli tygodniowej pokazywać liczbę zdarzeń. Odrzucenie przed pierwszą akceptacją nie liczy się. Lista prowadzi do ponownego zbadania celu warstwy.

**8. Ukończenia poza zakresem / Out-of-scope completions.** Jednostką jest przejście zadania z nieukończonego do ukończonego na aktywnej Tablicy. Liczy się status rodzica w chwili ukończenia. Kolejne ukończenie po ponownym otwarciu jest nowym zdarzeniem. `udział = poza / (w zakresie + poza)`. Pokazać licznik, mianownik i udział z jednym miejscem po przecinku. Oddzielnie podać ukończenia bez Tablicy i nieznane. Bez mianownika pokazać „—”. To przybliżenie struktury wykonanej pracy według liczby ukończeń. Nie mierzy czasu, kosztu ani naruszeń zasad.

W obecnej bazie `task_placements.entered_as_exception` nie wystarcza do ustalenia stanu przy ukończeniu. Rodzic mógł już wejść do zakresu lub go opuścić. Przy wdrożeniu rozszerzyć `next` zdarzenia `task.completed` w [setTaskCompleted](../apps/api/src/routes/tasks.ts) o `itemId`, `boardId: UUID | null` i `scopeAtCompletion: 'in' | 'out' | 'off_board'`. W transakcji pod istniejącymi blokadami odczytać bieżące umieszczenie na aktywnej tablicy i członkostwo rodzica w jej zakresie. Obsłużyć ruch do Done i polecenie ukończenia z Podziału. Wcześniejsze zdarzenia bez pola są nieznane. Dla niepełnego okresu wyświetlić „Dane częściowe”, liczbę nieznanych i proporcję wyłącznie wśród rozpoznanych ukończeń na Tablicy. Nie uzupełniać historycznych braków bieżącą flagą.

## 6. Tempo treści · lokalna symulacja (9)

1. Pokaż listę warstw z pierwszą akceptacją w okresie. Domyślnie żadna nie jest zaznaczona. Sortuj według daty, dodaj wyszukiwanie tytułu. Oznacz późniejsze otwarcie lub archiwizację. Użytkownik ocenia porównywalność, np. wybiera wszystkie zwykłe poziomy tego samego typu, pomijając bossów i samouczek.
2. Zaznaczenie przechowuj lokalnie jako zbiór ID w pamięci widoku dla projektu. Wyszukiwanie nie zmienia wyboru. Po zmianie okresu liczy się przecięcie zaznaczenia z aktualną próbką. Powrót do dłuższego okresu przywraca pasujące pozycje. Zmiana projektu lub utrata dostępu czyści wybór. Brak nowych etykiet, typów warstw i zapisów w projekcie.
3. `tempo = liczba wybranych pierwszych akceptacji / liczba pełnych tygodni obserwacji`. Uwzględnij tygodnie z zerem. `scenariusz = tempo × tygodnie dostępne na produkcję`. Horyzont 1–24 pełne tygodnie, krok 1, start 6. Użytkownik wpisuje czas po odjęciu rezerwy na stabilizację. Nie zaokrąglać tempa przed mnożeniem.
4. Pokazać próbkę, tempo i wynik z maksymalnie dwoma miejscami po przecinku. Wartość ułamkowa to ekwiwalent zakresu. Podać założenia o podobnej złożoności, zespole i czasie na inne prace. Ostrzec przed wyborem samych szybko ukończonych warstw i nieuwzględnieniem dużej pracy w toku. Nie podawać daty premiery ani prawdopodobieństwa sukcesu.
5. Przy mniej niż 3 porównywalnych warstwach lub mniej niż 4 pełnych tygodniach pozostawić liczebność i ukryć ekstrapolację. Gdy historia pierwszych akceptacji w wybranym oknie ma lukę, zaproponować krótsze pełne okno. Progi i domyślny horyzont to parametry prezentacji, a nie wymogi metody ani gwarancja statystyczna.

**Przykład z makiety.** Wybrano Doki, Wieżę, Kuźnię i Kryptę. Cztery pierwsze odbiory w osiem tygodni dają 0,5 warstwy tygodniowo. Sześć tygodni na produkcję oznacza ekwiwalent trzech podobnych warstw. Odznaczenie Doków daje 2,25. Po przełączeniu na cztery tygodnie zostają tylko dwie wybrane warstwy i wynik zostaje ukryty.

## 7. Dane i sposób obliczeń

### Źródła w repozytorium

| Źródło | Wykorzystanie | Ograniczenia |
| --- | --- | --- |
| [Obecny endpoint Overview](../apps/api/src/routes/overview.ts) i [OverviewPage](../apps/web/src/pages/OverviewPage.tsx) | Stan bieżący, istniejące liczniki i mapa | Nie zawiera historii. Zachować istniejący kontrakt i koszty wejścia na ekran startowy. |
| [Schemat](../apps/api/migrations/0001_mvp_schema.sql), [akceptacje](../apps/api/src/routes/acceptance.ts) | Daty akceptacji i unieważnienia, aktualny zakres i daty wejścia | Akceptować można również poza Tablicą. Przyjęta warstwa opuszcza aktywny zakres. |
| [Backlog](../apps/api/src/routes/backlog.ts), [Tablica](../apps/api/src/routes/board.ts), [gotowość](../apps/api/src/services/readiness.ts) | `item.created`, `item.recategorized`, `item.archived`, `item.restored`, `scope.added`, `scope.removed`, `board.archived`, `item.ready_for_review`, `item.reopened` | `item.reopened` bywa przejściem z gotowości do pracy. Sprawdzić stan poprzedni. Dla archiwizacji porównać obie wartości `archived`. |
| [Zadania](../apps/api/src/routes/tasks.ts), [Tablica](../apps/api/src/routes/board.ts), [wnioski](../apps/api/src/routes/requests.ts) | `task.created.next.itemId` we wszystkich trzech ścieżkach oraz `task.completed` | Potrzebne dodatkowe pole przy ukończeniu dla miary 8. |
| [Import](../apps/api/src/routes/transfer.ts), [przykładowe dane](../scripts/populate-large.mjs) | Import generuje zbiorcze `project.imported`. Generator modyfikuje daty. | Nie symulować poprzednich aktywacji ani odbiorów z Trello. Dane demonstracyjne wymagają osobnego sprawdzenia kolejności zdarzeń. |

### Algorytm serwerowy

1. Odczytać bieżące stany i fakty w jednej transakcji tylko do odczytu z izolacją `REPEATABLE READ`. Każde zapytanie ograniczyć do projektu, także złączenie `acceptances` przez `backlog_items.project_id`. Pobierać tylko potrzebne kolumny. Agregacji nie budować z kolejnych stron publicznego dziennika w przeglądarce.
2. **Zakres.** Zacząć od stanu bieżącego wszystkich warstw, również archiwalnych. Cofnąć fakty od teraz do początku okna, włącznie z niepełnym bieżącym tygodniem. Odtworzyć na każdej granicy istnienie, priorytet, archiwizację i ważność akceptacji. Cofnięcie `item.created` usuwa istnienie, `item.recategorized` przywraca `previous.category`, archiwizacja i przywrócenie odtwarzają `previous.archived`. Wsteczna rekonstrukcja nie wymaga odczytu wszystkich dawnych opisów. Bilans prezentować ze znakami w kierunku czasu do przodu.
3. **Kolejność.** Dla zmian tej samej warstwy używać `activity.id` jako rozstrzygnięcia kolejności zapisów, a `created_at` do przypisania czasu. Sprawdzić ciągłość wartości przed i po. Źródłem czasu i liczby odbiorów jest `acceptances`, a `item.accepted` i `item.reopened` z poprzednim stanem `done` porządkują je względem pozostałych zdarzeń. Parować po warstwie, rodzaju i chwili, bez podwójnego zliczania. Na granicy B akceptacja jest aktywna tuż przed B, jeśli `accepted_at < B` i `invalidated_at IS NULL OR invalidated_at >= B`. Przy niejednoznaczności zachować pewne sumy, oznaczyć lukę w rozbiciu.
4. **Cykle i kolejki.** Dla warstw zaakceptowanych w oknie i dzisiejszych kandydatów pobrać także ostatnie potrzebne zdarzenia sprzed okna. Łączyć zbiorczo po ID, bez zapytania dla każdego wiersza. Obsłużyć zamknięcie tablicy po `boardId`. Brak początku, sprzeczna kolejność lub ujemna długość oznaczają wykluczenie z mediany z komunikatem o pokryciu. Akceptacje numerować przed zawężeniem zakresu dat. Czas bieżącej aktywacji można pobrać bezpośrednio z `workboard_scope.added_at`.
5. **Luki.** Wsteczna rekonstrukcja jest pewna do pierwszego nieodwracalnego zdarzenia. Przy imporcie bez listy ID i stanu początkowego przerwać zależne wyliczenia wstecz w chwili importu. Wcześniejsze granice pozostawić nieznane. Przyszłe importy mogą dopisywać minimalne fakty utworzenia każdej warstwy z momentem wejścia do GameWeld. Dla źródła bez wiarygodnego początku pomiarów dać możliwość wyświetlenia samego stanu obecnego. Walidować zgodność ostatecznego stanu z bazą. Nie obiecywać wykrycia całkowicie niezarejestrowanych zmian.
6. **Koszt.** Użyć istniejących indeksów `activity(project_id, created_at)` i `activity(entity_type, entity_id, created_at)`. Zmierzyć zapytania dla 12 tygodni oraz długich cykli. Dopiero po pomiarach rozważyć indeks `acceptances(item_id, accepted_at)` i indeks częściowy zdarzeń produkcyjnych. Nie utrzymywać drugiej bazy historii. Pierwsze wdrożenie nie wymaga nowej tabeli etykiet ani harmonogramu zadań w tle.

## 8. Proponowany kontrakt API

Zachować `GET /api/projects/:projectId/overview`. Dodać jeden odczyt zbiorczy na wybrany widok i odczyt stronicowanych szczegółów. Oba wymagają [uprawnienia](../packages/domain/src/roles.ts) `project.history` przez `projectRoute`, jak [historia](../apps/api/src/routes/history.ts). Obserwator nadal widzi obecny Przegląd z `project.view`. Ukryć nowe odnośniki i egzekwować odmowę na serwerze. To ostrożna decyzja dla pierwszej wersji, ponieważ z wyników można odtworzyć część historii. Ewentualny dostęp obserwatora do agregatów wymaga osobnej decyzji.

```http
GET /api/projects/:projectId/overview/production?view=scope&weeks=8&tz=Europe%2FWarsaw
GET /api/projects/:projectId/overview/production/details?metric=must_enter&week=2026-12-14&weeks=8&tz=Europe%2FWarsaw&limit=50
```

- `view` wymagane, `weeks` domyślnie 8, `tz` zweryfikowane IANA, przy braku UTC. Serwer odrzuca błędne wartości kodem 400. UI wysyła wykrytą strefę. Daty graniczne w odpowiedzi jako ISO 8601 UTC, klucz tygodnia jako lokalny poniedziałek `YYYY-MM-DD`. Stosować parametryzowane zapytania.
- W szczegółach `metric` należy do zamkniętej listy poniżej. Opcjonalny `week` ogranicza wynik do jednego poniedziałku w oknie. Dla `added_now` wymagane `itemId` z tego projektu, bez tygodnia. Dla `pace_candidates` opcjonalne wyszukiwanie `q` po tytule, maks. 100 znaków. `limit` od 1 do 100, domyślnie 50. Nieprzezroczysty kursor z ostatnią parą czasu i stabilnego ID, porządek malejący. Weryfikować zgodność z projektem i filtrami. Po zmianie danych rozpocząć od pierwszej strony.
- Wspólny format roboczy TypeScript. `null` sygnalizuje brak wiarygodnej wartości, a zero jest wynikiem pomiaru. `missing` obejmuje obserwacje bez początku lub ze sprzecznymi danymi.

```ts
type Moment = string
type Week = string
type Count = number | null
type Duration = { medianSeconds: number | null, n: number, missing: number }
type Scope = {
  total: Count, done: Count, entered: Count, left: Count,
  enteredDone: Count, leftDone: Count, accepted: Count, reopened: Count
}
type Flow = { first: Count, repeat: Count, cycle: Duration, review: Duration }
type Changes = {
  reopenedItems: Count, invalidations: Count, inScope: Count,
  outOfScope: Count, offBoard: Count, unknown: Count
}
type NowItem = {
  itemId: string, title: string, category: MoscowCategory, state: ItemState,
  inScope: boolean, activeSince: Moment | null, readySince: Moment | null,
  createdSinceActivation: Count
}
type Series<T> = { period: T, weeks: Array<{ week: Week, values: T }> }
type Report = {
  asOf: Moment, tz: string, from: Moment, to: Moment, weeksRequested: 4 | 8 | 12,
  gaps: Array<{ metric: string, week: Week | null,
    reason: 'before_project' | 'import' | 'missing_event' | 'unknown_scope' | 'bad_order' }>
} & (
  | ({ view: 'scope', opening: { total: Count, done: Count } } & Series<Scope>)
  | ({ view: 'flow', now: NowItem[] } & Series<Flow>)
  | ({ view: 'changes', now: NowItem[] } & Series<Changes>)
  | { view: 'pace', completeWeeks: number, candidates: Details }
)
type Metric = 'must_enter' | 'must_leave' | 'must_accept' | 'must_reopen'
  | 'first' | 'repeat' | 'cycle' | 'review' | 'added_now' | 'invalidations'
  | 'in_scope' | 'out_of_scope' | 'off_board' | 'unknown' | 'pace_candidates'
type Details = {
  asOf: Moment, nextCursor: string | null, total: number,
  rows: Array<{ id: string, metric: Metric, at: Moment, itemId: string | null,
    title: string | null, archived: boolean, taskId?: string, taskTitle?: string,
    before?: string, after?: string, durationSeconds?: number, acceptanceNo?: number }>
}
```

W `Scope` pola `total` i `done` są stanami końcowymi, pozostałe liczą zdarzenia w przedziale. `period` liczyć dla całego okresu, w szczególności nie sumować stanów, median ani tygodniowych liczebności unikalnych warstw. Dla `flow.now` zwrócić sumę zbiorów aktywnych i czekających, dla `changes.now` tylko aktywne. Szczegóły brakujących danych mogą nie mieć rodzica. Do pól `before` i `after` trafiają jedynie dozwolone kody stanu lub priorytetu. Nie zwracać surowego JSON dziennika. Dla symulacji klient trzyma zbiór zaznaczonych ID także między stronami, razem z tygodniem pierwszej akceptacji. Ponownie zweryfikować wybór po odświeżeniu danych, przed wyświetleniem wyniku.

### Stany interfejsu i odświeżanie

| Sytuacja | Tekst PL / EN i zachowanie |
| --- | --- |
| Projekt bez pełnego tygodnia | „Pierwszy pełny tydzień jeszcze się nie zakończył” / “No full week yet”. Zachować listy bieżące. |
| Pełny okres bez odbiorów | „Brak akceptacji w tym okresie” / “No acceptances in this period”. Liczba 0, czasy „—”. |
| Brak aktywnej tablicy | „Brak aktywnej tablicy” / “No active Workboard”. Pokazać gotowe poza Tablicą i historię. |
| Niepełne źródło | „Dane częściowe” / “Partial data”. Wskazać daty, liczbę wykluczeń lub brakujące zdarzenie. |
| Błąd pobrania | „Nie udało się pobrać danych. Spróbuj ponownie” / “Could not load data. Try again”. Zachować poprzedni wynik tylko przy tym samym projekcie, filtrach i prawach, z oznaczeniem czasu. |
| Za mała próba | „Wybierz co najmniej trzy porównywalne warstwy” / “Select at least three comparable layers”. Pokazać liczebność, bez prognozy. |

W [OverviewPage](../apps/web/src/pages/OverviewPage.tsx) oddzielić dotychczasową treść od kontenera nawigacji. Pobierać tylko wybrany widok. Klucz odczytu obejmuje projekt, uprawnienia, widok, tygodnie i strefę. Reagować na `dataVersion`, `useLocalDay()`, powrót karty na pierwszy plan i zmianę strefy. Łączyć serie odświeżeń, anulować stare zapytania, zachować zaznaczoną datę i fokus. Wylogowanie, cofnięcie dostępu i zmiana projektu usuwają wcześniejsze wyniki bezzwłocznie.

## 9. Plan wdrożenia i odbioru

| Kolejność | Zakres prac | Warunek odbioru |
| --- | --- | --- |
| A. Zapis danych | Rozszerzyć `task.completed`, sprawdzić ścieżki utworzenia i unieważnienia, dodać kontrolowaną historię testową. | Zdarzenia po wdrożeniu rozróżniają trzy przypadki, starsze mają status nieznany. Rozpocząć zbieranie przed pracą nad wykresami. |
| B. Zakres i przepływ | Czyste funkcje agregujące, odczyt PostgreSQL, schematy, trasy i szczegóły. Lokalna nawigacja, widoki 1–5, obie wersje językowe, wykresy i tabele. | Bilans i mediany zgadzają się z historią testową. Stary Przegląd działa bez dodatkowych wywołań. |
| C. Zmiany | Dopiski, unieważnienia, ukończenia poza zakresem. | Wskaźniki 6–8 pokazują pokrycie. Wyniki można prześledzić do warstw. |
| D. Tempo treści | Wybór kandydatów, przeliczanie scenariusza w kliencie, ostrzeżenia. | Miara 9 działa bez zapisu, zachowuje wybór między stronami, nie podwaja wznowień. |

**Miejsca zmian.** Typy w `packages/domain/src/api.ts`, schematy w `apps/api/src/schemas.ts`, nowe agregacje w `apps/api/src/services/productionOverview.ts`, trasy obok `routes/overview.ts`, rejestracja i OpenAPI według wzorca projektu. Po stronie klienta `apps/web/src/api.ts`, `pages/OverviewPage.tsx`, osobne komponenty widoków, istniejący `ScrollableTable`, teksty w `i18n/pl/overview.ts`. Wykresy można zbudować z responsywnego SVG i istniejących zmiennych CSS. Nie zakłada się nowej zależności.

### Przypadki testowe

| Test | Dane i oczekiwany wynik |
| --- | --- |
| Bilans z makiety | 8 tygodni. Zakres 55 → 75, gotowe 31 → 48, pozostało 24 → 27. Wszystkie priorytety dają 25 pierwszych i 3 kolejne odbiory. Mediany wynoszą 8 dni i 24 h. Poza zakresem 20 ze 173, czyli 11,6%. |
| Zmiana priorytetu gotowej warstwy | Wejście do Must Have daje +1 do obu linii, zero nowych odbiorów. Archiwizacja odwraca oba przyrosty. Przywrócenie odtwarza stan. |
| Granica tygodnia | Zdarzenie o północy w poniedziałek należy do nowego tygodnia. W Europe/Warsaw sprawdzić tydzień zmiany czasu z 167 lub 169 godzinami. |
| Zmiana Tablicy | Wejście w poniedziałek, archiwizacja tablicy w środę, ponowne wejście w piątek o 09:00 i odbiór w sobotę o 11:00. Cykl 26 h. Samo przeniesienie zadania poza zakres nie rozpoczyna cyklu warstwy. |
| Gotowość i odrzucenie | Gotowa o 09:00, komentarz odrzucenia o 10:00, akceptacja o 12:00 daje 3 h. Jeżeli po komentarzu otwarto zadanie i ponownie osiągnięto gotowość o 11:30, wynik to 30 min. |
| Odbiór bez aktywacji | Akceptacja liczy się do przepływu. Czas cyklu „—”, jedno pominięcie. Znane oczekiwanie liczy się niezależnie. |
| Ta sama warstwa wraca dwa razy | Trzy akceptacje i dwa unieważnienia jednej warstwy dają 1 pierwszy odbiór, 2 kolejne, 1 ponownie otwartą warstwę, 2 wznowienia i 1 kandydata do próbki. |
| Dopiski | Podczas aktywacji dodano dwa zadania, jedno później usunięto, trzecie przeniesiono z innej warstwy. Wynik +2. Po wycofaniu i ponownym wejściu bez nowych zadań wynik 0. |
| Wyjątki | Zadanie weszło jako wyjątek, rodzic wszedł do zakresu przed ukończeniem. Wynik „w zakresie”. Odwrotna kolejność przy zachowaniu karty daje „poza”. Przy 3 w zakresie, 1 poza, 2 bez Tablicy i 1 nieznanym wyświetlić 25%, 1/4 oraz ostrzeżenie o luce. |
| Próbka | Cztery wybrane w ośmiu tygodniach, horyzont 6, wynik 3. Horyzont 7 daje 3,5. Dwa wybrane blokują ekstrapolację. Wyszukiwanie i stronicowanie nie usuwają zaznaczeń. |
| Braki i dostęp | Import bez historii, pusty tydzień i nowy projekt mają trzy różne stany. Obserwator ma dotychczasowy ekran, serwer odmawia obu nowych odczytów. ID obcego projektu nie ujawnia danych. |
| Regresja UI | Widoki 320, 390, 768 i 1366 px, PL/EN, oba motywy, zmiana widoku klawiaturą, odczyt tabeli bez wykresu, szybka zmiana filtrów i projektu. Wykonać testy API, e2e i porównania wizualne według mechanizmów repozytorium. |

Za zakończone wdrożenie uznać działanie powyższych przypadków na faktycznych zdarzeniach API. Makieta dokumentuje zachowanie i liczby kontrolne, nie zastępuje testów backendu.
