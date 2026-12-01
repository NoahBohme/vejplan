/* Vejplan editor: one state object, re-rendered into Leaflet layers on every change. */
(() => {
  "use strict";
  const VP = window.VP;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const SIGNS = Object.fromEntries(VP.signs.map(s => [s.id, s]));
  const signOf = ref => SIGNS[ref] || SIGNS[String(ref).toLowerCase()] || VP.signs.find(s => s.code.toUpperCase() === String(ref).toUpperCase());
  const signLabel = s => s.code + (s.variant ? ` ${s.variant}` : "");
  const uid = () => Math.random().toString(36).slice(2, 10);

  const state = {
    name: $("#pname").value,
    address: $("#addr").value,
    view: VP.data.view || null,
    base: VP.data.base || "light",
    meta: VP.data.meta || {},
    features: (VP.data.features || []).map(f => ({ id: uid(), ...f })),
  };
  let selected = null;
  let mode = "select";
  let pendingSign = null;
  let draft = null; // points of the line being drawn

  // ------------------------------------------------------------ map
  const map = L.map("map", { zoomControl: true, doubleClickZoom: false, maxZoom: 21, zoomSnap: 0.25, preferCanvas: false });
  window.vpMap = map; // handy for debugging and scripted screenshots
  const bases = {
    osm: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 21, maxNativeZoom: 19, crossOrigin: true,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }),
    photo: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 21, maxNativeZoom: 19, crossOrigin: true, attribution: "Luftfoto &copy; Esri, Maxar, Earthstar Geographics" }),
  };
  let baseLayer = null;
  function setBase(name) {
    if (!["light", "osm", "photo"].includes(name)) name = "light";
    const tiles = name === "photo" ? bases.photo : bases.osm;
    if (baseLayer !== tiles) { if (baseLayer) map.removeLayer(baseLayer); baseLayer = tiles.addTo(map); }
    $("#map").classList.toggle("muted", name === "light");
    state.base = name;
    $$(".ed-top [data-base]").forEach(b => b.setAttribute("aria-pressed", b.dataset.base === name));
  }
  setBase(state.base);
  if (state.view) map.setView([state.view.lat, state.view.lng], state.view.zoom);
  else map.setView([56.0, 10.6], 7);
  L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);

  const layer = L.layerGroup().addTo(map);
  const draftLayer = L.layerGroup().addTo(map);

  // ------------------------------------------------------------ geometry helpers
  const M = 111320;
  function offset(lat, lng, east, north) {
    return [lat + north / M, lng + east / (M * Math.cos(lat * Math.PI / 180))];
  }
  function dist(a, b) { return L.latLng(a).distanceTo(L.latLng(b)); }
  function pathLength(pts) { let d = 0; for (let i = 1; i < pts.length; i++) d += dist(pts[i - 1], pts[i]); return d; }
  function pointsAlong(pts, spacing) {
    const out = [L.latLng(pts[0])];
    let carry = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = L.latLng(pts[i - 1]), b = L.latLng(pts[i]);
      const seg = a.distanceTo(b);
      let t = spacing - carry;
      while (t <= seg) {
        const f = t / seg;
        out.push(L.latLng(a.lat + (b.lat - a.lat) * f, a.lng + (b.lng - a.lng) * f));
        t += spacing;
      }
      carry = seg - (t - spacing);
    }
    const last = L.latLng(pts[pts.length - 1]);
    if (out[out.length - 1].distanceTo(last) > spacing * 0.4) out.push(last);
    return out;
  }
  const fmtM = m => (m < 1000 ? m.toFixed(m < 20 ? 1 : 0).replace(".", ",") + " m" : (m / 1000).toFixed(2).replace(".", ",") + " km");
  function signPx(f) {
    const z = map.getZoom();
    return Math.max(14, Math.min(96, 34 * Math.pow(2, z - 19) * (f.size || 1)));
  }

  // ------------------------------------------------------------ render
  function render() {
    layer.clearLayers();
    for (const f of state.features) {
      const sel = selected === f.id;
      const on = l => { l.on("click", e => { if (mode === "select") { L.DomEvent.stopPropagation(e); select(f.id); } }); return l.addTo(layer); };
      if (f.t === "sign") {
        const s = signOf(f.code);
        const px = signPx(f);
        const ratio = s ? s.h / s.w : 1;
        const w = ratio > 1 ? px / ratio : px, h = ratio > 1 ? px : px * ratio;
        const icon = L.divIcon({
          className: "vp-sign" + (sel ? " sel" : ""), iconSize: [w, h], iconAnchor: [w / 2, h / 2],
          html: s ? `<img src="/static/signs/${s.file}" alt="${f.code}" style="transform:rotate(${f.rot || 0}deg)">` : `<b>${f.code}</b>`,
        });
        const m = on(L.marker([f.lat, f.lng], { icon, draggable: mode === "select", title: s ? `${signLabel(s)} ${s.name}` : f.code }));
        m.on("dragend", e => { const p = e.target.getLatLng(); f.lat = p.lat; f.lng = p.lng; commit(); });
      } else if (f.t === "text") {
        const icon = L.divIcon({ className: "vp-text" + (sel ? " sel" : ""), iconSize: [0, 0],
          html: `<span style="font-size:${13 * (f.size || 1)}px">${escapeHtml(f.text || "Tekst")}</span>` });
        const m = on(L.marker([f.lat, f.lng], { icon, draggable: mode === "select" }));
        m.on("dragend", e => { const p = e.target.getLatLng(); f.lat = p.lat; f.lng = p.lng; commit(); });
      } else if (f.t === "lamp") {
        const m = on(L.circleMarker([f.lat, f.lng], { radius: 6, color: "#22272B", weight: sel ? 3 : 1.5, fillColor: "#F2C200", fillOpacity: 1 }));
        if (mode === "select") makeDraggablePoint(m, f);
      } else if (f.t === "zone") {
        on(L.polygon(f.pts, { color: "#C8102E", weight: sel ? 3 : 2, dashArray: "6 4", fillColor: "#F2C200", fillOpacity: 0.45 }));
      } else if (f.t === "barrier") {
        on(L.polyline(f.pts, { color: "#fff", weight: sel ? 9 : 7, opacity: 1 }));
        on(L.polyline(f.pts, { color: "#C8102E", weight: sel ? 9 : 7, dashArray: "7 7", lineCap: "butt" }));
      } else if (f.t === "cones") {
        on(L.polyline(f.pts, { color: "#F26B1D", weight: 10, opacity: sel ? 0.25 : 0.001 }));
        for (const p of pointsAlong(f.pts, f.spacing || 5)) {
          on(L.circleMarker(p, { radius: 4.5, color: "#fff", weight: 1.5, fillColor: "#F26B1D", fillOpacity: 1 }));
        }
      } else if (f.t === "measure") {
        const l = on(L.polyline(f.pts, { color: "#22272B", weight: 2, dashArray: "4 4" }));
        l.bindTooltip(fmtM(pathLength(f.pts)), { permanent: true, direction: "center", className: "vp-measure" });
      }
      if (sel && f.pts) drawVertices(f);
    }
    renderProps();
  }

  function makeDraggablePoint(cm, f) {
    cm.on("mousedown", e => {
      if (mode !== "select") return;
      L.DomEvent.stop(e);
      select(f.id, false);
      map.dragging.disable();
      const move = ev => cm.setLatLng(ev.latlng);
      map.on("mousemove", move);
      map.once("mouseup", ev => {
        map.off("mousemove", move);
        map.dragging.enable();
        f.lat = ev.latlng.lat; f.lng = ev.latlng.lng;
        commit();
      });
    });
  }

  function drawVertices(f) {
    f.pts.forEach((p, i) => {
      const v = L.marker(p, { draggable: true, icon: L.divIcon({ className: "vp-vertex", iconSize: [12, 12] }), zIndexOffset: 1000 }).addTo(layer);
      v.on("drag", e => { const q = e.target.getLatLng(); f.pts[i] = [q.lat, q.lng]; });
      v.on("dragend", () => commit());
      v.on("contextmenu", e => { L.DomEvent.stop(e); if (f.pts.length > 2) { f.pts.splice(i, 1); commit(); } });
    });
  }

  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // ------------------------------------------------------------ properties panel
  const props = $("#props");
  function renderProps() {
    const f = state.features.find(x => x.id === selected);
    if (!f) { props.hidden = true; return; }
    props.hidden = false;
    const del = `<div class="btns"><button class="btn ghost sm" data-act="dup">Duplikér</button><button class="btn ghost sm" data-act="del">Slet</button></div>`;
    let html = "";
    if (f.t === "sign") {
      const s = signOf(f.code);
      html = `<h2>${s ? signLabel(s) : f.code}</h2><p>${s ? escapeHtml(s.name) : ""}</p>${s ? `<img src="/static/signs/${s.file}" alt="">` : ""}
        <div class="row"><label for="p-rot">Rotation: <span id="p-rot-v">${f.rot || 0}°</span></label><input id="p-rot" type="range" min="-180" max="180" step="5" value="${f.rot || 0}"></div>
        <div class="row"><label for="p-size">Størrelse</label><input id="p-size" type="range" min="0.5" max="2.5" step="0.1" value="${f.size || 1}"></div>`;
    } else if (f.t === "text") {
      html = `<h2>Tekst</h2><div class="row"><label for="p-text">Tekst</label><input id="p-text" type="text" value="${escapeHtml(f.text || "")}"></div>
        <div class="row"><label for="p-size">Størrelse</label><input id="p-size" type="range" min="0.6" max="2.5" step="0.1" value="${f.size || 1}"></div>`;
    } else if (f.t === "cones") {
      const n = pointsAlong(f.pts, f.spacing || 5).length;
      html = `<h2>Kegler</h2><p>${n} kegler på ${fmtM(pathLength(f.pts))}.</p>
        <div class="row"><label for="p-sp">Afstand mellem kegler: <span id="p-sp-v">${f.spacing || 5} m</span></label><input id="p-sp" type="range" min="1" max="25" step="0.5" value="${f.spacing || 5}"></div>
        <p class="ed-hint">Træk i punkterne for at flytte linjen. Højreklik et punkt for at fjerne det.</p>`;
    } else {
      const names = { zone: "Arbejdsområde", barrier: "Afspærringsbom", measure: "Måling", lamp: "Advarselslampe" };
      html = `<h2>${names[f.t]}</h2>` + (f.pts ? `<p>${f.t === "zone" ? "Omkreds" : "Længde"}: ${fmtM(pathLength(f.t === "zone" ? [...f.pts, f.pts[0]] : f.pts))}</p><p class="ed-hint">Træk i punkterne for at flytte. Højreklik et punkt for at fjerne det.</p>` : "");
    }
    props.innerHTML = html + del;
    const live = (id, fn) => { const el = $("#" + id, props); if (el) { el.addEventListener("input", () => { fn(el.value); render(); }); el.addEventListener("change", () => commit()); } };
    live("p-rot", v => { f.rot = +v; });
    live("p-size", v => { f.size = +v; });
    live("p-sp", v => { f.spacing = +v; });
    const t = $("#p-text", props);
    if (t) { t.addEventListener("input", () => { f.text = t.value; layerRefreshSoon(); }); t.addEventListener("change", () => commit()); }
    $("[data-act=del]", props).onclick = () => removeSelected();
    $("[data-act=dup]", props).onclick = () => {
      const c = JSON.parse(JSON.stringify(f)); c.id = uid();
      if (c.lat != null) { [c.lat, c.lng] = offset(c.lat, c.lng, 3, -3); }
      if (c.pts) c.pts = c.pts.map(p => offset(p[0], p[1], 3, -3));
      state.features.push(c); selected = c.id; commit();
    };
  }
  let refreshTimer;
  function layerRefreshSoon() { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => { const keep = document.activeElement; render(); if (keep && keep.id) { const el = $("#" + keep.id); if (el) { el.focus(); if (el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); } } }, 150); }

  function select(id, rerender = true) { selected = id; if (rerender) render(); }
  function removeSelected() {
    if (!selected) return;
    state.features = state.features.filter(f => f.id !== selected);
    selected = null; commit();
  }

  // ------------------------------------------------------------ history + save
  const history = [], future = [];
  let last = snapshot();
  function snapshot() { return JSON.stringify(state.features); }
  function commit() {
    const now = snapshot();
    if (now !== last) { history.push(last); future.length = 0; last = now; if (history.length > 100) history.shift(); }
    updateUndo(); render(); scheduleSave();
  }
  function restore(s) { state.features = JSON.parse(s); last = s; selected = null; render(); scheduleSave(); updateUndo(); }
  function updateUndo() { $("#undo").disabled = !history.length; $("#redo").disabled = !future.length; }
  $("#undo").onclick = () => { if (history.length) { future.push(last); restore(history.pop()); } };
  $("#redo").onclick = () => { if (future.length) { history.push(last); restore(future.pop()); } };

  const status = $("#status");
  let saveTimer;
  function scheduleSave() {
    if (VP.demo) return;
    status.textContent = "Ikke gemt"; status.classList.remove("err");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1200);
  }
  async function save() {
    const c = map.getCenter();
    state.view = { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
    const data = { features: state.features.map(({ id, ...f }) => f), view: state.view, base: state.base, meta: state.meta };
    try {
      status.textContent = "Gemmer...";
      const r = await fetch(`/api/projects/${VP.id}`, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: state.name, address: state.address, data }) });
      if (r.status === 401) throw new Error("Du er logget ud. Log ind i en ny fane, så gemmer vi igen.");
      if (!r.ok) throw new Error("Planen kunne ikke gemmes. Vi prøver igen om lidt.");
      status.textContent = "Gemt";
    } catch (e) {
      status.textContent = e.message; status.classList.add("err");
      clearTimeout(saveTimer); saveTimer = setTimeout(save, 8000);
    }
  }
  map.on("moveend", () => { if (!VP.demo) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 2500); } });
  $("#pname").addEventListener("input", e => { state.name = e.target.value; scheduleSave(); });
  window.addEventListener("beforeunload", e => { if (status.textContent !== "Gemt" && !VP.demo) { save(); } });

  // ------------------------------------------------------------ modes
  const hint = $("#mode-hint");
  const HINTS = {
    cones: "Klik for at sætte punkter for keglerækken. Dobbeltklik eller tryk Enter for at slutte.",
    barrier: "Klik for at sætte punkter for bommen. Dobbeltklik eller tryk Enter for at slutte.",
    zone: "Klik hjørnerne af arbejdsområdet. Dobbeltklik eller tryk Enter for at slutte.",
    measure: "Klik punkter for at måle. Dobbeltklik eller tryk Enter for at slutte.",
    lamp: "Klik på kortet for at sætte en advarselslampe.",
    text: "Klik på kortet, hvor teksten skal stå.",
  };
  function setMode(m, hintText) {
    finishDraft(true);
    mode = m;
    if (m !== "sign") { pendingSign = null; $$(".ed-sign").forEach(b => b.setAttribute("aria-pressed", "false")); }
    $$(".ed-tools [data-mode]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === m));
    $("#map").classList.toggle("placing", m !== "select");
    const txt = hintText || HINTS[m];
    hint.hidden = !txt;
    if (txt) hint.innerHTML = `${escapeHtml(txt)} <button type="button">Afslut</button>`, $("button", hint).onclick = () => { finishDraft(); setMode("select"); };
    if (m !== "select") selected = null;
    render();
  }
  $$(".ed-tools [data-mode]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));

  function finishDraft(cancel = false) {
    if (draft && !cancel) {
      const min = draft.type === "zone" ? 3 : 2;
      if (draft.pts.length >= min) {
        const f = { id: uid(), t: draft.type, pts: draft.pts };
        if (draft.type === "cones") f.spacing = 5;
        state.features.push(f);
        draft = null; draftLayer.clearLayers();
        commit();
        return;
      }
    }
    draft = null; draftLayer.clearLayers();
  }
  function drawDraft(cursor) {
    draftLayer.clearLayers();
    if (!draft) return;
    const pts = cursor ? [...draft.pts, [cursor.lat, cursor.lng]] : draft.pts;
    L.polyline(pts, { color: "#1565C0", weight: 2, dashArray: "5 5" }).addTo(draftLayer);
    if (pts.length > 1) L.tooltip({ permanent: true, direction: "right", className: "vp-measure", offset: [10, 0] })
      .setLatLng(pts[pts.length - 1]).setContent(fmtM(pathLength(pts))).addTo(draftLayer);
  }

  map.on("click", e => {
    const p = [e.latlng.lat, e.latlng.lng];
    if (tplPending) return placeTemplateClick(e.latlng);
    if (mode === "select") { if (selected) { selected = null; render(); } return; }
    if (mode === "sign" && pendingSign) {
      state.features.push({ id: uid(), t: "sign", code: pendingSign, lat: p[0], lng: p[1], rot: 0, size: 1 });
      commit(); return;
    }
    if (mode === "lamp") { state.features.push({ id: uid(), t: "lamp", lat: p[0], lng: p[1] }); commit(); return; }
    if (mode === "text") {
      const f = { id: uid(), t: "text", lat: p[0], lng: p[1], text: "Tekst", size: 1 };
      state.features.push(f); setMode("select"); selected = f.id; commit();
      setTimeout(() => { const t = $("#p-text"); if (t) { t.focus(); t.select(); } }, 30);
      return;
    }
    if (["cones", "barrier", "zone", "measure"].includes(mode)) {
      if (!draft) draft = { type: mode, pts: [] };
      draft.pts.push(p); drawDraft();
    }
  });
  map.on("dblclick", () => { if (draft) finishDraft(); });
  map.on("mousemove", e => { if (draft) drawDraft(e.latlng); });
  map.on("zoomend", render);

  document.addEventListener("keydown", e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); (e.shiftKey ? $("#redo") : $("#undo")).click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); $("#redo").click(); return; }
    if (typing) return;
    if (e.key === "Escape") { tplPending = null; setMode("select"); }
    else if (e.key === "Enter" && draft) finishDraft();
    else if ((e.key === "Delete" || e.key === "Backspace") && selected) { e.preventDefault(); removeSelected(); }
    else {
      const keys = { v: "select", k: "cones", b: "barrier", a: "zone", l: "lamp", t: "text", m: "measure" };
      if (keys[e.key.toLowerCase()] && !e.ctrlKey && !e.metaKey) setMode(keys[e.key.toLowerCase()]);
    }
  });

  // ------------------------------------------------------------ sign library
  const list = $("#sign-list");
  function renderSigns(q = "") {
    q = q.trim().toLowerCase();
    const groups = {};
    for (const s of VP.signs) {
      const hay = `${s.code} ${s.variant || ""} ${s.name} ${(s.keywords || []).join(" ")}`.toLowerCase();
      if (q && !hay.includes(q)) continue;
      (groups[s.category_name || s.category] ||= []).push(s);
    }
    list.innerHTML = Object.entries(groups).map(([cat, items]) => `
      <h3 class="ed-cat">${escapeHtml(cat)}</h3>
      <div class="ed-grid">${items.map(s => `<button type="button" class="ed-sign" draggable="true" data-code="${s.id}" title="${escapeHtml(signLabel(s) + " " + s.name)}" aria-pressed="${pendingSign === s.id}">
        <img src="/static/signs/${s.file}" alt="" loading="lazy"><span>${escapeHtml(signLabel(s))}</span></button>`).join("")}</div>`).join("")
      || `<p class="ed-hint">Ingen tavler matcher "${escapeHtml(q)}". Prøv koden, fx A39, eller et ord som "hastighed".</p>`;
  }
  renderSigns();
  $("#sign-q").addEventListener("input", e => renderSigns(e.target.value));
  list.addEventListener("click", e => {
    const b = e.target.closest(".ed-sign"); if (!b) return;
    const code = b.dataset.code;
    if (pendingSign === code) { setMode("select"); return; }
    { const s = signOf(code); setMode("sign", `Klik på kortet for at sætte ${s ? signLabel(s) + " " + s.name : code}. Du kan sætte flere.`); }
    pendingSign = code;
    $$(".ed-sign").forEach(x => x.setAttribute("aria-pressed", x.dataset.code === code));
  });
  list.addEventListener("dragstart", e => { const b = e.target.closest(".ed-sign"); if (b) e.dataTransfer.setData("text/vp-sign", b.dataset.code); });
  const mapEl = $("#map");
  mapEl.addEventListener("dragover", e => e.preventDefault());
  mapEl.addEventListener("drop", e => {
    e.preventDefault();
    const code = e.dataTransfer.getData("text/vp-sign"); if (!code) return;
    const ll = map.mouseEventToLatLng(e);
    const f = { id: uid(), t: "sign", code, lat: ll.lat, lng: ll.lng, rot: 0, size: 1 };
    state.features.push(f); setMode("select"); selected = f.id; commit();
  });

  // ------------------------------------------------------------ address search
  const addr = $("#addr"), sug = $("#addr-list");
  let addrTimer, results = [], active = -1;
  addr.addEventListener("input", () => {
    clearTimeout(addrTimer);
    const q = addr.value.trim();
    if (q.length < 3) { sug.hidden = true; return; }
    addrTimer = setTimeout(async () => {
      try {
        const r = await fetch("/api/geocode?q=" + encodeURIComponent(q));
        results = await r.json();
        if (!Array.isArray(results)) throw new Error(results.error);
      } catch (err) { results = []; sug.innerHTML = `<li>${escapeHtml(err.message || "Søgningen fejlede. Prøv igen.")}</li>`; sug.hidden = false; return; }
      active = -1;
      sug.innerHTML = results.map((x, i) => `<li role="option" data-i="${i}">${escapeHtml(x.label)}</li>`).join("") || "<li>Ingen adresser fundet. Prøv med postnummer eller by.</li>";
      sug.hidden = false;
    }, 250);
  });
  function pick(i) {
    const x = results[i]; if (!x) return;
    addr.value = x.label; state.address = x.label; sug.hidden = true;
    map.setView([x.lat, x.lng], 19);
    scheduleSave();
  }
  sug.addEventListener("click", e => { const li = e.target.closest("li[data-i]"); if (li) pick(+li.dataset.i); });
  addr.addEventListener("keydown", e => {
    const items = $$("li[data-i]", sug);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items.forEach((li, i) => li.setAttribute("aria-selected", i === active));
    } else if (e.key === "Enter") { e.preventDefault(); pick(active >= 0 ? active : 0); }
    else if (e.key === "Escape") sug.hidden = true;
  });
  document.addEventListener("click", e => { if (!e.target.closest(".ed-search")) sug.hidden = true; });

  $$(".ed-top [data-base]").forEach(b => b.addEventListener("click", () => { setBase(b.dataset.base); scheduleSave(); }));

  // ------------------------------------------------------------ standard plans
  const tplDialog = $("#tpl-dialog");
  let tplPending = null;
  $("#tpl-btn").onclick = () => tplDialog.showModal();
  $$(".tpl", tplDialog).forEach(b => b.addEventListener("click", () => {
    tplDialog.close();
    startTemplate(b.dataset.slug);
  }));
  function startTemplate(slug) {
    const plan = VP.plans.find(p => p.slug === slug); if (!plan) return;
    setMode("select", `${plan.title}: klik på arbejdsstedet.`);
    $("#map").classList.add("placing");
    tplPending = { plan, anchor: null };
  }
  function placeTemplateClick(ll) {
    if (!tplPending.anchor) {
      tplPending.anchor = ll;
      hint.innerHTML = "Klik nu et stykke længere fremme i kørselsretningen. <button type=\"button\">Annuller</button>";
      $("button", hint).onclick = () => { tplPending = null; setMode("select"); };
      L.circleMarker(ll, { radius: 6, color: "#1565C0" }).addTo(draftLayer);
      return;
    }
    const a = tplPending.anchor;
    const dy = (ll.lat - a.lat) * M, dx = (ll.lng - a.lng) * M * Math.cos(a.lat * Math.PI / 180);
    const th = Math.atan2(dy, dx);
    const tr = (x, y) => offset(a.lat, a.lng, x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th));
    for (const f of tplPending.plan.features) {
      const n = { id: uid(), t: f.t };
      if (f.pts) n.pts = f.pts.map(([x, y]) => tr(x, y));
      if (f.x != null) [n.lat, n.lng] = tr(f.x, f.y);
      if (f.t === "sign") { n.code = f.code; n.rot = 0; n.size = 1; }
      if (f.t === "text") { n.text = f.text; n.size = 1; }
      if (f.t === "cones") n.spacing = 3;
      if (f.t === "sign" && !signOf(f.code)) continue;
      state.features.push(n);
    }
    tplPending = null;
    draftLayer.clearLayers();
    setMode("select");
    commit();
    const all = state.features.flatMap(f => f.pts || (f.lat != null ? [[f.lat, f.lng]] : []));
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [40, 40], maxZoom: 20 });
  }
  const qs = new URLSearchParams(location.search).get("skabelon");
  if (qs) { map.setView([55.6761, 12.5683], 18); setTimeout(() => startTemplate(qs), 300); }

  // ------------------------------------------------------------ export
  const exDialog = $("#export-dialog"), exForm = $("#export-form");
  $("#export-btn").onclick = () => {
    const m = state.meta;
    exForm.project.value = m.project || state.name;
    exForm.address.value = m.address || state.address;
    for (const k of ["company", "author", "phone", "period", "number", "format"]) if (m[k]) exForm[k].value = m[k];
    exDialog.showModal();
  };
  exDialog.addEventListener("close", async () => {
    if (exDialog.returnValue !== "ok") return;
    const fd = Object.fromEntries(new FormData(exForm));
    state.meta = fd; scheduleSave();
    try { await exportPlan(fd); } catch (err) { console.error(err); alert("Eksporten fejlede: " + err.message + ". Prøv at skifte baggrundskort og hent igen."); }
  });

  function niceScale(mpp, maxPx) {
    const maxM = mpp * maxPx;
    const pow = Math.pow(10, Math.floor(Math.log10(maxM)));
    const n = [5, 2, 1].map(k => k * pow).find(v => v <= maxM) || pow;
    return { m: n, px: n / mpp };
  }

  async function exportPlan(fd) {
    status.textContent = "Laver fil...";
    selected = null; render();
    document.body.classList.add("exporting");
    await new Promise(r => setTimeout(r, 400));
    const node = $("#map");
    const ratio = 2;
    let mapCanvas;
    try {
      mapCanvas = await htmlToImage.toCanvas(node, { pixelRatio: ratio, cacheBust: false });
    } finally { document.body.classList.remove("exporting"); }
    const W = mapCanvas.width, Hm = mapCanvas.height;
    const tbH = 150 * ratio;
    const c = document.createElement("canvas");
    c.width = W; c.height = Hm + tbH;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(mapCanvas, 0, 0);
    const R = ratio, font = (w, s) => `${w} ${s * R}px Archivo, Arial, sans-serif`;

    // north arrow
    const nx = W - 40 * R, ny = 50 * R;
    g.fillStyle = "rgba(255,255,255,.9)"; g.beginPath(); g.arc(nx, ny, 24 * R, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#22272B"; g.beginPath(); g.moveTo(nx, ny - 18 * R); g.lineTo(nx + 8 * R, ny + 10 * R); g.lineTo(nx, ny + 4 * R); g.lineTo(nx - 8 * R, ny + 10 * R); g.closePath(); g.fill();
    g.font = font(800, 11); g.textAlign = "center"; g.fillText("N", nx, ny - 22 * R + 0);

    // scale bar
    const lat = map.getCenter().lat;
    const mpp = 40075016.686 * Math.cos(lat * Math.PI / 180) / Math.pow(2, map.getZoom() + 8);
    const sc = niceScale(mpp, 160);
    const sx = 16 * R, sy = Hm - 22 * R, sw = sc.px * R;
    g.fillStyle = "rgba(255,255,255,.9)"; g.fillRect(sx - 6 * R, sy - 18 * R, sw + 12 * R, 30 * R);
    g.fillStyle = "#22272B"; g.fillRect(sx, sy, sw / 2, 5 * R); g.strokeStyle = "#22272B"; g.lineWidth = 1 * R; g.strokeRect(sx, sy, sw, 5 * R);
    g.font = font(700, 11); g.textAlign = "left"; g.fillText(`${sc.m} m`, sx, sy - 5 * R);

    // title block
    const y0 = Hm;
    g.fillStyle = "#22272B"; g.fillRect(0, y0, W, 2 * R);
    g.fillStyle = "#F2C200"; g.fillRect(0, y0 + 2 * R, W, 4 * R);
    const cols = [0, W * 0.42, W * 0.70, W];
    g.strokeStyle = "#22272B"; g.lineWidth = 1 * R;
    for (const x of cols.slice(1, -1)) { g.beginPath(); g.moveTo(x, y0 + 6 * R); g.lineTo(x, c.height); g.stroke(); }
    const pad = 12 * R;
    const line = (x, y, label, val, size = 13) => {
      g.textAlign = "left"; g.fillStyle = "#6E777D"; g.font = font(500, 9.5); g.fillText(label, x, y);
      g.fillStyle = "#22272B"; g.font = font(700, size); g.fillText(val || "", x, y + (size + 3) * R);
    };
    line(pad, y0 + 26 * R, "Projekt", fd.project, 17);
    line(pad, y0 + 72 * R, "Adresse", fd.address);
    line(pad, y0 + 112 * R, "Arbejdsperiode", fd.period);
    const x2 = cols[1] + pad;
    line(x2, y0 + 26 * R, "Firma", fd.company);
    line(x2, y0 + 62 * R, "Udarbejdet af", [fd.author, fd.phone].filter(Boolean).join(", "));
    line(x2, y0 + 98 * R, "Dato", new Date().toLocaleDateString("da-DK"));
    line(cols[1] + (cols[2] - cols[1]) / 2 + pad, y0 + 98 * R, "Tegning nr.", fd.number);
    // legend of signs used
    const x3 = cols[2] + pad;
    const used = [...new Set(state.features.filter(f => f.t === "sign").map(f => f.code))];
    g.textAlign = "left"; g.fillStyle = "#6E777D"; g.font = font(500, 9.5); g.fillText("Tavler i planen", x3, y0 + 26 * R);
    g.fillStyle = "#22272B"; g.font = font(500, 10);
    const maxRows = 9, colW = (W - cols[2] - 2 * pad) / (used.length > maxRows ? 2 : 1);
    used.slice(0, maxRows * 2).forEach((code, i) => {
      const s = signOf(code);
      const txt = s ? `${s.code} ${s.name}${s.variant ? ` (${s.variant})` : ""}` : code;
      const cx = x3 + Math.floor(i / maxRows) * colW, cy = y0 + (40 + (i % maxRows) * 12) * R;
      let t = txt; while (g.measureText(t).width > colW - 8 * R && t.length > 4) t = t.slice(0, -2);
      g.fillText(t === txt ? t : t + "…", cx, cy);
    });
    g.textAlign = "right"; g.fillStyle = "#6E777D"; g.font = font(500, 8.5);
    g.fillText(`Tegnet med ${VP.brand}. Kort: ${state.base === "photo" ? "Esri" : "© OpenStreetMap"}`, W - pad, c.height - 8 * R);

    const name = (fd.project || "skilteplan").replace(/[^\wæøåÆØÅ -]+/g, "").trim().replace(/\s+/g, "-") || "skilteplan";
    if (fd.format === "png") {
      const a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = name + ".png"; a.click();
    } else {
      const { jsPDF } = window.jspdf;
      const fmt = fd.format === "pdf-a3" ? "a3" : "a4";
      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: fmt });
      const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight(), m = 8;
      const s = Math.min((pw - 2 * m) / c.width, (ph - 2 * m) / c.height);
      const iw = c.width * s, ih = c.height * s;
      pdf.setDrawColor(34, 39, 43); pdf.setLineWidth(0.5);
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", (pw - iw) / 2, (ph - ih) / 2, iw, ih);
      pdf.rect((pw - iw) / 2, (ph - ih) / 2, iw, ih);
      pdf.setProperties({ title: fd.project || "Skilteplan", creator: VP.brand });
      pdf.save(name + ".pdf");
    }
    status.textContent = VP.demo ? "Prøvetilstand: planen gemmes ikke" : "Gemt";
  }

  render();
  updateUndo();
})();
