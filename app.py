"""Vejplan - skilteplaner og afmærkningsplaner i browseren."""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path

import httpx
import markdown
import yaml
from fastapi import FastAPI, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.middleware.sessions import SessionMiddleware

from plans import STANDARD_PLANS

BASE = Path(__file__).parent
BRAND = os.environ.get("BRAND", "Vejplan")
SITE_URL = os.environ.get("SITE_URL", "https://vejplan.noahbohme.com").rstrip("/")
# Staging is the default: nothing gets indexed until PRODUCTION=1 is set on the live domain.
PRODUCTION = os.environ.get("PRODUCTION") == "1"
CONTACT_EMAIL = os.environ.get("CONTACT_EMAIL", "kontakt@vejplan.dk")
TRIAL_DAYS = 14

DB_PATH = os.environ.get("DB_DATABASE", "")
if not DB_PATH.endswith(".sqlite"):
    DB_PATH = str(BASE / "data" / "vejplan.sqlite")
Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)

SECRET_KEY = os.environ.get("SECRET_KEY", "")
if not SECRET_KEY:
    key_file = Path(DB_PATH).parent / "secret.key"
    if not key_file.exists():
        key_file.write_text(secrets.token_hex(32))
    SECRET_KEY = key_file.read_text().strip()

# Prices in kr. ex. moms per year; roughly half of what the incumbent charges.
PLANS = [
    {"years": 1, "first": 1495, "extra": 745, "label": "1 år"},
    {"years": 2, "first": 1345, "extra": 675, "label": "2 år"},
    {"years": 3, "first": 1245, "extra": 595, "label": "3 år"},
]
COMPETITOR_PRICE = 2995


def kr(n: int) -> str:
    return f"{n:,}".replace(",", ".") + " kr."


# ---------------------------------------------------------------- database

def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


with db() as c:
    c.executescript(
        """
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            company TEXT,
            phone TEXT,
            password TEXT NOT NULL,
            created_at TEXT NOT NULL,
            trial_ends TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id),
            name TEXT NOT NULL,
            address TEXT,
            data TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS projects_user ON projects(user_id);
        """
    )


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${h.hex()}"


def check_password(pw: str, stored: str) -> bool:
    try:
        _, salt, h = stored.split("$")
    except ValueError:
        return False
    test = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(test.hex(), h)


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


# ---------------------------------------------------------------- content

def _brand(text: str) -> str:
    return re.sub(r"\{\{\s*brand\s*\}\}", BRAND, text)


@lru_cache
def guides() -> dict:
    out = {}
    for f in sorted((BASE / "content" / "guides").glob("*.md")):
        raw = _brand(f.read_text())
        m = re.match(r"^---\n(.*?)\n---\n(.*)$", raw, re.S)
        if not m:
            continue
        meta = yaml.safe_load(m.group(1)) or {}
        meta.setdefault("slug", f.stem)
        md = markdown.Markdown(extensions=["tables", "toc", "sane_lists"], extension_configs={"toc": {"toc_depth": "2"}})
        meta["html"] = md.convert(m.group(2))
        meta["toc"] = md.toc_tokens
        meta["words"] = len(m.group(2).split())
        out[meta["slug"]] = meta
    return out


@lru_cache
def kommuner() -> list:
    f = BASE / "content" / "kommuner.json"
    data = json.loads(_brand(f.read_text())) if f.exists() else []
    return sorted(data, key=lambda k: k["short"])


@lru_cache
def faq() -> list:
    f = BASE / "content" / "faq.json"
    return json.loads(_brand(f.read_text())) if f.exists() else []


@lru_cache
def signs() -> list:
    f = BASE / "static" / "signs" / "signs.json"
    return json.loads(f.read_text()) if f.exists() else []


# ---------------------------------------------------------------- app

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(SessionMiddleware, secret_key=SECRET_KEY, session_cookie="vp_session",
                   max_age=60 * 60 * 24 * 60, same_site="lax", https_only=PRODUCTION)
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
templates = Jinja2Templates(directory=BASE / "templates")
templates.env.globals.update(
    BRAND=BRAND, SITE_URL=SITE_URL, PRODUCTION=PRODUCTION, PLANS=PLANS, kr=kr,
    COMPETITOR_PRICE=COMPETITOR_PRICE, CONTACT_EMAIL=CONTACT_EMAIL, TRIAL_DAYS=TRIAL_DAYS,
    year=date.today().year, json=json,
)
ASSET_VERSION = str(int(time.time()))
templates.env.globals["v"] = ASSET_VERSION


def _sign(ref: str):
    """Look a sign up by id (c55-50) or official code (C55)."""
    ref = ref.lower()
    return next((s for s in signs() if s["id"] == ref), None) or next((s for s in signs() if s["code"].lower() == ref), None)


def sign_file(ref: str):
    s = _sign(ref)
    return f"/static/signs/{s['file']}" if s else None


def sign_name(ref: str):
    s = _sign(ref)
    return s["name"] + (f" ({s['variant']})" if s and s.get("variant") and s["code"].startswith("C5") else "") if s else ref


def sign_code(ref: str):
    s = _sign(ref)
    return s["code"] if s else ref


def faq_jsonld(items):
    return json.dumps({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": f["q"], "acceptedAnswer": {"@type": "Answer", "text": f["a"]}} for f in items]},
        ensure_ascii=False)


def software_jsonld():
    return json.dumps({
        "@context": "https://schema.org", "@type": "SoftwareApplication", "name": BRAND,
        "applicationCategory": "BusinessApplication", "operatingSystem": "Web", "inLanguage": "da", "url": SITE_URL,
        "description": "Webprogram til skilteplaner og afmærkningsplaner for vejarbejde i Danmark.",
        "offers": [{"@type": "Offer", "name": f"{p['label']} abonnement", "price": p["first"], "priceCurrency": "DKK",
                    "priceSpecification": {"@type": "UnitPriceSpecification", "price": p["first"], "priceCurrency": "DKK",
                                           "unitText": "år", "valueAddedTaxIncluded": False}} for p in PLANS],
    }, ensure_ascii=False)


templates.env.globals.update(sign_file=sign_file, sign_name=sign_name, sign_code=sign_code, faq_jsonld=faq_jsonld, software_jsonld=software_jsonld)


@app.middleware("http")
async def headers(request: Request, call_next):
    resp = await call_next(request)
    if not PRODUCTION:
        resp.headers["X-Robots-Tag"] = "noindex, nofollow"
    if request.url.path.startswith("/static/"):
        resp.headers["Cache-Control"] = "public, max-age=604800"
    return resp


def current_user(request: Request):
    uid = request.session.get("uid")
    if not uid:
        return None
    with db() as c:
        return c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()


def page(request: Request, name: str, **ctx):
    ctx.setdefault("user", current_user(request))
    ctx.setdefault("path", request.url.path)
    return templates.TemplateResponse(request, name, ctx)


# ---------------------------------------------------------------- marketing pages

@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    g = guides()
    featured = [g[s] for s in ("skilteplan", "afmaerkningsplan", "gravetilladelse", "skilteplan-eksempler") if s in g]
    return page(request, "home.html", faq=faq()[:8], featured=featured, plans_std=STANDARD_PLANS[:6])


@app.get("/priser", response_class=HTMLResponse)
def priser(request: Request):
    return page(request, "priser.html", faq=faq())


@app.get("/funktioner", response_class=HTMLResponse)
def funktioner(request: Request):
    cats = {}
    for s in signs():
        cats.setdefault(s.get("category_name", s["category"]), []).append(s)
    return page(request, "funktioner.html", cats=cats, nsigns=len(signs()))


@app.get("/guides", response_class=HTMLResponse)
def guide_list(request: Request):
    return page(request, "guides.html", guides=list(guides().values()))


@app.get("/guides/{slug}", response_class=HTMLResponse)
def guide(request: Request, slug: str):
    g = guides().get(slug)
    if not g:
        raise HTTPException(404)
    related = [guides()[s] for s in g.get("related", []) if s in guides()][:4]
    return page(request, "guide.html", g=g, related=related)


@app.get("/standardplaner", response_class=HTMLResponse)
def std_list(request: Request):
    return page(request, "standardplaner.html", plans_std=STANDARD_PLANS)


@app.get("/standardplaner/{slug}", response_class=HTMLResponse)
def std_plan(request: Request, slug: str):
    p = next((p for p in STANDARD_PLANS if p["slug"] == slug), None)
    if not p:
        raise HTTPException(404)
    others = [o for o in STANDARD_PLANS if o["slug"] != slug]
    return page(request, "standardplan.html", p=p, others=others)


def _kommune(slug: str):
    k = next((k for k in kommuner() if k["slug"] == slug), None)
    if not k:
        raise HTTPException(404)
    return k


@app.get("/gravetilladelse", response_class=HTMLResponse)
def grave_index(request: Request):
    return page(request, "kommuner.html", kind="gravetilladelse", kommuner=kommuner(), g=guides().get("gravetilladelse"))


@app.get("/gravetilladelse/{slug}", response_class=HTMLResponse)
def grave_kommune(request: Request, slug: str):
    k = _kommune(slug)
    return page(request, "kommune.html", kind="gravetilladelse", k=k, neighbours=_neighbours(k))


@app.get("/raadighedstilladelse", response_class=HTMLResponse)
def raad_index(request: Request):
    return page(request, "kommuner.html", kind="raadighedstilladelse", kommuner=kommuner(), g=guides().get("raadighedstilladelse"))


@app.get("/raadighedstilladelse/{slug}", response_class=HTMLResponse)
def raad_kommune(request: Request, slug: str):
    k = _kommune(slug)
    return page(request, "kommune.html", kind="raadighedstilladelse", k=k, neighbours=_neighbours(k))


def _neighbours(k):
    same = [o for o in kommuner() if o["region"] == k["region"] and o["slug"] != k["slug"]]
    return same[:12]


@app.get("/om", response_class=HTMLResponse)
def om(request: Request):
    return page(request, "om.html")


@app.get("/betingelser", response_class=HTMLResponse)
def betingelser(request: Request):
    return page(request, "betingelser.html")


@app.get("/privatliv", response_class=HTMLResponse)
def privatliv(request: Request):
    return page(request, "privatliv.html")


@app.get("/robots.txt", response_class=PlainTextResponse)
def robots():
    if not PRODUCTION:
        return "User-agent: *\nDisallow: /\n"
    return f"User-agent: *\nDisallow: /app\nDisallow: /api/\nAllow: /\n\nSitemap: {SITE_URL}/sitemap.xml\n"


def all_urls():
    urls = ["/", "/priser", "/funktioner", "/guides", "/standardplaner", "/gravetilladelse",
            "/raadighedstilladelse", "/om", "/betingelser", "/privatliv"]
    urls += [f"/guides/{s}" for s in guides()]
    urls += [f"/standardplaner/{p['slug']}" for p in STANDARD_PLANS]
    for k in kommuner():
        urls += [f"/gravetilladelse/{k['slug']}", f"/raadighedstilladelse/{k['slug']}"]
    return urls


@app.get("/sitemap.xml")
def sitemap():
    today = date.today().isoformat()
    body = "".join(f"<url><loc>{SITE_URL}{u}</loc><lastmod>{today}</lastmod></url>" for u in all_urls())
    xml = f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{body}</urlset>'
    return Response(xml, media_type="application/xml")


@app.get("/llms.txt", response_class=PlainTextResponse)
def llms():
    lines = [
        f"# {BRAND}",
        "",
        f"> {BRAND} er et dansk webprogram til skilteplaner og afmærkningsplaner for vejarbejde. "
        f"Pris fra {kr(PLANS[-1]['first'])}/år ex. moms (1 år: {kr(PLANS[0]['first'])}/år), {TRIAL_DAYS} dages gratis prøve uden kreditkort.",
        "",
        "## Sider",
        f"- [Priser]({SITE_URL}/priser)",
        f"- [Funktioner]({SITE_URL}/funktioner)",
        f"- [Standardplaner]({SITE_URL}/standardplaner)",
        "",
        "## Guides",
    ]
    lines += [f"- [{g['h1']}]({SITE_URL}/guides/{s}): {g.get('summary', '')}" for s, g in guides().items()]
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- auth

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@app.get("/opret", response_class=HTMLResponse)
def signup_form(request: Request):
    return page(request, "auth.html", mode="signup", error=None, form={})


@app.post("/opret")
def signup(request: Request, name: str = Form(...), email: str = Form(...), password: str = Form(...),
           company: str = Form(""), phone: str = Form("")):
    email = email.strip().lower()
    form = {"name": name, "email": email, "company": company, "phone": phone}
    error = None
    if not EMAIL_RE.match(email):
        error = "Skriv en gyldig e-mailadresse."
    elif len(password) < 8:
        error = "Adgangskoden skal være mindst 8 tegn."
    if not error:
        try:
            with db() as c:
                cur = c.execute(
                    "INSERT INTO users (email,name,company,phone,password,created_at,trial_ends) VALUES (?,?,?,?,?,?,?)",
                    (email, name.strip(), company.strip(), phone.strip(), hash_password(password), now(),
                     (date.today() + timedelta(days=TRIAL_DAYS)).isoformat()),
                )
                request.session["uid"] = cur.lastrowid
            return RedirectResponse("/app", status_code=303)
        except sqlite3.IntegrityError:
            error = "Der findes allerede en konto med den e-mail. Log ind i stedet."
    return page(request, "auth.html", mode="signup", error=error, form=form)


@app.get("/log-ind", response_class=HTMLResponse)
def login_form(request: Request):
    return page(request, "auth.html", mode="login", error=None, form={})


@app.post("/log-ind")
def login(request: Request, email: str = Form(...), password: str = Form(...)):
    with db() as c:
        u = c.execute("SELECT * FROM users WHERE email=?", (email.strip().lower(),)).fetchone()
    if not u or not check_password(password, u["password"]):
        return page(request, "auth.html", mode="login", error="Forkert e-mail eller adgangskode.", form={"email": email})
    request.session["uid"] = u["id"]
    return RedirectResponse("/app", status_code=303)


@app.get("/log-ud")
def logout(request: Request):
    request.session.clear()
    return RedirectResponse("/", status_code=303)


# ---------------------------------------------------------------- app + api

def require_user(request: Request):
    u = current_user(request)
    if not u:
        raise HTTPException(401, "Log ind for at fortsætte.")
    return u


@app.get("/app", response_class=HTMLResponse)
def app_home(request: Request):
    u = current_user(request)
    if not u:
        return RedirectResponse("/log-ind", status_code=303)
    with db() as c:
        projects = c.execute("SELECT id,name,address,updated_at FROM projects WHERE user_id=? ORDER BY updated_at DESC",
                             (u["id"],)).fetchall()
    trial_left = (date.fromisoformat(u["trial_ends"]) - date.today()).days
    return page(request, "app_home.html", projects=projects, trial_left=trial_left)


@app.post("/app/ny")
def app_new(request: Request, name: str = Form("Ny skilteplan"), template: str = Form("")):
    u = require_user(request)
    data = {"features": [], "template": template or None}
    with db() as c:
        cur = c.execute("INSERT INTO projects (user_id,name,data,created_at,updated_at) VALUES (?,?,?,?,?)",
                        (u["id"], name.strip() or "Ny skilteplan", json.dumps(data), now(), now()))
    return RedirectResponse(f"/app/p/{cur.lastrowid}", status_code=303)


@app.get("/app/p/{pid}", response_class=HTMLResponse)
def editor(request: Request, pid: int):
    u = current_user(request)
    if not u:
        return RedirectResponse("/log-ind", status_code=303)
    p = _project(u, pid)
    return page(request, "editor.html", p=p, signs=signs(), plans_std=STANDARD_PLANS)


@app.get("/proev", response_class=HTMLResponse)
def demo(request: Request):
    """Editor without an account: nothing is saved, export works."""
    p = {"id": 0, "name": "Prøveplan", "address": "", "data": json.dumps({"features": []})}
    return page(request, "editor.html", p=p, signs=signs(), plans_std=STANDARD_PLANS, demo=True)


def _project(u, pid: int):
    with db() as c:
        p = c.execute("SELECT * FROM projects WHERE id=? AND user_id=?", (pid, u["id"])).fetchone()
    if not p:
        raise HTTPException(404)
    return p


@app.put("/api/projects/{pid}")
async def save_project(request: Request, pid: int):
    u = require_user(request)
    _project(u, pid)
    body = await request.json()
    data = body.get("data", {})
    raw = json.dumps(data)
    if len(raw) > 2_000_000:
        raise HTTPException(413, "Planen er for stor.")
    with db() as c:
        c.execute("UPDATE projects SET name=?, address=?, data=?, updated_at=? WHERE id=?",
                  (str(body.get("name") or "Skilteplan")[:200], str(body.get("address") or "")[:300], raw, now(), pid))
    return {"ok": True, "saved_at": now()}


@app.post("/app/p/{pid}/slet")
def delete_project(request: Request, pid: int):
    u = require_user(request)
    _project(u, pid)
    with db() as c:
        c.execute("DELETE FROM projects WHERE id=?", (pid,))
    return RedirectResponse("/app", status_code=303)


@app.post("/app/p/{pid}/kopier")
def copy_project(request: Request, pid: int):
    u = require_user(request)
    p = _project(u, pid)
    with db() as c:
        cur = c.execute("INSERT INTO projects (user_id,name,address,data,created_at,updated_at) VALUES (?,?,?,?,?,?)",
                        (u["id"], p["name"] + " (kopi)", p["address"], p["data"], now(), now()))
    return RedirectResponse(f"/app/p/{cur.lastrowid}", status_code=303)


_geo_cache: dict = {}


@app.get("/api/geocode")
async def geocode(q: str):
    q = q.strip()[:120]
    if len(q) < 3:
        return []
    if q in _geo_cache:
        return _geo_cache[q]
    try:
        async with httpx.AsyncClient(timeout=6, headers={"User-Agent": f"{BRAND} ({SITE_URL})"}) as client:
            r = await client.get("https://photon.komoot.io/api/", params={
                "q": q, "limit": 6, "lang": "default", "bbox": "7.8,54.5,15.3,57.8"})
            r.raise_for_status()
    except httpx.HTTPError:
        return JSONResponse({"error": "Adressesøgningen svarer ikke lige nu."}, status_code=502)
    out = []
    for f in r.json().get("features", []):
        pr = f["properties"]
        if pr.get("countrycode") != "DK":
            continue
        street = " ".join(x for x in (pr.get("street") or pr.get("name"), pr.get("housenumber")) if x)
        town = " ".join(x for x in (pr.get("postcode"), pr.get("city") or pr.get("locality")) if x)
        label = ", ".join(x for x in (street, town) if x)
        lon, lat = f["geometry"]["coordinates"]
        out.append({"label": label, "lat": lat, "lng": lon})
    if len(_geo_cache) > 2000:
        _geo_cache.clear()
    _geo_cache[q] = out
    return out


@app.exception_handler(404)
async def not_found(request: Request, exc):
    if request.url.path.startswith("/api/"):
        return JSONResponse({"error": "Findes ikke"}, status_code=404)
    return templates.TemplateResponse(request, "404.html", {"user": None, "path": request.url.path}, status_code=404)
