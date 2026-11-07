# Turnieje indywidualne Cross-IMP

## Zasady

Nowy turniej ma 2–8 stołów (8–32 graczy, po 4 na stół) i od 1 do (liczba graczy − 1) rund. Ruch indywidualny **Whist** nie jest klasycznym Mitchellem: w pełnych siedmiu rundach każdy ma każdego za partnera dokładnie raz i za przeciwnika dwa razy. Schemat jest sprawdzany testami dla wszystkich miejsc. Kierunki par i numery stołów są zmieniane według planu; nie wszyscy muszą fizycznie zmieniać stół w każdej rundzie. Inne liczby stołów są jawnie odrzucane, a nie obsługiwane niezweryfikowanym algorytmem.

Wszyscy grają ten sam zestaw rozdań w danej rundzie. Następna runda ma nowe numery i układy, więc uczestnik nie rozgrywa ponownie znanego rozdania. Liczba rozdań na rundę jest konfigurowalna. Przy realnych kartach organizator musi przygotować identyczne kopie układów dla obu stołów; aplikacja nie przestawia fizycznych kart.

Przed startem organizator generuje i sprawdza zapisane układy 52 różnych kart. Założenia są losowane raz dla każdego rozdania, zapisywane i wspólne dla obu stołów. Ponowne kliknięcie przygotowania nie regeneruje układów. Edycja jest możliwa tylko przed startem. W trakcie gry karty są ukryte nawet w odpowiedziach API, a pełne porównania i ranking uczestników są dostępne po zakończeniu. Organizator widzi wyniki i ranking na bieżąco.

## Obliczenia

1. Kontrakt, kontra/rekontra, rozgrywający, rzeczywista liczba lew i zapisane założenia określają podpisany wynik mały z perspektywy NS. Nie ma honorów.
2. Zapis NS porównuje się z zapisami NS **tego samego rozdania przy innych stołach**.
3. Każdą różnicę przelicza się osobno według tabeli WBF, następnie oblicza średnią tych IMP-ów (Average Cross-IMP). Nie przelicza się średniej punktów małych i nie porównuje NS z ujemnym EW przy tym samym stole.
4. Każdy z dwóch rzeczywistych graczy NS otrzymuje cały wynik NS, każdy EW — przeciwny. Partnerzy nie dzielą IMP-ów na pół. Ranking główny to suma, pomocniczo średnia na ocenione rozdanie i liczby rozdań zagranych/ocenionych. Podział NS/EW odnosi się do faktycznej pozycji w danym rozdaniu.

Przykład: 620 i 170 dają różnicę 450, czyli 10 IMP. Gdy są tylko dwa stoły, Average Cross-IMP jest po prostu tym jednym porównaniem. Kalkulator obsługuje również średnią wielu porównań.

### Domowy wyjątek: cztery pasy

Zgodnie z zatwierdzoną regułą platformy cztery pasy zapisują 0–0 i **zawsze 0 IMP dla wszystkich czterech graczy**, nawet jeśli pozostałe stoły mają inny wynik. Zero pozostaje punktem odniesienia dla innych stołów. Taki wynik liczy się jako zagrany i oceniony, także bez drugiego wyniku. Z tego powodu suma IMP-ów wszystkich stołów nie musi wynosić zero. Jest to jawna reguła domowa, nie standardowy wynik porównawczy za spasowanie.

Rozdanie przerwane nie daje punktów, nie jest punktem odniesienia i nie wchodzi do średniej. Brak wpisu pozostaje osobnym stanem. Zwykły kontrakt bez innego wyniku do porównania ma wynik IMP **nieobliczony**, nie zero. Remis porównania jest ocenionym zerem.

## Rundy, korekty, historia

Stół jest gotowy dopiero po rozstrzygnięciu wszystkich rozdań rundy. Globalny ruch następuje automatycznie po gotowości obu stołów. Ostatnia runda wymaga zatwierdzenia zakończenia przez organizatora. Wcześniejsze zakończenie jawnie oznacza brakujące rozdania jako przerwane i zamraża wyniki.

Zapis wyniku, korekta, usunięcie i przejście rundy są transakcyjne; blokada turnieju szereguje równoległe zapisy. Uprawnienia gracza wynikają z miejsca w **aktualnej rundzie**, nie ze stołu początkowego. Korekty wcześniejszych rund i przerwania obsługuje organizator. Każda korekta/usunięcie wymaga powodu; historia przechowuje poprzedni i nowy zapis. Ranking jest wyliczany na nowo z zapisów źródłowych, więc poprawki przeliczają również wyniki innych stołów.

Historyczne turnieje pozostają oznaczone jako historyczne, bez wymyślania im układów kart lub reinterpretacji ich punktacji. Nie można już tworzyć nowych turniejów w starych trybach. Moduły AI zostały usunięte; statystyki i eksport nie korzystają z modeli językowych.

## Źródła i weryfikacja

- WBF, *Laws of Duplicate Bridge*, przepisy 77 i 78B: https://www.worldbridge.org/regulations/2017-laws-of-duplicate-bridge
- Average Cross-IMP, opis i przykłady: https://www.cambridge.bridge-club.org/ximps
- EBU, ruchy par i różnica względem ruchu indywidualnego: https://www.ebu.co.uk/documents/cmh/Club%20Duplicate%20Pairs.pdf

Testy: `pnpm --filter @workspace/api-server exec tsx --test src/tests/duplicate.test.ts`.
Testy bazy wycofują swoje transakcje. Test równoległych zapisów tworzy własny tymczasowy turniej i usuwa wyłącznie jego dane w sekcji `finally`, bez zmiany danych użytkowników.
