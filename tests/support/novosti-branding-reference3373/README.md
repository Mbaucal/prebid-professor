# Novosti.rs | Nezavisna provera 3.37.2 Preview

18.12.2026. · Kompanija Novosti a.d. · GAM/AdX bez Prebida

**Ispravka početne širine 0 px prolazi. Pre prelaska treba uskladiti sačuvani draft i rešiti prikaz užih kreativa na Branding_Left.** Koristiti novu verziju za svaku dalju promenu generatora. Ovaj paket je za proveru i ne sadrži produkcijsku skriptu.

## 1. Šta je potvrđeno

- [PR #270](https://github.com/Mbaucal/prebid-professor/pull/270) je spojen. U PR-u je prošlo 16/16 tokova i 26/26 poslova. [Posle spajanja](https://github.com/Mbaucal/prebid-professor/actions/runs/50149981333/job/154644763135) prošlo je i 7/7 tokova i 12/12 poslova. [Cloudflare objava](https://github.com/Mbaucal/prebid-professor/runs/154645448274) uspela je 17.12. u 21.28 po Beogradu. Verzija i beleške su vidljive u Tesseri.
- Izveštaj u prilogu i izveštaj u arhivi identični su. Potvrđene su 24/24 SHA-256 sume iz spoljnog spiska i 10/10 stavki iz oba unutrašnja manifesta. Paket iz CI-a i prateći izveštaji odgovaraju [GitHub artefaktu](https://github.com/Mbaucal/prebid-professor/actions/runs/50140684869/artifacts/17156941764). U oba JS fajla razlika između lokalnog i CI paketa svodi se na oznaku vremena generisanja.
- Na Chromiumu 138 su oba paketa pojedinačno ponovila 452/452 simulirana poziva i 2/2 provere promene stanja. Ponovljene su 22/22 dodatne provere na CI paketu. Stara 3.37.1 je u 18/18 kontrolnih slučajeva reprodukovala izostanak poziva. Poklapa se svih 28 mapiranja i 8 mapa sa ciljnom QA-01 konfiguracijom.
- Na četiri lokalne kopije originalnih šablona prvi paralelni prolaz dao je 71/72, a drugi 72/72 i 804/804 očekivana početna poziva. CI takođe ima 72/72. Ovi pozivi pripadaju drugom skupu testova od 452. Samostalno ponavljanje rubrike na 991 px prošlo je 16/16 puta.
- Na toj rubrici prvi prolaz je prijavio skriven element. Kada je odluka CMP-a namerno odložena 450 ili 900 ms, test je tako označio sam Sticky dok je čekao oglas. Posle uspešnog simuliranog rendera bio je vidljiv u 4/4 provere. Pri narednoj izmeni testa zabeležiti tačan slot i razlog skrivanja. Odvojiti očekivano početno stanje samog Sticky diva od skrivenih roditelja, uz obaveznu proveru vidljivosti nakon rendera.

## 2. Prioritet pre prelaska — levi Branding

[Standardni test](https://github.com/Mbaucal/prebid-professor/blob/ee40181c8b6606d7a3536b087e9180cbbf9aaf43/scripts/verify-runtime3372-zero-width.py#L48-L60) za Branding bira 480 × 1080. [Postojeće pozicioniranje Novosti](https://github.com/Mbaucal/prebid-professor/blob/ee40181c8b6606d7a3536b087e9180cbbf9aaf43/tests/support/novosti-original-templates3372/publisher-layout.js#L15-L33) računa levi pomeraj za blok od 486 px. Sa užom kreativom blok se skupi, a leva ivica ostane na istom mestu. Desna pozicija u proveri prikazuje celu širinu užih formata.

Dodatna provera izabrala je konkretne dimenzije koje već postoje u važećoj mapi. Rezultati su isti za oba fajla i sva četiri šablona. Brojevi mere horizontalni presek sa ekranom i elementima koji odsecaju sadržaj, u CSS pikselima. Ne predstavljaju izmerenu viewability u GAM-u.

| Ekran | Kreativa | Vidljivo levo | Posle lokalnog probnog poravnanja | Vidljivo desno |
|---:|---:|---:|---:|---:|
| 1600 | 120 × 600 | 0 | 120 | 120 |
| 1600 | 160 × 600 | 0 | 160 | 160 |
| 1600 | 480 × 1080 | 186 | 186 | 182 |
| 1899 | 120 × 600 | 0 | 120 | 120 |
| 1899 | 160 × 600 | 15,5 | 160 | 160 |
| 1900 | 300 × 600 | 156 | 300 | 300 |
| 1920 | 300 × 600 | 166 | 300 | 300 |
| 1920 | 480 × 1080 | 346 | 346 | 342 |

**Zadatak za developere.** Ako GAM može da vrati uže formate, u wrapperu za Novosti poravnati desnu ivicu levog bloka uz sadržaj. Očuvati razmak od 6 px, originalnu geometriju 480 × 1080, desni Branding i prag od 1600 px. Proveriti resize, no-fill, naknadni render i uklanjanje slota. Ne dirati publisher HTML/CSS. Ako levi slot uopšte ne treba da prima uže formate, moguće je odvojiti njegovu mapu bez menjanja desne. Obe strane sada koriste istu mapu.

U izolovanom eksperimentu posle prvog merenja dodat je stil za poravnanje. Svih 48 kombinacija užih formata tada je imalo punu širinu, a u svih 16 kombinacija 480 × 1080 vidljiva širina ostala je ista. Eksperiment potvrđuje smer rešenja. Pre ugradnje proveriti primenu samo na odgovarajući sajt, podršku pregledača, postojeće transformacije, stvarni GPT omotač i promene širine prozora. Ne kopirati probni stil direktno na sajt.

### Drugi granični slučajevi u postojećim mapama

- Billboard 1060 × 250 na širini ekrana 1024 px ima 18 px van svake ivice na sva četiri šablona.
- P1 336 × 280 na ekranu od 320 px prelazi bočne ivice. Na naslovnoj i člancima izlazi po 8 px levo i desno, u rubrici 22 px desno. Dodatno, na 320 px na dugom članku InText_1 336 × 280 ima 320 px u kadru, a u rubrici Billboard 320 × 80 ima 306 px u kadru.
- Proveriti najveće dozvoljene dimenzije u odnosu na raspoloživu širinu pozicije. Na tim širinama izostaviti formate koji ne mogu da stanu. Ne skalirati kreativu i ne širiti publisher stranicu. Na 992 px oba originalna P kontejnera su skrivena, pa se za njih ne šalje zahtev.

## 3. Stanje konkretnog sajta

U [Tesseri](https://prebid-professor.mbaucal.workers.dev/?section=publishers&publisher=kompanija-novosti-a-d&site=novosti-rs&tab=config) je zatečen novosti-rs, 3.21.2, GAM / AdX only, Draft, Not published yet. Oba priložena testna paketa imaju siteId novosti-zero-width-workerd. Verifikacija nije promenila sačuvana podešavanja niti je objavila novi paket.

Pre izrade stvarnog paketa za novosti-rs uskladiti sledeće stavke sa kvalifikovanom konfiguracijom.

| Polje | Zatečeno u Tesseri | Cilj |
|---|---|---|
| Verzija | 3.21.2 | 3.37.2 ili naredna proverena verzija s korekcijom Brandinga |
| GAM root | /34670701/novosti.rs/ | Zadržati i završnu kosu crtu |
| Publisher compatibility | Isključena | Uključiti uz sačuvan domen novosti.rs ili www.novosti.rs |
| Publisher targeting source | window.adsKeywords | Global adsKeywords binding |
| Repeated container IDs | First matching container | Visible matching container |
| Send position / Keep legacy refresh_bucket | Obe opcije isključene | Uključiti obe |
| Sticky | ATF, polja mapiranja prazna | DOM Adhesion, GAM kod Sticky, position Adhesion |
| Citulje_P1 | Draft, disabled, posebna putanja samo u napomeni | Prvo sačuvati /34670701/citulje.novosti.rs/P1 i position=citulje, zatim uključiti BTF, 300 × 250, lazy 500 px, bez refresha |

Posle usklađivanja proveriti 6 ATF i 22 BTF, osam osnovnih mapa, AdX bez Prebida, refresh 30 s / 60% / najviše 20, izuzetke za oba Brandinga i čitulje i aktivaciju novostiLayout.enabled u stvarnom izlazu. Ponovo testirati baš preuzete fajlove pre zamene wrappera. Planirati povratak na sačuvani prethodni tag. Simulirani GPT i CMP ne potvrđuju stvarni GAM fill, direktne kampanje, prihod ili broj posetilaca pogođenih širim formatima.

## 4. Ponavljanje dodatne provere

Koristiti checkout prebid-professor na reviziji ee40181c8b6606d7a3536b087e9180cbbf9aaf43, Python 3.10+, Playwright i Chromium. Za postojeći Chromium može se zadati CHROMIUM_PATH. Raspakovati ci-final-head/native-tested-package.zip iz originalnog QA priloga u zaseban direktorijum. Izvršiti za oba fajla.

```sh
python -B check_creative_widths.py --repo /putanja/prebid-professor --script /putanja/paket/ads.min.js --output rezultat-min.json --experiment
python -B check_creative_widths.py --repo /putanja/prebid-professor --script /putanja/paket/ads.js --output rezultat-js.json --experiment
```

Skripta koristi postojeće lokalne šablone i testne funkcije iz repozitorijuma. Ne menja ulazne fajlove i blokira mrežu. Polje baseline beleži neizmenjeni izlaz. Opcija --experiment dodaje probni stil samo u lokalni DOM posle merenja, a drugi rezultat upisuje u afterExperiment. Bez ove opcije stižu samo osnovna merenja. Izlazni kod 0 znači da su merenja završena. Vidljivost se čita iz polja visibleWidth.

U sirine.csv su rezultati svih 80 kombinacija šablona, fajla i širine sa izabranim formatima. ads.js.json i ads.min.js.json sadrže sirova merenja i SHA-256 neizmenjenih skripti. Direktorijum provere sadrži dodatne lokalne rezultate za oba QA paketa, oba prolaza šablona i negativnu kontrolu stare verzije.
