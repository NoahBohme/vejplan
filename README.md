# Vejplan

Skilteplaner og afmærkningsplaner til vejarbejde i browseren. FastAPI + Jinja (server-renderet for SEO), SQLite, Leaflet-editor.

- `app.py` – sider, auth, API, sitemap, llms.txt
- `plans.py` – standardplaner (meter-koordinater), bruges både i editor og SVG-previews
- `content/` – guides (Markdown + front matter), kommuner.json, faq.json. `{{ brand }}` erstattes med BRAND
- `static/signs/` – officielle danske tavler (PD, fra Wikimedia Commons) + signs.json

Env: `BRAND`, `SITE_URL`, `PRODUCTION=1` (slår indeksering til), `SECRET_KEY`, `DB_DATABASE`, `CONTACT_EMAIL`.
Staging er `noindex` indtil `PRODUCTION=1`.
