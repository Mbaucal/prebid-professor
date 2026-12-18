# Tessera | Provera inicijalizacije praznih oglasnih divova

Ovo je paket za razvoj i QA. Ne sadrži wrapper za objavu. Nalog je u fajlu Tessera-0px-Nalog-za-razvoj.md.

## Pokretanje

Potrebni su Python 3.10+, Playwright za Python i Chromium. Ako koristite postojeći Chromium, postavite CHROMIUM_PATH na putanju do izvršnog fajla. Raspakujte standardni ZIP koji ste preuzeli iz Tessere u podfolder release. Pokrenite iz korena ovog QA paketa.

```sh
python -B tests/test_width.py release --json width.json
python -B tests/verify_nportal.py release --json blocks.json
python -B tests/verify_nportal_flex.py release --json flex.json
python -B tests/check_templates.py release --json templates.json
python -B tests/check_late.py release --json late.json
```

Prva provera prati 16 scenarija po JS fajlu. Rezultat treba da bude 32/32. Uključuje roditelja sa drugom klasom, bez klase, vidljiv duplikat, sakrivanje, namernu širinu 0, media query, promenu širine roditelja bez resize događaja i kasni DOM. Podrazumevani slot je Nportal P1 pri 1366 px. Preostale četiri skripte su specifične za Nportal. Ne primenjivati njihove očekivane mape i targeting na druge sajtove.

Prva provera se može ponoviti i nad drugim paketom iz generatora. Primer za izmišljeni test sajt koristi jedan aktivan ATF baner sa 300×250 u desktop mapi, standardnu klasu wrapperAd, izbor vidljive kopije, GAM/AdX bez Prebida, istu CMP integraciju i bez drugih automatski kreiranih pozicija. DOM ID i putanju zamenite vrednostima iz tog paketa.

```sh
python -B tests/test_width.py other-release --dom article_box --gam-path /123456/demo/Rectangle --json other.json
```

## Kako čitati rezultate

Baseline sadrži logove dva starija izlaza na po 32 nove provere. Draft 3.37.3 prolazi 18/32, a ručna dopuna QA-01 prolazi 12/32. U oba slučaja očekuju se padovi testova do ispravke generatora. Testovi namerno uključuju situacije kojih nema u originalnim modelima Nportala. Ne koristiti ove procente kao procenu gubitka inventara ili prihoda. Polje beforeResize meri stanje posle promene rasporeda i pre dodatnog resize događaja.

Raniji rezultati tri modela šablona u istom folderu daju 18/126 inicijalnih poziva za draft i 126/126 za QA-01. To je zasebna provera. Pozivi u svim testovima su lokalno zabeleženi na zameni za GPT, uz blokiranu mrežu. Testovi ne dokazuju produkcijsku isporuku. Priloženi logovi odnose se samo na Nportal. U paketu nema testiranog novog generatora.
