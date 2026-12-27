# Novosti.rs | Prazni oglasni divovi širine 0 px

**Nalog za razvoj i QA · Kompanija Novosti a.d. · 17.12.2026.**

Objaviti novu Preview verziju generatora na osnovu 3.37.1, predlog 3.37.2. Uključiti izmenu samo za Novosti.rs uz eksplicitno uključenu opciju kompatibilnosti. Zadržati postojeće verzije, njihove sačuvane pakete i izbor verzije za svaki sajt. Za publishera jedini korak treba da ostane zamena postojeće wrapper skripte.

## Zašto ovo blokira isporuku

U centriranom flex kontejneru prazan oglasni div može imati visinu 250 px i širinu 0 px. Skripta ga pre prvog poziva GPT-u odbaci kao nevidljiv. Bez poziva nema kreative koja bi mu dala širinu. Ovo pogađa i čitulje nezavisno od ispravne GAM putanje.

[Provera širine u visible()](https://github.com/Mbaucal/prebid-professor/blob/6a885023a0172ebd18d4f810730e50316ce3f23b/worker/runtime-337/browser-publisher.mjs#L25-L37) ostala je u [generatoru 3.37.1](https://github.com/Mbaucal/prebid-professor/blob/6a885023a0172ebd18d4f810730e50316ce3f23b/worker/runtime-3371/compiler.mjs#L37). [Stilovi rezervišu visinu](https://github.com/Mbaucal/prebid-professor/blob/6a885023a0172ebd18d4f810730e50316ce3f23b/worker/runtime-3371/snapshot.mjs#L30-L51). [Postojeći test](https://github.com/Mbaucal/prebid-professor/blob/6a885023a0172ebd18d4f810730e50316ce3f23b/scripts/verify-runtime337-novosti.py#L70-L72) zadaje širinu 300 px, što uklanja uslov za reprodukciju.

## Šta promeniti

1. U novom generatoru dodati usko ograničena CSS pravila iz priloženog `ugradjeni-stil.css.txt`. Ugraditi ih u oba JS izlaza tako da se primene **pre prve pretrage divova** i važe i za naknadno ubačene divove. Izbeći ponavljanje stilova pri ponovnoj inicijalizaciji. Koristiti validirane DOM ID-eve i postojeće CSS escaping funkcije.
2. Postaviti samo minimalnu širinu od 1 px za označene pozicije. Sačuvati responsive visine, centriranje, dozvoljene veličine i prirodnu širinu kreative. Ne postavljati fiksnu širinu oglasa, globalno pravilo za sve `.wrapperAd` elemente ili `display:block !important`.
3. Zadržati proveru `rect.width > 0` i zaštite za skrivene ili uklonjene elemente i njihove roditelje. Za dupli ID birati jednu vidljivu kopiju. Kad nijedna nije vidljiva, čekati. Pri promeni kopije ukloniti stari GPT slot i njegove posmatrače. Ignorisati zakasnele događaje prethodnog slota, sačuvati originalne CMS ID-eve i klase.
4. Zadržati AdX/GPT bez Prebida, postojeći CMP, `let adsKeywords`, `position` i originalni `refresh_bucket`. Bez poziva prema postojećem `pbjs`. Zadržati 28 pozicija, 8 mapa, 6 ATF i 22 BTF u TEST konfiguraciji. BTF lazy loading 500 px. Refresh najmanje 30 s uz 60% vidljivosti, najviše 20 osvežavanja. Isključiti refresh za oba Brandinga i čitulje.

| Pozicije | Uslov u generatoru |
|---|---|
| Billboard, Billboard2_Homepage, Billboard_3–7, InText_1–5 | U okviru `.bnr` primeniti `min-width: 1px` |
| P1–P12 | Samo unutar `.bnr` do 991,98 px. Sačuvati širinu desktop kolone. Ako su na 992 px obe verzije sakrivene, nema zahteva. |
| Citulje_P1 | Unutar `.obituary-slider` primeniti `min-width: 1px`. U TEST kopiji uključiti BTF tek uz mapu Citulje, 300 × 250, `/34670701/citulje.novosti.rs/P1`, `position=citulje`. |
| Branding_Left i Branding_Right | Ispod 1600 px oba sakriti i bez zahteva. Od 1600 px u `.big-banner` primeniti `min-width: 1px` uz proveru raspoloživih veličina. |
| Sticky | Sačuvati DOM `Adhesion`, GAM `/34670701/novosti.rs/Sticky`, `position=Adhesion` i postojeći mehanizam zatvaranja. Ne kreirati zamenski slot ako div nedostaje. |

## Kako prihvatiti izmenu

U TEST okruženju koristiti `tessera-snapshot.json` i `publisher-integration.csv` kao ciljnu konfiguraciju. Referentni stil iz QA-01 je namenjen developeru. Testovi ispod ne dodaju niti učitavaju taj stil. Ne dodavati ručni CSS, izmenjene divove ili izmenjeni JS posle generisanja. Sačuvati konfiguraciju, ponovo je otvoriti, generisati, sačuvati i preuzeti kompletan paket iz Tessere. Testirati upravo preuzete fajlove i evidentirati SHA-256.

Za pokretanje su potrebni Python 3.10+, Playwright sa podrškom za page.clock i Chromium. Instalaciju zavisnosti obaviti u razvojnom okruženju. Tokom provere stranice rade lokalno uz blokiranu mrežu i simulirane GPT i CMP. Za postojeći Chromium može se zadati promenljiva okruženja `CHROMIUM_PATH`.

```sh
python -m pip install "playwright>=1.45,<2"
python -m playwright install chromium
python -B verify_novosti.py /putanja/do/raspakovanog-paketa --json provera.json
python -B verify_transitions.py /putanja/do/raspakovanog-paketa --json promene.json
```

Obe komande moraju završiti izlaznim kodom 0. U direktorijumu moraju biti `ads.js` i `ads.min.js`. Uključiti obe provere u CI uz postojeće provere.

- Prva provera pokriva devet širina, oba fajla, inicijalno prazne divove, skrivene kopije, stanje pre skrola, kompletan skrol, putanje, početni bucket, poziciju, page targeting i broj zahteva po poziciji. Na sintetičkoj stranici očekuje se 26 poziva po fajlu na 390, 991, 993, 1024, 1366 i 1599 px, 14 na 992 px i 28 na 1600 i 1920 px. Broj na pojedinačnoj stvarnoj stranici zavisi od prisutnih divova.
- Druga provera pokriva otvoren CMP duže od timeouta, promenu širine 390 → 1366 → 992 → 390 px, kasne događaje starog slota, naknadno ubačene skrivene pa prikazane čitulje i simulirani prazan rezultat bez ponovnog zahteva za čitulje.
- Pre izdavanja ponoviti provere na lokalnim kopijama naslovne, rubrike, kratkog i dugog članka sa originalnim CSS-om i ponašanjem karusela. Proveriti da svaka pozicija koja postoji na stranici, postane vidljiva i ima važeću mapu dobije po jedan početni poziv kad su uslovi ispunjeni. Proveriti da kreativa nije odsečena, da nema horizontalnog skrola ili praznog prostora od skrivenih kopija. Potvrditi prag lazy loadinga, vreme i vidljivost za refresh, promenu taba, zatvaranje Sticky oglasa i da nijedan drugi sajt nije dobio ova pravila.
- Uz PR priložiti rezultate, verziju generatora i SHA-256 testiranih fajlova. Zaustaviti isporuku ako pozicija izostane, duplira se ili postoji poziv za skrivenu kopiju. Objavu opcije Preview odvojiti od promene verzije na Novostima. Za povratak sačuvati postojeći publisher tag i prethodni paket.

## Šta je već provereno

| Lokalna provera | Rezultat |
|---|---|
| 3.37.0 preview-v2, kontrola bez CSS ispravke | Nijedna od 18 kombinacija nije prošla. Na 390 px dobijen je samo Sticky, 1 od 26 očekivanih poziva po fajlu. |
| 3.37.0 QA-01 sa već ugrađenim CSS-om | 18/18 kombinacija, 452/452 očekivana poziva u zbiru, 2/2 testa promene stanja. |
| 3.37.1, samo izolovane funkcije za stil i izbor divova | Na 390 px `Citulje_P1` pri 0 × 250 nije izabran. Sa referentnim CSS-om izabran je pri 1 × 250. U ovom poređenju su isključeni Sticky i pozicije bez važeće mape ili vidljive kopije. |

Rezultati su u direktorijumu `rezultati`. Poređenje funkcija koristi `placeholderStyles`, `escapePublisherDomId`, `visible`, `candidates` i `choose` iz gore navedenog izvornog koda na istom sintetičkom DOM-u. Tek u drugom prolazu ovog zasebnog poređenja dodat je CSS QA-01. To nije test kompletnog paketa 3.37.1.

**Status** — Paket sadrži razvojni nalog, referentnu konfiguraciju, lokalne testove i rezultate. Nova Preview verzija tek treba da se generiše i prođe ove provere. Nijedan od ovih testova ne potvrđuje stvarnu isporuku iz GAM-a. ZIP ne sadrži skriptu za objavu na sajtu.
