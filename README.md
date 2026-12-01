<p align="center">
  <img src="static/img/icon.svg" width="76" alt="">
</p>

<h1 align="center">Vejplan</h1>

<p align="center">
  <b>Skilteplaner til vejarbejde, tegnet i browseren. Gratis og open source.</b><br>
  Søg adressen, træk officielle danske færdselstavler ind på kortet, og hent planen som PDF til vejmyndigheden.
</p>

<p align="center">
  <a href="https://vejplan.noahbohme.com/proev"><b>Prøv demoen</b></a> ·
  <a href="#kom-i-gang">Kør det selv</a> ·
  <a href="#funktioner">Funktioner</a> ·
  <a href="https://github.com/NoahBohme/vejplan/issues">Issues</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licens-MIT-22272B" alt="MIT"></a>
  <img src="https://img.shields.io/badge/python-3.12-22272B" alt="Python 3.12">
  <img src="https://img.shields.io/badge/tavler-105%20officielle-C8102E" alt="105 officielle tavler">
  <img src="https://img.shields.io/badge/pris-0%20kr.-F2C200" alt="0 kr.">
</p>

<p align="center">
  <img src="docs/editor.png" alt="Vejplan-editoren med en standardplan for arbejde i kørebane placeret på Jagtvej i København" width="100%">
</p>

---

## Hvorfor

Hver uge laver entreprenører, el-installatører, kloakmestre og forsyningsselskaber skilteplaner til gravetilladelser og rådighedstilladelser. Mange tegner stadig i Paint eller PowerPoint. De dedikerede programmer koster typisk **omkring 3.000 kr. om året for første bruger** og 1.500 kr. for hver kollega.

Vejplan gør det samme gratis, og koden er åben. Ingen kan sætte prisen op, lukke programmet eller låse jeres planer inde.

| Brugere | Typisk skilteplanprogram, pr. år | Vejplan |
|---:|---:|---:|
| 1 | 2.995 kr. | **0 kr.** |
| 5 | 8.975 kr. | **0 kr.** |
| 10 | 16.450 kr. | **0 kr.** |

## Funktioner

**Tegneprogrammet**

- 🗺️ **Adressesøgning** og tre baggrunde: lyst vejkort (så tavlerne træder frem), detaljeret vejkort og luftfoto
- 🚧 **105 officielle danske færdselstavler** (fareskilte, vigepligt, forbud, påbud, oplysning, vejvisning og undertavler) med navne fra bekendtgørelsen om vejafmærkning, og søgning på kode eller navn
- 🖱️ **Træk og slip** tavler ind på kortet, og rotér og skalér dem
- 🔶 **Kegler** med valgfri afstand, **afspærringsbomme**, **arbejdsområder**, **advarselslamper** og **tekst**
- 📏 **Afstandsmåling** i meter direkte på kortet
- 📐 **Standardplaner**, som drejes efter vejens retning med to klik: indsnævring, arbejde i fortov, signalregulering, cykelsti spærret, vejlukning med omkørsel og landevej i 80 km/t
- ↩️ Fortryd og gentag, tastaturgenveje og automatisk gem
- 📄 **PDF (A4/A3) og PNG** med tegningshoved, nordpil, målestok og en liste over tavlerne i planen
- 👤 Konto er valgfri: du kan tegne og eksportere uden at logge ind

<p align="center">
  <img src="docs/eksport.jpg" alt="Eksporteret skilteplan med tegningshoved, nordpil, målestok og tavleliste" width="100%">
</p>

**Hjemmesiden**

Siderne renderes på serveren, så søgemaskiner og AI-crawlere kan læse alt indhold.

- 13 guides om skilteplan, afmærkningsplan, gravetilladelse, rådighedstilladelse, regler, færdselstavler m.m., skrevet ud fra BEK 393/2025 og BEK 425/2023
- Sider om gravetilladelse og rådighedstilladelse for alle 98 kommuner
- Standardplaner som SVG-tegninger med egne sider
- `sitemap.xml`, `llms.txt` og schema.org (SoftwareApplication, FAQPage, Article, BreadcrumbList)

<p align="center">
  <img src="docs/forside.png" alt="Forsiden" width="49%">
  <img src="docs/standardplan.png" alt="Side for en standardplan" width="49%">
</p>

## Kom i gang

### Med Docker

```bash
git clone https://github.com/NoahBohme/vejplan.git
cd vejplan
docker compose up -d
```

Åbn <http://localhost:8000>. Data gemmes i Docker-volumen `vejplan-data`.

### Uden Docker

Kræver Python 3.10+.

```bash
git clone https://github.com/NoahBohme/vejplan.git
cd vejplan
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload
```

Åbn <http://127.0.0.1:8000>. Databasen oprettes automatisk i `data/vejplan.sqlite`.

### Konfiguration

Alt er valgfrit og sættes som miljøvariabler.

| Variabel | Standard | Hvad den gør |
|---|---|---|
| `BRAND` | `Vejplan` | Navnet overalt på siden, også i guiderne (`{{ brand }}`) |
| `SITE_URL` | `https://vejplan.noahbohme.com` | Bruges i canonical-links, sitemap og schema.org |
| `PRODUCTION` | tom | Sæt til `1` for at tillade indeksering. Ellers sendes `noindex` |
| `DEMO` | tom | Sæt til `1` for at vise et demo-banner |
| `SECRET_KEY` | genereres | Nøgle til login-cookies. Gemmes i `data/secret.key`, hvis den ikke er sat |
| `DB_DATABASE` | `data/vejplan.sqlite` | Sti til SQLite-databasen |
| `REPO_URL` | dette repo | Link til koden i menu og footer |
| `CONTACT_EMAIL` | tom | Vises på privatlivssiden, hvis sat |

## Sådan er det bygget

Bevidst kedelig teknik, så det er let at drive og rette i: ingen build-step, ingen JavaScript-framework og ingen eksterne konti.

```
app.py             FastAPI: sider, login, projekt-API, sitemap, llms.txt
plans.py           Standardplaner i lokale meter (x langs vejen, y på tværs)
templates/         Jinja2. _plan.html tegner standardplaner som SVG
static/js/editor.js   Editoren: Leaflet + én state, der tegnes om ved hver ændring
static/signs/      105 SVG-tavler + signs.json (kode, navn, kategori, licens, kilde)
content/guides/    Guides i Markdown med YAML-front matter
content/kommuner.json   98 kommuner med kode, region, byer og intro
```

- **Backend:** FastAPI, Jinja2, SQLite, scrypt-hashede adgangskoder og signerede session-cookies
- **Editor:** Leaflet 1.9, html-to-image og jsPDF (ligger i `static/vendor`, ingen CDN)
- **Kort:** OpenStreetMap-fliser og Esri World Imagery. Adressesøgning via [Photon](https://photon.komoot.io) (OpenStreetMap)
- **Skrift:** Archivo, hostet lokalt

Standardplaner er defineret én gang i `plans.py` og bruges to steder: som SVG-tegninger på hjemmesiden og som skabeloner i editoren, hvor de roteres og projiceres ned på kortet.

## Licenser

- **Kode:** [MIT](LICENSE)
- **Tavler:** de officielle danske færdselstavler er public domain (offentlige værker efter ophavsretslovens § 9). Filerne kommer fra Wikimedia Commons, og kilde og licens står for hver tavle i `static/signs/signs.json`. Hastighedstavlerne for andre værdier end 60 er sat sammen af tal fra andre public domain-tavler og er markeret i manifestet.
- **Kortdata:** © OpenStreetMap-bidragydere (ODbL). Luftfoto © Esri m.fl.

## Bidrag

Issues og pull requests er velkomne, også rettelser til guiderne. Det, der mangler mest:

- [ ] **Afmærkningsmateriel** fra bekendtgørelsen (N42–N46 kantpæle, markeringskegler og lygter, O41–O45 retningspile og bomme). De findes ikke frit tilgængeligt og skal tegnes efter bekendtgørelsens tegninger
- [ ] Symbol for midlertidigt signalanlæg
- [ ] Kørekurver
- [ ] Deling af planer i et firma
- [ ] Undertavler sat direkte under en tavle
- [ ] Ortofoto fra Dataforsyningen (kræver gratis token)

## Ansvar

Vejplan er et tegneværktøj. Den, der laver planen, har ansvaret for, at afmærkningen følger vejreglerne og vejmyndighedens krav. Standardplanerne er skematiske eksempler og skal altid tilpasses stedet.

---

<p align="center"><sub>Lavet i Danmark. Brug det, ret i det, del det.</sub></p>
