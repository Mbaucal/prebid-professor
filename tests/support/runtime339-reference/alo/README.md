# alo.rs · AdX · QA v2 · 19. decembar 2026.

Za probu koristiti **samo `compat/ads.min.js`**. Samostalni fajl `Alo-rs-AdX-3.37.4-QA-v2.min.js` sadrži istu skriptu. Ova kopija zamenjuje raniju QA verziju sa prefiksom r. Napravljena je iz drafta 3.37.4 Preview i nije objavljena u Tesseri, GAM-u ili na sajtu.

## Postavka

- Zadržati jedan učitan GPT, postojeći Consentmanager i postojeće divove. `adsKeywords` treba da postoji pre pokretanja wrappera. Na testnoj strani zameniti stari wrapper jednom kopijom nove skripte na URL-u koji stranica već učitava. Sačuvati prethodni fajl za povratak.
- GAM/AdX, Prebid isključen. Putanja `/21952471017/Alo.rs/`. Zadržano je svih 27 pozicija i osam efektivnih mapa iz drafta. Sticky koristi DOM ID i position `Adhesion`. Oba Brandinga imaju isključen refresh.
- Lazy load je 500 px za BTF. Refresh je 30 s uz 60% vidljivosti za pozicije koje se osvežavaju. Ostaje Tessera limit od 20 osvežavanja. Parametri rade bez slanja dijagnostičkih ključeva u GAM.
- Koriste se standardne Tessera grupe `initial`, `1`, `2`, `3`, `4_5`, `6_10`, `11_20` i `21_plus`. Poslednja grupa je proverena u funkciji za grupisanje. Uz trenutni limit redovan refresh ne stiže do nje.
- Zadržani su `category`, `subcategory`, `pageType`, `articleId`, `articleTags` i podrška za `adTest`. Ako je `articleTags` odsutan ili null, izvor je `tags`. Kada je izvor tekst, deli se po zarezu. U nizu se svaki element obrađuje pojedinačno. Prazne vrednosti i razmaci na krajevima se uklanjaju. Za „Sport, Fudbal“ GAM dobija dve vrednosti pod ključem `articleTags`. Zasebni `tags`, `ads_lazy`, `ads_viewability` i `ads_debug` se ne šalju.
- Ostaje provera širine praznog fiksnog roditelja iz QA kopije. Kada je širina automatska i roditelj koristi `overflow:hidden`, skripta dopušta privremeno merenje. Provera pozitivne širine ostaje obavezna pre slanja. Namerno skrivene pozicije i eksplicitne nule ostaju isključene. Poravnanje i postojeća ograničena vidljivost bočnih kreativa na užim ekranima nisu menjani.

## CMP i provera pre prelaska

Skripta čeka stvarni TCF signal postojećeg CMP-a. Ako CMP potvrdi `gdprApplies=false`, zahtev može da krene. Ako potvrdi `true`, Tessera čeka učitan CMP, završni događaj i neprazan TC string. Završena korisnička odluka može uključivati i odbijanje. GPT tada obrađuje primljeni signal. Ako je status nepoznat, protek osam sekundi ne pokreće oglas.

U jednoj sesiji na postojećem ALO sajtu, na naslovnoj i u članku, dijagnostika starog wrappera zabeležila je da je CMP sam stigao do završnog događaja pre prvog poziva za oglase. Rezervni mehanizam se povukao. Ova provera obuhvata postojeću skriptu u jednoj sesiji. Nisu utvrđeni udeo saobraćaja sa čekanjem niti ponašanje po državama.

Pre prelaska proveriti na testnoj strani posetu iz Srbije i iz EEP-a, za novog i povratnog posetioca. Kada nema banera, proveriti da CMP vraća utvrđeni status. Za slučajeve prihvatanja i odbijanja proveriti odgovarajući TCF signal, prvi GPT zahtev, izostanak duplih poziva i stvarnu GAM isporuku. Na članku potvrditi odvojene vrednosti tagova, a na širem desktopu vidljivost leve i desne kreative, uključujući 2×1. Ako CMP ostaje bez konačnog odgovora, pregledati konfiguraciju Consentmanagera za taj region pre prelaska.

## Rezultati

Testovi su izvođeni u lokalnom Chromiumu sa simuliranim GPT-om, CMP-om, vremenom i kreativama. Broj zahteva nije broj stvarnih impresija.

| Provera | Rezultat |
|---|---:|
| Očekivani početni pozivi kroz 18 širina, block i flex | 1.476/1.476 |
| Poređenja tagova i grupa refresha | 12/12 |
| Modeli naslovne, kategorije i članka sa izmerenim dimenzijama | 78/78 |
| Isti modeli sa bočnim roditeljima automatske širine i visine | 78/78 |
| Fiksni bočni kontejneri | 32/32 |
| Širina, skriveni i naknadno učitani kontejneri P1 | 32/32 |
| Kašnjenje CMP-a na oba JS fajla | 6/6 |
| Nepotpun i ponovljen CMP odgovor na minifikovanoj skripti | 5/5 |

U `results/` su izveštaji, a u `tests/` su testovi koji se pokreću sa `bash tests/run.sh compat`. Potrebni su Python, Playwright, Node.js i putanja do Chromiuma u promenljivoj `CHROMIUM_PATH`. Za ponovnu izradu iz istog drafta raspakovati izvorni Tessera ZIP u `release/` i pokrenuti `python3 build-compat.py`. Provera izvornog SHA-256 sprečava primenu na drugi build. Skripta ponovo upisuje samo lokalne kopije u `compat/`.

Tessera 3.37.4 pri novom generisanju spaja tagove i nema dodatak za opisani slučaj fiksnog roditelja. Za automatsko generisanje ovog ponašanja potrebna je dorada tih delova generatora.

SHA-256 za `compat/ads.min.js` je `92a52723db69fa7264217d9e5b62fba43b078608c68eb5add0553746c40b39bb`.
