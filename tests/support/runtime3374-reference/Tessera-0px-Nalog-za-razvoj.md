# Tessera | Prazni oglasni divovi širine 0 px kod svih publishera

**Nalog za razvoj i QA · 18.12.2026. · Predlog za 3.37.4 Preview**

## Cilj

Svaki sajt koji izabere novu verziju generatora treba automatski da dobije istu zaštitu. Kada je prazan oglasni div u vidljivom rasporedu skupljen na 0 px samo zato što još nema kreativu, wrapper treba da ga prepozna i pošalje jedan inicijalni zahtev kada se ispune uslovi za prikaz. Namerno skrivena ili zatvorena pozicija ostaje bez zahteva. Publisher zamenjuje samo wrapper. Zadržava HTML, CSS, ID-eve, GPT i CMP.

Ukinuti zavisnost opšte ispravke od domena, publishera, GAM mreže, putanje, hardkodiranih naziva pozicija i CSS klasa. **Ovaj zahtev zamenjuje predlog iz README-a Nportal QA-01 da se doda još jedan uslov za domen.** Ne dodavati posebno pravilo za svaki novi sajt.

## Gde je problem u 3.37.3

- [Uslov u snapshot-u 3.37.2](https://github.com/Mbaucal/prebid-professor/blob/main/worker/runtime-3372/snapshot.mjs#L14-L48) zahteva uključen Publisher integration, domen novosti.rs ili www.novosti.rs i tačan GAM root /34670701/novosti.rs/. CSS dodatno zavisi od spiska pozicija i selektora.
- [Snapshot 3.37.3](https://github.com/Mbaucal/prebid-professor/blob/main/worker/runtime-3373/snapshot.mjs#L21-L23) koristi isti uslov i za [posebna pravila rasporeda](https://github.com/Mbaucal/prebid-professor/blob/main/worker/runtime-3373/browser-layout.mjs). Samo uklanjanje uslova bi na druge sajtove prenelo ponašanje za pojedine šablone Novosti.
- [Izbor kopije](https://github.com/Mbaucal/prebid-professor/blob/main/worker/runtime-337/browser-publisher.mjs#L25-L53) i [provera pre slanja](https://github.com/Mbaucal/prebid-professor/blob/main/worker/runtime-337/browser-publisher.mjs#L103) proveravaju vidljivost. Div može imati rezervisanih 280 px visine i 0 px širine. Povećanje minimalne visine ne rešava problem.

Na svedenim modelima naslovne i dva članka Nportala originalni draft je poslao 18 od 126 očekivanih inicijalnih poziva, sve za Sticky. Privremeni CSS u QA-01 omogućio je 126/126 na tim modelima. Dodatne provere su pokazale da se poziv opet gubi promenom klase roditelja i da taj CSS može pokrenuti zahtev u kontejneru koji je namerno zatvoren. Ovo su lokalne simulacije sa zamenama za GPT i CMP. Brojevi ne predstavljaju isporučene impresije.

## Šta implementirati

1. **Zajednički korak u generatoru.** U novoj verziji koristiti aktivnu konfiguraciju i stvarni DOM element. Obuhvatiti uobičajene display pozicije u standardnom režimu i u režimu Publisher integration. Bez ručnog podešavanja po sajtu. Odvojiti oporavak širine od pravila za Branding, čitulje, poravnanje, odabir veličina i specifične breakpointe. Postojeće Novosti ponašanje sačuvati kroz odvojena pravila. Ne uključivati poseban Novosti modul na drugim sajtovima.
2. **Prvo izabrati odgovarajući element.** Pre prve odluke o vidljivosti i na naknadnim skeniranjima, u režimu vidljive kopije dati prednost već merljivom vidljivom elementu. Ako takvog nema, razmotriti samo aktivan, povezan, prazan div koji može da poraste u raspoloživom prostoru. Zanemariti nepoznate ID-eve. Razlikovati fizički DOM ID od logičkog GAM koda. Poštovati postojeća pravila za upravljanje duplikatima.
3. **Razlikovati prazno od skrivenog.** Proveriti element, roditelje i prostor raspoloživ po širini. Isključiti hidden, display:none, visibility:hidden ili collapse, opacity:0, content-visibility:hidden, zatvorene pozicije, namerno ograničenje širine i potpuno isečene kontejnere. Testirati i pravila iz stylesheet-a i media query-ja. Sama vrednost getComputedStyle(el).width može biti 0px i za auto i za eksplicitnu nulu. Gde je raspoloživ, computedStyleMap() može pomoći u razlikovanju. Za druge pregledače obezbediti testiran rezervni postupak. Kod nejasne geometrije sačekati novu meru i prikazati razlog u debug prikazu.
4. **Ograničiti intervenciju na konkretnu kopiju.** Za dokazano skupljen prazan element u flex ili drugom potvrđenom rasporedu primeniti minimalnu širinu 1 px ili ekvivalentan postupak. Ponovo izmeriti element. Zadržati strogu proveru width > 0. Ne dodavati globalni CSS za sve .wrapperAd elemente, ne nametati fiksnu širinu, ne menjati visinu ili centriranje i ne forsirati prikaz. Sačuvati mogućnost da se div proširi na punu širinu kreative. Očistiti samo ono što je wrapper dodao.
5. **Sačuvati redosled isporuke.** Jedan piksel služi samo za prepoznavanje praznog kontejnera. Ne koristiti ga kao širinu za izbor GAM formata ili kao dokaz viewability-ja. Poštovati aktivnu mapu, pravila za raspoloživi prostor, CMP, ATF/BTF, lazy loading i refresh. Ponovo proveriti aktivnu kopiju neposredno pre zahteva. Ne dodavati format 1×1 u mape. Ne pokretati novi inicijalni poziv posle no-fill odgovora, promene dimenzija ili ponovnog skeniranja istog aktivnog slota.
6. **Kasne promene.** Podržati naknadno ubačen div, otvaranje skrivenog roditelja, promenu širine bez window.resize, rotaciju i zamenu mobilne i desktop kopije. Koristiti postojeće skeniranje i ciljano praćenje dimenzija, bez stalnog polling-a, petlji i gomilanja stilova ili observera. Pri zatvaranju ili uklanjanju osloboditi resurse. U debug prikazu razlikovati skriven element, čekanje prostora, uspešnu korekciju i izostanak odgovarajuće veličine.
7. **Zaštita drugih formata.** Ostaviti Sticky, zatvaranje, Branding i posebne formate na njihovim postojećim pravilima. Ne menjati GAM putanje, targeting, size mape, refresh, reserved height ili Prebid podešavanja. Novosti i Nportal ostaju GAM/AdX only.

## Uslovi za prihvatanje

| Provera | Očekivani rezultat |
|---|---|
| Nportal, sveži sačuvani ZIP | Ista pravila u ads.js i ads.min.js. 32/32 provere širine, 38/38 običnih, 38/38 flex, 18/18 modela sa 126/126 poziva, 6/6 naknadnih prikaza. |
| Nportal In_Text_2 | BTF, /34670701/nportal.rs/In_Text_2, position=InText_2. Zadržati 1×1 uz sve ostale postojeće veličine na 0, 469 i 1024 px. Nijedna druga Nportal pozicija ne dobija 1×1. Jedan inicijalni zahtev, nula automatskih osvežavanja za 1×1, 300×250 i no-fill, uključujući skrol van ekrana i povratak. In_Text_3 ostaje pozitivna kontrola za refresh. |
| Ostali Nportal slotovi | 12 jedinica, 5 mapa, 4 ATF i 8 BTF. Zadržati 350 px lazy, refresh po konfiguraciji, adsKeywords, position, Adhesion → Sticky i pxAdClosed. Bez Prebid poziva. |
| Novosti | Ponoviti postojeće testove originalnih šablona i provere iz 3.37.3. Čitulje, odabir vidljive kopije, širine desktop P slotova, Branding ispod i iznad praga 1600 px, Sticky i pravila za veličine moraju ostati ispravni. |
| Nezavisan publisher | U generatoru napraviti test konfiguraciju sa drugim domenom, drugom GAM mrežom, drugim rootom, drugačijim imenima i različitim DOM ID-em i GAM kodom. Ponoviti sa promenjenim rootom. Ispravka radi bez intervencije developera. Proveriti oba režima detekcije na odgovarajućim primerima. |
| Negativni slučajevi | Nula poziva za skrivene i namerno skupljene slotove, neaktivne mape, zatvorene slotove i nepoznate ID-eve. Nula preuranjenih poziva pre CMP odluke ili lazy praga. Bez duplog zahteva pri ponovljenom skeniranju. |
| Raspored i pregledači | Proveriti Chromium, WebKit i Firefox na običnom bloku i flex-u, kao i druge podržane rasporede. Proveriti i visinu, punu širinu i centriranje kreativnog sadržaja, horizontalni skrol i stvarni prikaz 1×1. |

## Izdavanje

Napraviti novu Preview verziju uz release notes. Sačuvati istorijske generatore i već preuzete pakete. Generisati, sačuvati, ponovo otvoriti i preuzeti ZIP iz Tessere. Testove izvršiti na njegovim neizmenjenim fajlovima. Uz PR dostaviti rezultate, verziju, hash oba JS izlaza i CI status. Ne menjati odabrane verzije aktivnih sajtova automatski. Za postojeće sajtove ispravka stiže izborom nove verzije, generisanjem i objavom novog paketa. Pre produkcije posebno potvrditi stvarne GAM zahteve i render na test stranici.

Prateći QA paket sadrži izvršive provere za Nportal i sintetičke slučajeve. Novosti regresije, zasebno generisan nezavisni sajt, ostali pregledači i stvarna GAM isporuka ostaju obaveze tima za novu verziju.
