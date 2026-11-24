# Blacker

Bot wyłapujący najlepsze promocje na **elektronikę, zwłaszcza podzespoły komputerowe**, w polskich sklepach w listopadzie i w Black Week.
Zbiera ceny, liczy **realny rabat** (względem ceny Omnibus z 30 dni i własnej historii, a nie ceny przekreślonej),
a najlepszych kandydatów ocenia `claude-haiku-5-5`.

## Szybki start

```bash
pnpm install
pnpm test                                   # parsery, scoring, historia cen
pnpm scrape --dry-run                       # pobiera i ocenia oferty bez bazy
pnpm scrape --dry-run --source=pepper-hot   # tylko jedno źródło
pnpm scrape --ai-dry                        # jak dry-run + ocena AI 3 najlepszych (wymaga ANTHROPIC_API_KEY)
```

## Z bazą (Neon)

1. Załóż darmowy projekt na neon.tech, skopiuj `.env.example` do `.env` i wklej `DATABASE_URL`.
2. `pnpm db:push` tworzy tabele.
3. `pnpm scrape` zapisuje ceny i deale, a potem odpala ocenę AI (`--no-ai`, żeby ją pominąć).

## Dashboard (`apps/web`, Vercel)

Next.js czyta tę samą bazę co scraper: lista okazji z filtrami (widok LIVE z ostatnich 2 h odświeża się co minutę),
karta produktu z historią ceny i strona **Źródła** ze stanem adapterów.

- Lokalnie: `pnpm dev` (bierze `DATABASE_URL` z `.env.local` w katalogu głównym), potem http://localhost:3000.
- Na Vercelu: zaimportuj repo, ustaw **Root Directory** na `apps/web` i dodaj zmienne `DATABASE_URL`
  oraz `DASHBOARD_PASSWORD` (hasło do strony; nazwa użytkownika dowolna). Bez `DASHBOARD_PASSWORD` strona jest otwarta.
- `ENABLE_EXPERIMENTAL_COREPACK=1` każe Vercelowi użyć wersji pnpm z `packageManager`.

## Elektronika i podzespoły

Każda oferta dostaje kategorię z reguł słownikowych w `packages/core/src/category.ts` (bez kosztów AI):
najpierw podzespoły (karty graficzne, procesory, płyty główne, RAM, dyski, zasilacze, obudowy i chłodzenie),
potem laptopy, komputery, monitory, peryferia, sieć, smartfony, TV i audio, konsole i gry, inna elektronika.
Liczy się słowo, które w tytule pada najwcześniej („Laptop … RTX 4060” to laptop, „Zasilacz do komputera” to zasilacz).
Oferty „Poza elektroniką” nie trafiają do bazy (`electronicsOnly` w `config/sources.yaml`), a AI może poprawić kategorię.
Na dashboardzie filtr **Kategoria** ma pozycję „Podzespoły PC, wszystkie”, a kafelek „Podzespoły PC” prowadzi do niej.

## Aktualność ofert

Oferta znika z listy, gdy:
- **wygasła na Pepper**: RSS dalej pokazuje wygasłe wątki, więc każdy przebieg otwiera do `verifyPerRun` stron wątków
  (aktywne okazje co 2 h). Taki wątek nie wraca już na listę;
- **zniknęła ze strony promocji sklepu** (x-kom, Morele, Komputronik, Empik, MediaMarkt pokazują pełną listę promocji);
- **minął czas promocji** (Gorący strzał): dashboard chowa ją od razu, nie czekając na scraper;
- **od 48 h nie ma jej w żadnym źródle** albo **cena wzrosła** i wynik spadł poniżej progu.

Okazje z gwiazdką znikają tylko wtedy, gdy oferta naprawdę się skończyła (trzy pierwsze przypadki).
Strona oferty pokazuje wtedy „Oferta nieaktualna” z powodem, a historia ceny zostaje.

Ta sama wizyta na stronie wątku odczytuje temperaturę, której kanały kategorii Pepper nie podają
(ma ją tylko kanał „gorące”). Dzięki temu świeże, gorące wątki z podzespołami stają się okazjami,
nawet jeśli nie trafiły na ogólną listę gorących.

## Harmonogram (GitHub Actions)

`.github/workflows/scrape.yml` uruchamia scraper co 15 minut (Black Week); po Black Week wróć do `7 * * * *`.
W repo dodaj sekrety `DATABASE_URL` i `ANTHROPIC_API_KEY`. Repo publiczne ma nielimitowane minuty Actions.

## Sklepy blokujące GitHuba (zadanie lokalne)

Część sklepów (x-kom, Komputronik) zwraca 403 dla serwerów GitHub Actions, a wpuszcza domowe IP.
Mają w `config/sources.yaml` flagę `localOnly: true`: na CI są pomijane, a zbiera je
`scripts/scrape-local.cmd` uruchamiany co godzinę (o :50) przez zadanie Windows **Blacker scraper**.
Log: `logs/scrape-local.log`. Działa tylko, gdy komputer jest włączony i jesteś zalogowany.

## Źródła

Lista w `config/sources.yaml`. Adaptery: `pepper` (RSS, także kanały kategorii), `xkom-hotshot`, `morele-daily`,
`komputronik`, `empik`, `mediamarkt`, `jsonld` (dowolna strona produktu ze schema.org), `shopify`, `woocommerce`. Mały sklep na Shopify/WooCommerce dodajesz jednym wpisem z adresem sklepu.

Zasady: respektujemy `robots.txt`, jedno zapytanie na kilka sekund na domenę, a sklepy blokujące boty (403) pomijamy.
