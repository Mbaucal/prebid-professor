# Bizportal.rs · GAM / AdX · 3.37.4 Preview

SMN → ALO Media system doo → bizportal.rs  
19. decembar 2026. · Interna provera pre zamene wrappera

**Za probu kod publishera koristiti samo `Bizportal-AdX-3.37.4-QA.min.js`.** Isti sadržaj je u `biz_compat/compat/ads.min.js` u ovoj arhivi. Prethodnu skriptu sačuvati za povratak. Na testnoj strani zameniti sadržaj wrappera na URL-u koji stranica već koristi. Učitati jednu kopiju. Zadržati GPT, CMP, globalni `adsKeywords`, divove i CSS.

[Sačuvani draft u Tesseri](https://prebid-professor.mbaucal.workers.dev/?section=publishers&publisher=alo-media-system-doo&site=bizportal-rs&tab=releases) je izvor konfiguracije. Izvorni ZIP ima dve razlike opisane ispod. Funkcija za ponovno generisanje u verziji 3.37.4 ne uključuje lokalne ispravke. Ništa nije objavljeno, a podešavanja GAM naloga i stranice publishera nisu menjana.

## Razlike u odnosu na generator

| Provera | ZIP iz Tessere | Kopija za probu |
|---|---|---|
| Početni GPT pozivi na 48 modela stranica | 300 od 372 | 372 od 372 |
| Zahtevi za levi i desni Branding na istim modelima | 0 od 72 | 72 od 72 |
| Poklapanje publisherovih ključeva kroz 10 primera u dva JS fajla | 2 od 20 | 20 od 20 |
| Dva vidljiva diva InText_4 u članku | Samo prvi dobija oglas | Samo prvi dobija oglas |

1. Prazan fiksni roditelj čija veličina zavisi od sadržaja ima 0 × 0 px i `overflow:hidden`. U sačuvanom draftu obe pozicije ostaju u stanju `clipped`. Lokalna izmena dopušta probno merenje samo za `Branding_Left` i `Branding_Right`. Zahtev i dalje traži pozitivnu širinu. Namerno skriveni elementi i eksplicitno zadata nulta širina ili visina ostaju blokirani.
2. U kopiji za probu `articleTags` se šalje kao niz zasebnih vrednosti. Ako polje nedostaje ili je null, čita se `tags`. Tekst se deli po zarezu, prazne vrednosti se uklanjaju, a elementi niza ostaju zasebni. Ostaju `category`, `subcategory`, `pageType`, `articleId` i opcioni URL parametar `adTest`. Nema dodatnog ključa `tags` ni `ads_lazy`, `ads_viewability` ili `ads_debug`. Ostaju Tessera ključevi za izveštavanje, među njima `page_type`, `ref_domain`, `aq_first_request` i `aq_consent_wait`.

## Inventar i podešavanja

GAM putanja počinje sa `/21952471017/Bizportal.rs/`. Prebid je isključen. `Adhesion` ostaje DOM ID i vrednost za `position` uz GAM kod `Sticky`. Ostale pozicije koriste isti ID, kod i `position`.

| Mapa | ATF | BTF | Uslov |
|---|---|---|---|
| Sticky | Adhesion | — | Sve širine |
| Billboard | Billboard | — | Sve širine |
| Branding | Branding_Left i Branding_Right | — | 1600–1899 px za 2×1, 120×600 i 160×600. Od 1900 px za 2×1 i 300×600. Obe pozicije bez refresha |
| P1_P3 | P1 | P2 i P3 | Sve širine |
| P4_P6 | — | P4–P6 | Ispod 1024 px |
| InText | InText_1 | InText_2–10 | Sve širine, uključujući fluid |

Šest ATF i 14 BTF pozicija sačuvano je za sve šablone. Broj poziva zavisi od širine, prisutnih divova, odgovora CMP-a i skrolovanja. InText_1 ostaje u prvom pozivu kao u originalu, iako pregledani članak ima klasu lazyAd na tom divu. Nema definicija InFeed, Billboard_2 ili 1×1. CSV fajlovi za inventar i mape su u folderu `import`. Za kompletna pravila koristiti sačuvani draft.

- Lazy loading je 350 px za BTF. Na 18 pozicija važi 30 s uz prag vidljivosti 70%. Ispod praga vreme se ne sabira. Obe Branding pozicije imaju zasebno isključen refresh.
- Primenjen je Tessera limit od 20 osvežavanja po poziciji. Stari wrapper nema taj limit. Grupe `refresh_bucket` koriste oznake `initial`, `1`, `2`, `3`, `4_5`, `6_10` i `11_20`, bez prefiksa r. Grupa `21_plus` nije dostižna uz ovaj limit.
- Tessera pravi rezervne liste formata za `defineSlot` iz mapa. Te liste se razlikuju od statičkih rezervnih lista stare skripte. Aktivne mape i uslovi po širini poklapaju se za svih 44.020 kombinacija, po 20 pozicija od 0 do 2200 px.
- Provera CMP-a koristi stvaran TCF odgovor. Podešeno je 8000 ms. Istek vremena bez utvrđenog statusa ne pokreće oglase. Mehanizam koji u originalu može simulirati `gdprApplies=false` izostavljen je u oba paketa.

## Šta proveriti na testnoj strani

1. Proveriti stvarni CMP u Srbiji i EEP-u, prvi dolazak, prihvatanje, odbijanje i povratak sa sačuvanom odlukom. Utvrditi da CMP stiže do konačnog odgovora i da GPT započinje isporuku samo jednom. U Google Publisher Console potvrditi putanje, tagove i stvarne odgovore iz GAM-a.
2. Na [naslovnoj](https://bizportal.rs/), [rubrici](https://bizportal.rs/biz-info.html) i [članku](https://bizportal.rs/biz-info/srbija/101095844/budzet-nece-biti-usvojen-do-20-decembra---srbija-ulazi-u-privremeno-finansiranje.html) proveriti desni i levi Branding, 2×1 i visoke formate. Na telefonu proveriti P4–P6 tamo gde postoje, učitavanje pri skrolu i zatvaranje donje trake.
3. Na članku su zatečena dva vidljiva diva sa ID-em `InText_4`. U modelu samo prvi dobija oglas, a za drugi može ostati prazan prostor visine 280 px. Ako je planirana još jedna pozicija, publisher treba da potvrdi namenu i dodeli jedinstven ID. Kopija ne izmišlja dodatni GAM poziv i ne uklanja sadržaj stranice.
4. Posebno proveriti spoljašnje ivice Brandinga. Pri pretpostavljenoj bočnoj margini 10 px i traci za skrolovanje od 15 px, na 1600 px format 160×600 prelazi ivicu za 15 px, a na 1900 px format 300×600 za 5 px. U tom modelu celi formati staju od 1630 i 1910 px. To je rizik u 8 od 48 scenarija, odvojeno od broja uspešnih zahteva. Zadržani su izvorni pragovi i postojeći CSS. Nema dodatne korekcije poravnanja, a GPT centriranje je uključeno na nivou stranice.

## Obim provere

Oba JS fajla su proverena u lokalnom Chromiumu sa simuliranim GPT-om, CMP-om, kreativama i vremenom. Rasporedi su pojednostavljeni po izmerenim desktop elementima i redosledu divova. Vertikalne udaljenosti, širi ekrani i mobilni rasporedi su modelovani. Ovo ne meri impresije, prihod ili stvarnu isporuku.

| Izvršena provera kopije za probu | Rezultat |
|---|---:|
| Osnovni Chromium scenariji, uključujući 16 CMP i 32 za širinu i vidljivost | 186/186 |
| Očekivani početni pozivi u okviru osnovnih testova na 20 širina u flex i block rasporedu | 1.352/1.352 |
| Dodatni modeli naslovne, rubrike i članka, po broju poziva i izboru diva | 48/48 |
| Fiksni roditelji, skrivene pozicije i eksplicitne nule | 54/54 |
| Redosled GPT i CMP učitavanja i duplo pokretanje wrappera | 6/6 |
| Zasebne provere čitanja ključnih reči i granica izmene | 40/40 |

Rezultati za `native` i `biz_qa/results` odnose se na izvorni draft. Osnovni testovi u tom režimu mere očekivano ponašanje generatora. Za podudarnost sa publisherom pogledati `samePublisherKeysAsOriginal` i konkretne modele stranica. Rezultati za `compat` i `compatible` odnose se na ispravljenu kopiju. Eksperiment iz `edges.py` ne menja isporučenu skriptu.

## Ponavljanje provera

Potrebni su Python, Playwright za Python, Chromium, Node.js i Bash. Raspakovati izvorni Tessera ZIP u folder `release` uz ove foldere. Postaviti `CHROMIUM_PATH` na Chromium i iz korena QA arhive pokrenuti sledeće komande. Originalni ZIP ima sopstveni manifest. Fajl `biz_compat/compat/build.json` povezuje originalni i lokalni JS odgovarajućim kontrolnim sumama.

```bash
python3 -B biz_audit/verify_release.py release
python3 -B biz_compat/build.py release reprodukcija --branding
node biz_compat/test_tags.cjs release reprodukcija --branding
export BIZ_TAG_MODE=compatible
bash biz_qa/run.sh reprodukcija ponovljeni-testovi
python3 -B biz_compat/fixed.py reprodukcija ponovljeni-testovi/fixed.json
python3 -B biz_templates/template.py reprodukcija ponovljeni-testovi/templates.json
python3 -B biz/load_order.py reprodukcija ponovljeni-testovi/load.json
```

SHA-256 ispravljene minifikovane skripte je `c161d9041b1783e3b15a36c614f29962128e638efa6b224b2b92131bf0cdab0c`.
