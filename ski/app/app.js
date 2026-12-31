/* Family ski map. Lift and trail status comes from the resort's bulletin (see /ski in the repository).
   A phone's location stays on that phone, unless someone opened the private family link and chose to share.
   Then name and position are encrypted here before they go to the family's own small service. */
(async function () {
  'use strict';
  const $ = s => document.querySelector(s), R = SkiRouter;
  const RAW = 'https://raw.githubusercontent.com/squatchfighter/family-calendar/ski-status/';
  const NAME = { V: 'Green, easiest', B: 'Blue, easy', R: 'Red, difficult', N: 'Black, expert', F: 'Off-piste', '': 'Link' };
  const COL = { V: '#0c9a45', B: '#1466e0', R: '#dd1f2d', N: '#111418', F: '#7a879a', '': '#7a879a' };
  const LK = { gondola: 'Gondola', chair_lift: 'Chairlift', platter: 'Drag lift', drag_lift: 'Drag lift', magic_carpet: 'Moving carpet' };
  const store = { get: k => { try { return localStorage.getItem('ski.' + k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem('ski.' + k) : localStorage.setItem('ski.' + k, v); } catch { } } };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  // ---------- time (always the resort's, whatever the phone is set to) ----------
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const paris = d => { const p = Object.fromEntries(fmt.formatToParts(d || new Date()).map(x => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, sat: p.weekday === 'Sat', m: +p.hour * 60 + +p.minute }; };
  const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.floor(m % 60)).padStart(2, '0');

  // ---------- Blue Line, checked against the posted timetable (Dec 19 to Jan 22) ----------
  // D every day, X not Saturdays, S Saturdays only. Pont de Clévieux is 7 min after the gondola, Les Beules 5.
  const BACK = '08:20D 08:35X 08:50D 09:05X 09:20D 09:35X 09:50D 10:05X 10:20D 10:50D 11:20D 11:35X 11:50D 12:05X 12:20D 12:35X 12:50D 13:05X 13:20D 13:35X 14:05D 14:35X 14:50D 15:05X 15:20D 15:35X 15:50D 16:05X 16:20D 16:35X 16:50D 17:05X 17:20S'.split(' ');
  const ARRIVE = '08:45 09:00 09:15 09:30 09:45 10:00 10:15 10:30 10:45 11:15 11:49 12:04 12:19 12:34 12:49 13:04 13:15 13:30 13:45 14:00 14:34 15:04 15:19 15:34 15:49 16:04 16:19 16:34 16:49 17:04'.split(' ');
  const BUS_FROM = '2026-12-19', BUS_TO = '2027-01-22';
  const buses = t => BACK.map((s, i) => ({ dep: R.mins(s.slice(0, 5)), d: s[5], arr: ARRIVE[i] ? R.mins(ARRIVE[i]) : null })).filter(b => b.d === 'D' || (b.d === 'S') === t.sat);
  const busOK = t => t.day >= BUS_FROM && t.day <= BUS_TO;

  // ---------- data ----------
  const map0 = await (await fetch('map.json')).json(); let contours = null;
  const tiles = new Set(await (await fetch('tiles/list.json')).json());
  const net = R.build(map0), GME = map0.lifts.findIndex(l => l.n === 'Grand Massif Express'), VER = map0.lifts.findIndex(l => l.n === 'Vercland');
  const BASE = map0.lifts[GME].c[0], TOP = map0.lifts[GME].c.at(-1), ST = map0.stops;
  // The gondolas people can start from and go home on. Samoëns is the usual one; another choice lasts for the day, on that phone.
  // "drive": minutes by road from there to the other villages, for picking a village when the lifts stop too soon.
  const gondola = n => map0.lifts.findIndex(l => l.n === n && l.t === 'gondola' && l.dn);
  const GDS = [{ id: 'sam', n: 'Samoëns', i: GME, alt: VER, drive: [0, 15, 18, 25] }, { id: 'car', n: 'Les Carroz', i: gondola('Kédeuze'), drive: [25, 30, 0, 25, 30] }, { id: 'mor', n: 'Morillon', i: gondola('Morillon'), drive: [0, 15, 25, 40, 10] }].filter(g => g.i >= 0);
  const baseOf = g => map0.lifts[g.i].c[0], topOf = g => map0.lifts[g.i].c.at(-1);
  let gPick = (store.get('gond') || '').split(' '); // the day and the gondola
  const picked1 = () => gPick[0] === paris().day && GDS.find(g => g.id === gPick[1]), ours = () => picked1() || GDS[0], usual = () => ours() === GDS[0];
  const the = (g = ours()) => g === GDS[0] ? 'the gondola' : `the ${g.n} gondola`;
  const villageOf = (g, p) => { const d = R.dist(p, baseOf(g)); return d < 1500 && d < R.dist(p, topOf(g)); };
  let S = null, idx = new Map();
  try { S = JSON.parse(store.get('status')); } catch { }
  if (S) idx = R.index(S);

  // The chalet is never part of this site. It arrives in the family link (after #) and stays on the phone.
  let home = null;
  const readHome = () => {
    const m = /(?:^#|&)home=(-?[\d.]+),(-?[\d.]+)/.exec(location.hash) || /^(-?[\d.]+),(-?[\d.]+)$/.exec(store.get('home') || '');
    if (m && Math.abs(m[1] - 46.04) < 0.3 && Math.abs(m[2] - 6.7) < 0.4) { home = [+m[1], +m[2]]; store.set('home', home.join(',')); }
  };
  readHome();

  // ---------- private family link ----------
  const SVC = 'https://ski-family.jointfires.workers.dev';
  const KEY = /(?:^#|&)(fam|view)=([\w-]{32})\.([\w-]{22})/;
  let mode = null, token = null, secret = null; // 'fam' may share, 'view' may only look
  {
    const m = KEY.exec(location.hash) || KEY.exec('#fam=' + store.get('fam')) || KEY.exec('#view=' + store.get('view'));
    if (m) { mode = m[1]; token = m[2]; secret = m[3]; store.set(mode, m[2] + '.' + m[3]); }
  }
  const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), un64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const aes = mode && crypto.subtle ? crypto.subtle.importKey('raw', un64(secret), 'AES-GCM', false, ['encrypt', 'decrypt']) : null;
  const seal = async o => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes, new TextEncoder().encode(JSON.stringify(o)))), u = new Uint8Array(12 + c.length); u.set(iv); u.set(c, 12); return b64(u); };
  const unseal = async t => { const u = un64(t); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, await aes, u.slice(12)))); };
  const svc = async (path, body, keep) => { const q = await fetch(SVC + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), keepalive: !!keep, cache: 'no-store', signal: AbortSignal.timeout?.(12e3) }); return { status: q.status, ...(await q.json().catch(() => ({}))) }; };
  let pid = store.get('pid'); if (mode === 'fam' && !pid) { pid = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join(''); store.set('pid', pid); }
  const P = { on: mode === 'fam' && store.get('share') === '1', name: store.get('name') || '', emoji: store.get('emoji') || '', sent: 0, at: null, bad: false };
  let people = [], peopleOK = null, skew = 0;
  // Who holds the view-only link, in the family's own words. It travels in the link, never in this site.
  let viewers = null; try { viewers = decodeURIComponent((/&for=([^&]+)/.exec(location.hash) || [])[1] || '').slice(0, 40) || store.get('for'); } catch { } if (viewers) store.set('for', viewers);
  let starting = mode === 'fam' && !P.on && !store.get('started');
  // A page inside another app, or a browser that keeps nothing, forgets who someone is. Safari itself always names itself.
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent), inApp = (iOS && !navigator.standalone && !/Safari\//.test(navigator.userAgent)) || /; wv\)|FBAN|FBAV|Instagram/.test(navigator.userAgent);
  const keeps = (() => { try { localStorage.setItem('ski.t', '1'); localStorage.removeItem('ski.t'); return true; } catch { return false; } })();
  const forgets = inApp ? `You’re inside another app, which can forget you. Open this page in ${iOS ? 'Safari' : 'your browser'} instead: look for its compass or share button.` : keeps ? '' : 'This browser can’t remember you. Turn off private browsing, then open the map again.';
  // Many phones have no Sasquatch emoji yet, so this one is drawn here and looks the same everywhere.
  const SQ = '\u{1FAC8}', SQUATCH = '<svg class="sq" viewBox="0 0 48 48" aria-hidden="true"><path fill="#5b3a22" d="M3 48c0-8 3-13 8-15l-3-1 3-3-3-2 3-3-2-3 3-2-1-4 4-1 0-4 4 1 2-5 3 3 3-4 2 4 4-2 1 5 4 0 0 4 4 2-2 3 3 3-3 3 3 2-3 3 3 1c5 2 7 8 7 15z"/><path fill="#7a5233" d="M8 48c1-6 3-9 6-11l2 4 3-3 2 5 3-4 3 4 2-5 3 3 2-4c3 2 5 5 6 11z"/><path fill="#d9a878" d="M15 20c0-5 4-6 9-4 5-2 9-1 9 4 0 3-1 5-1 7 0 5-4 8-8 8s-8-3-8-8c0-2-1-4-1-7z"/><path stroke="#5b3a22" stroke-width="2.4" stroke-linecap="round" d="m17 18 5 1.500m9-1.500-5 1.500"/><circle cx="20" cy="23" r="1.900" fill="#1c120a"/><circle cx="28" cy="23" r="1.900" fill="#1c120a"/><path fill="#a97448" d="M21.500 27q2.500-2.500 5 0-2.500 2-5 0z"/><path fill="none" stroke="#1c120a" stroke-width="1.700" stroke-linecap="round" d="M19.500 30q4.500 3.500 9 0"/></svg>';
  const pic = e => e === SQ ? SQUATCH : esc(e), say = e => e === SQ ? 'Sasquatch' : e;
  const EMOJI = [SQ, ...'🦌🦊🐻🐼🐯🦁🐸🐵🐧🦄🐙🦖🦈🐺🦅🦉🐶🐱🐰🐨🦝🐲🦋🐝🦔🚀⚡🔥⭐⛄🏂🍕🍩🌮🧀🥐🍫🎸👑🤠😎🥷👻🤖👽'];
  const privateHash = () => '#' + [home && 'home=' + home.join(','), mode === 'fam' && `fam=${token}.${secret}`, mode === 'fam' && viewers && 'for=' + encodeURIComponent(viewers)].filter(Boolean).join('&');

  // ---------- map ----------
  const RESORT = L.latLngBounds([45.982, 6.636], [46.086, 6.745]);
  const map = L.map('map', { zoomControl: false, doubleClickZoom: false, attributionControl: false, minZoom: 10, maxZoom: 17.5, zoomSnap: 0.25, zoomDelta: 0.5, maxBounds: [[45.86, 6.5], [46.19, 6.92]], maxBoundsViscosity: 0.7, renderer: L.canvas({ padding: 0.4, tolerance: 14 }), tap: false });
  L.control.attribution({ prefix: false, position: 'topright' }).addAttribution('Trails © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Map © IGN').addTo(map);
  const Bg = L.TileLayer.extend({ getTileUrl(c) { const z = this._getZoomForUrl(), k = `${z}/${c.x}_${c.y}.webp`; return tiles.has(k) ? 'tiles/' + k : 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; } });
  const bg = { tileSize: 512, zoomOffset: -1, keepBuffer: 3, updateWhenZooming: false };
  new Bg('', { ...bg, minNativeZoom: 12, maxNativeZoom: 15, minZoom: 10, maxZoom: 18 }).addTo(map);
  new Bg('', { ...bg, minNativeZoom: 16, maxNativeZoom: 16, minZoom: 15.5, maxZoom: 18 }).addTo(map);
  map.fitBounds(RESORT);

  const G = { area: L.layerGroup().addTo(map), off: L.layerGroup().addTo(map), casing: L.layerGroup().addTo(map), on: L.layerGroup().addTo(map), lift: L.layerGroup().addTo(map), route: L.layerGroup().addTo(map), names: L.layerGroup().addTo(map), poi: L.layerGroup().addTo(map), pins: L.layerGroup().addTo(map), people: L.layerGroup().addTo(map), me: L.layerGroup().addTo(map) };
  map.createPane('way').style.zIndex = 450; map.getPane('way').style.pointerEvents = 'none'; const wayR = L.svg({ pane: 'way', padding: 0.6 });
  const ll = c => c.map(p => [p[0], p[1]]);
  let lines = [];
  // ---------- elevation ----------
  const M = z => `${Math.round(z).toLocaleString('en-US')} m`, runOf = w => w && w.r !== undefined && map0.runs ? map0.runs[w.r] : null;
  map.createPane('contour').style.zIndex = 250; map.getPane('contour').style.pointerEvents = 'none';
  const conR = L.canvas({ pane: 'contour', padding: 0.4 }), G2 = L.layerGroup().addTo(map); let conZ = null;
  fetch('contours.json').then(r => r.json()).then(a => {
    contours = a.map(([z, y, x, d]) => { const c = [[y / 1e5, x / 1e5]]; for (let i = 0; i < d.length; i += 2) { y += d[i]; x += d[i + 1]; c.push([y / 1e5, x / 1e5]); } return { z, c, l: L.polyline(c, { renderer: conR, pane: 'contour', interactive: false, color: '#52617c', lineJoin: 'round' }) }; });
    levels(); names();
  }).catch(() => { });
  // Every 200 m from afar, every 100 m closer in, with the 500s bolder.
  function levels() { if (!contours) return; const z = map.getZoom(), k = z < 11.75 ? 500 : z < 13.25 ? 200 : 100; for (const x of contours) { const on = x.z % k === 0; if (on) x.l.setStyle({ weight: x.z % 500 === 0 ? 1.7 : 0.9, opacity: x.z % 500 === 0 ? 0.62 : 0.5 }); if (on && !G2.hasLayer(x.l)) G2.addLayer(x.l); else if (!on && G2.hasLayer(x.l)) G2.removeLayer(x.l); } conZ = k; }
  map.on('zoomend', levels);
  const wState = w => R.stateOf(w.k, idx), info = k => k.map(x => idx.get(x)).find(Boolean);

  // The resort's own crowd note on an open lift. It's a general note, not a measured wait.
  const CROWD = /(forte|grosse|grande|importante)s? affluence/i, crowd = l => { const x = info(l.k), t = paris(); return !!(x && x.msg && CROWD.test(x.msg) && x.state === 'O' && paris(new Date(S.read_at)).day === t.day && !(x.to && t.m > R.mins(x.to))); };

  // ---------- which way it goes ----------
  // Small arrowheads along a line, in the order of its points: trails are stored the way they're skied, lifts bottom to top.
  // They're drawn on the map's own canvas, at the same spots however the map is moved. From afar only the lifts get them: on thin lines the gaps would look like "partly open".
  map.createPane('chev').style.zIndex = 455; map.getPane('chev').style.pointerEvents = 'none'; const chevR = L.canvas({ pane: 'chev', padding: 0.3 });
  const Chev = L.Polyline.extend({
    options: { interactive: false, noClip: true, smoothFactor: 0, weight: 20 },
    _updatePath() {
      const r = this._renderer, o = this.options, z = this._map.getZoom(); if (!r._drawing || !this._rings.length || z < (o.from || 0)) return;
      const far = z < 12.75, k = o.big ? 5.5 : z < 12.75 ? 3 : z < 13.5 ? 3.6 : z < 14.5 ? 4.3 : z < 15.5 ? 5 : 5.8, gap = o.big ? 46 : far ? 80 : z < 14.5 ? 66 : 84, min = o.big ? 16 : far ? 44 : 22, x = r._ctx;
      x.save(); x.lineCap = x.lineJoin = 'round'; x.setLineDash([]);
      for (const c of this._rings) {
        const at = [0]; for (let i = 1; i < c.length; i++) at.push(at[i - 1] + c[i].distanceTo(c[i - 1]));
        const len = at.at(-1); if (len < min) continue; const n = Math.max(1, Math.round(len / gap));
        const spot = d => { d = Math.max(0, Math.min(len, d)); let i = 1; while (i < c.length - 1 && at[i] < d) i++; const f = (d - at[i - 1]) / (at[i] - at[i - 1] || 1); return [c[i - 1].x + (c[i].x - c[i - 1].x) * f, c[i - 1].y + (c[i].y - c[i - 1].y) * f]; };
        for (let j = 0; j < n; j++) {
          const d = len * (j + 0.5) / n, p = spot(d); if (!r._bounds.contains(p)) continue;
          const a = spot(d - k), b = spot(d + k), t = Math.atan2(b[1] - a[1], b[0] - a[0]);
          x.save(); x.translate(p[0], p[1]); x.rotate(t); x.beginPath();
          // Both ways: two arrowheads back to back.
          for (const [s, m] of o.both ? [[1, k * 1.7], [-1, k * 1.7]] : [[1, k * 0.45]]) { x.moveTo(s * (m - k * 0.9), -k); x.lineTo(s * m, 0); x.lineTo(s * (m - k * 0.9), k); }
          if (o.halo) { x.strokeStyle = o.halo; x.lineWidth = k * 0.5 + 2.6; x.stroke(); } x.strokeStyle = o.color; x.lineWidth = Math.max(1.6, k * 0.5); x.stroke(); x.restore();
        }
      }
      x.restore();
    } });
  const chev = (c, o, g) => new Chev(ll(c), o).addTo(g);
  // A one-way link drawn uphill may be drawn the wrong way round, so it gets no arrowheads.
  const unsure = w => !w.w2 && w.c[0][2] != null && w.c.at(-1)[2] - w.c[0][2] > 8;

  // ---------- steepness filter ----------
  // Goes by the steepest 300 m of a trail (far, from ski/build-heights.mjs), so one short dip doesn't hide it. 0 shows every trail.
  const LIMITS = [30, 25, 20], hasFar = (map0.runs || []).some(r => r.far !== undefined);
  let limit = hasFar && LIMITS.includes(+store.get('steep')) ? +store.get('steep') : 0;
  const tooSteep = w => { const r = limit && runOf(w); return !!r && r.far > limit; }, gentle = x => !tooSteep(map0.ways[x.ways[0]]);
  const steepStep = (steps, self) => limit ? steps.find(s => s.t === 'ski' && s.L >= 60 && !(self && s.n === self) && tooSteep(map0.ways[s.w])) : null;
  function paintSteep() { const b = $('#steep'); b.hidden = !hasFar; b.classList.toggle('on', !!limit); b.querySelector('b').textContent = limit ? `Up to ${limit}%` : 'Steepness'; b.setAttribute('aria-label', limit ? `Showing trails up to ${limit}% steep. Change` : 'Choose how steep'); }
  function setLimit(v) { limit = v; store.set('steep', v || null); paintSteep(); draw(); render(); }

  function draw() {
    for (const k of ['area', 'off', 'casing', 'on', 'lift']) G[k].clearLayers();
    lines = [];
    const put = (g, c, o, w, on) => { const l = L.polyline(ll(c), { lineCap: 'round', lineJoin: 'round', ...o, interactive: !!on }); l._w = w; l.addTo(g); if (on) l.on('click', e => { L.DomEvent.stop(e); on(); }); lines.push(l); return l; };
    const steepKeys = new Set(map0.ways.filter(tooSteep).flatMap(w => w.k));
    for (const a of map0.areas) if (!a.k.some(k => steepKeys.has(k)) && /^[op]$/.test(R.stateOf(a.k, idx))) L.polygon(a.c, { stroke: false, fillColor: COL[a.d], fillOpacity: 0.15, interactive: false }).addTo(G.area);
    map0.ways.forEach((w, i) => {
      const s = wState(w), tap = () => show('trail', i);
      if (tooSteep(w)) { if (s !== 'u' || w.d !== 'F') put(G.off, w.c, { color: s === 'c' || s === 's' ? '#7f8b9d' : COL[w.d], opacity: 0.3, dashArray: /[cs]/.test(s) ? '1 7' : null }, 0.45, tap); }
      else if (s === 'c' || s === 's') put(G.off, w.c, { color: '#7f8b9d', opacity: 0.75, dashArray: '1 7' }, 0.55, tap);
      else if (s === 'u') { if (w.d !== 'F') put(G.off, w.c, { color: COL[w.d], opacity: 0.55, dashArray: '2 6' }, 0.5, tap); }
      else {
        put(G.casing, w.c, { color: '#fff', opacity: 0.95 }, 1.7);
        put(G.on, w.c, { color: COL[w.d], opacity: 1, dashArray: s === 'o' ? null : '9 9' }, 1, tap);
      }
    });
    map0.lifts.forEach((l, i) => {
      const s = R.stateOf(l.k, idx), tap = () => show('lift', i);
      if (s === 'o') { put(G.lift, l.c, { color: '#3b2a00', opacity: 0.85 }, 1); put(G.lift, l.c, { color: '#ffb400' }, 0.55, tap); }
      else put(G.lift, l.c, { color: '#6d7888', opacity: 0.8, dashArray: '7 6' }, 0.4, tap);
    });
    for (const w of map0.ways) { const s = wState(w); if (unsure(w) || tooSteep(w) || (s === 'u' && w.d === 'F')) continue; chev(w.c, { color: s === 'c' || s === 's' ? '#7f8b9d' : COL[w.d], halo: '#fff', both: !!w.w2, from: s === 'c' || s === 's' ? 13.5 : 12.75 }, s === 'c' || s === 's' ? G.off : G.on); }
    for (const l of map0.lifts) { const o = R.stateOf(l.k, idx) === 'o'; chev(l.c, { color: o ? '#3b2a00' : '#6d7888', halo: o ? '#ffb400' : '#fff', both: !!l.dn, from: o ? 0 : 13.5 }, G.lift); }
    widths(); names(); pois();
  }
  // Heights go wherever the names leave room: the tops of lifts first, then the contour lines.
  const fits = (p, w, h, dy = 0) => { const q = map.latLngToContainerPoint([p[0], p[1]]), s = map.getSize(); if (q.x < 6 || q.y < 6 || q.x > s.x - 6 || q.y > s.y - 6) return false; const r = [q.x - w / 2, q.y + dy - h / 2, q.x + w / 2, q.y + dy + h / 2]; if (boxes.some(o => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1])) return false; boxes.push(r); return true; };
  function heights(way) {
    const z = map.getZoom(), put = (p, cls, t) => L.marker([p[0], p[1]], { interactive: false, zIndexOffset: -500, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="${cls}">${t}</span>` }) }).addTo(G.names);
    if (me) { const q = map.latLngToContainerPoint(me.p); boxes.push([q.x - 22, q.y - 22, q.x + 22, q.y + 22]); }
    if (!way) for (const l of [...map0.lifts].sort((a, b) => b.L - a.L)) { if (!/^(gondola|chair_lift)$/.test(l.t) || l.L < (z < 13 ? 1500 : z < 14 ? 700 : 0)) continue; for (const p of z < 14.5 ? [l.c.at(-1)] : [l.c.at(-1), l.c[0]]) if (p[2] && fits(p, 66, 20, -15)) put(p, 'alt', M(p[2])); }
    if (!contours) return; const b = map.getBounds(), far = z < 13, many = far ? 1 : 2, w = innerWidth; let left = far ? 9 : 12;
    boxes.push([0, 0, 250, 66], [w - 165, 60, w, 240]);
    for (const x of [...contours].sort((a, b) => (b.z % 500 === 0) - (a.z % 500 === 0))) {
      if (x.z % conZ) continue; let n = 0, last = null; const at = x.c.filter(p => b.contains(p) && (!far || RESORT.contains(p))); if (at.length < 3) continue;
      for (const f of far ? [0.5, 0.35, 0.65, 0.2, 0.8] : [0.5, 0.25, 0.75, 0.1, 0.9, 0.38, 0.62]) { const p = at[Math.floor((at.length - 1) * f)], q = map.latLngToContainerPoint(p); if (last && Math.hypot(q.x - last.x, q.y - last.y) < 260) continue; if (!fits(p, 50, 16)) continue; put(p, 'con', M(x.z)); last = q; if (!--left) return; if (++n >= many) break; }
    }
  }
  const widths = () => { const z = map.getZoom(), w = z < 12.5 ? 2.1 : z < 13.5 ? 2.7 : z < 14.5 ? 3.4 : z < 15.5 ? 4.4 : 5.4; for (const l of lines) l.setStyle({ weight: Math.max(1.2, l._w * w + (l._w > 1.5 ? 0.2 : 0)) }); };

  let boxes = [];
  function names() {
    G.names.clearLayers(); boxes = [];
    const z = map.getZoom(), going = nav();
    const b = map.getBounds();
    const place = (c, text, cls) => {
      const inside = c.filter(p => b.contains([p[0], p[1]])); if (!inside.length) return false;
      for (const f of /rt/.test(cls) ? [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8] : [0.5, 0.3, 0.7]) {
        const p = inside[Math.min(inside.length - 1, Math.floor(inside.length * f))], q = map.latLngToContainerPoint([p[0], p[1]]), w = text.length * 7 + 14;
        const r = [q.x - w / 2, q.y - 11, q.x + w / 2, q.y + 11];
        if (boxes.some(o => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1])) continue;
        boxes.push(r);
        L.marker([p[0], p[1]], { interactive: false, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="name ${cls}">${esc(text)}</span>` }) }).addTo(G.names);
        return true;
      }
    };
    const pk = picked();
    if (pk) { G.poi.clearLayers(); const c = pk.lift ? pk.lift.c : pk.ways.map(i => map0.ways[i]).sort((a, c) => c.L - a.L)[0].c; 
      const r = pk.lift ? { L: pk.lift.L, top: pk.lift.c.at(-1)[2], bot: pk.lift.c[0][2], T: pk.lift.c.at(-1), Bo: pk.lift.c[0] } : runOf(map0.ways[pk.ways[0]]);
      if (r && r.top && r.top - r.bot > 3) { for (const [p, k, z] of [[r.T, 'Top', r.top], [r.Bo, 'Bottom', r.bot]]) { const q = map.latLngToContainerPoint(p); boxes.push([q.x - 52, q.y - 32, q.x + 52, q.y + 4]); L.marker([p[0], p[1]], { interactive: false, zIndexOffset: 900, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="pin ht"><b>${k} ${M(z)}</b></div>` }) }).addTo(G.names); } }
      if (pk.n) place(c, pk.n, (pk.d || 'L') + ' rt');
      if (r && !pk.lift && r.top - r.bot > 3 && r.max > r.avg + 3 && r.L > 250 && fits(r.p, 104, 24)) L.marker(r.p, { interactive: false, zIndexOffset: 800, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="name steep">Steepest ${r.max}%</span>` }) }).addTo(G.names);
      heights(true); return; }
    if (going) { // only what's on the way
      const e = map.latLngToContainerPoint(going.end); boxes.push([e.x - 75, e.y - 46, e.x + 75, e.y + 6]); if (me) { const q = map.latLngToContainerPoint(me.p); boxes.push([q.x - 24, q.y - 24, q.x + 24, q.y + 24]); }
      for (const x of going.steps) if (x.n && x.line && x.L > 90) place(x.line, x.n + (x.t === 'lift' && x.to ? ` until ${x.to}` : ''), (x.d || 'L') + ' rt');
      drawPlaces(z); heights(true); return;
    }
    const seen = new Set();
    for (const m of G.pins.getLayers()) { const q = map.latLngToContainerPoint(m.getLatLng()); boxes.push([q.x - 60, q.y - 46, q.x + 60, q.y + 4]); }
    for (const l of map0.lifts) { // busy lifts come before food, toilets and other names
      if (!crowd(l)) continue; const big = z >= 13.5, w = big ? l.n.length * 7.5 + 90 : 78, at = [0.5, 0.35, 0.65, 0.2, 0.8].map(f => [0, 1].map(k => l.c[0][k] + (l.c.at(-1)[k] - l.c[0][k]) * f)).find(p => fits(p, w, 26));
      if (at) { L.marker(at, { zIndexOffset: 600, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="busy">${big ? esc(l.n) + ': very' : 'Very'} busy</span>` }) }).on('click', () => show('lift', map0.lifts.indexOf(l))).addTo(G.names); if (big) seen.add(l); }
    }
    drawPlaces(z); if (z < 13.5) return heights();
    for (const l of [...map0.lifts].sort((a, c) => c.L - a.L)) { if (l.t === 'magic_carpet' || (z < 15 && l.L < (z < 14.25 ? 1200 : 600))) continue; const o = R.stateOf(l.k, idx) === 'o'; if (!l.k.length || seen.has(l)) continue; place(l.c, l.n, o ? 'L' : 'off'); }
    for (const w of [...map0.ways].sort((a, c) => c.L - a.L)) { if (!w.n || !w.k.length || seen.has(w.n + w.d) || tooSteep(w)) continue; const s = wState(w); if (z < 15 && (w.L < (z < 14.25 ? 900 : 450) || !/[op]/.test(s))) continue; if (place(w.c, w.n, /[op]/.test(s) ? w.d : 'off')) seen.add(w.n + w.d); }
    heights();
  }
  const ICON = {
    food: '<svg viewBox="0 0 24 24"><path fill="#fff" d="M7 2v8a3 3 0 0 0 2 2.8V22h2V12.8A3 3 0 0 0 13 10V2h-1.5v7H10.800V2H9.200v7H8.500V2zM15 2v20h2v-8h2V7c0-3-1.5-5-4-5z"/></svg>',
    wc: '<svg viewBox="0 0 24 24"><text x="12" y="16.5" font-size="12" font-weight="800" text-anchor="middle" fill="#fff" font-family="sans-serif">WC</text></svg>',
    aid: '<svg viewBox="0 0 24 24"><path fill="#d31826" d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/></svg>' };
  function pois() { }
  // Food and toilets come before trail names, so they show without zooming far in.
  function drawPlaces(z) {
    G.poi.clearLayers(); if (z < 12.75) return; const b = map.getBounds().pad(0.1), big = z >= 14;
    for (const p of [...map0.places].sort((a, c) => (c.src ? 1 : 0) - (a.src ? 1 : 0))) {
      if (!b.contains(p.p) || (p.t === 'aid' && z < 14.5)) continue;
      const q = map.latLngToContainerPoint(p.p), h = p.t === 'aid' ? 13 : big ? 17 : 13;
      // Food and toilets side by side: the second one moves over instead of hiding.
      const at = (p.src ? [0, 2 * h + 2, -2 * h - 2] : [0]).find(d => { const r = [q.x + d - h, q.y - h, q.x + d + h, q.y + h]; return !boxes.some(o => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]); });
      if (at === undefined || p.own && z < 14.5) continue; boxes.push([q.x + at - h, q.y - h, q.x + at + h, q.y + h]);
      L.marker(p.p, { zIndexOffset: 300, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="poi ${p.t}${big ? ' big' : ''}" style="margin-left:${at}px">${ICON[p.t]}</div>` }) }).on('click', () => show('place', p)).addTo(G.poi);
    }
  }
  // Icons give way to trail names and to each other.
  function free(p) { const q = map.latLngToContainerPoint(p), r = [q.x - 13, q.y - 13, q.x + 13, q.y + 13]; if (boxes.some(o => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1])) return false; boxes.push(r); return true; }
  function pin(p, text, sub, cls, tap) { const m = L.marker(p, { zIndexOffset: 500, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="pin ${cls || ''}"><b>${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</b></div>` }) }).addTo(G.pins); if (tap) m.on('click', tap); }
  function pins() {
    G.pins.clearLayers();
    const z = map.getZoom(), o = ours();
    for (const x of GDS) if (x === o || z >= 13) { const g = info(map0.lifts[x.i].k); pin(topOf(x), x === o ? 'Our gondola' : `${x.n} gondola`, g ? (g.state === 'O' ? 'down until ' + g.to : 'closed') : '', x === o ? '' : 'alt', () => show('lift', x.i)); }
    if (z >= 13) {
      if (!usual()) pin(baseOf(o), 'Our gondola base', o.n, '', () => show('gond'));
      pin(z >= 15.5 ? ST.gme : BASE, z >= 15.5 ? 'Bus: Grand Massif Express' : usual() ? 'Gondola base' : 'Samoëns gondola base', 'skis and bus home', z >= 15.5 ? 'bus' : '', () => show('bus'));
      pin(ST.pont, 'Bus: Pont de Clévieux', 'our stop', 'bus', () => show('bus'));
      if (z >= 14.5) pin(ST.beules, 'Bus: Les Beules', 'backup stop', 'bus', () => show('bus'));
    }
    if (home) pin(home, 'Chalet', '', 'home');
    if (z >= 13.5) pin([45.98436, 6.72297], 'Mont Blanc view', '', '');
  }
  let mt; map.on('zoomend', () => { widths(); pins(); drawPeople(); }); map.on('moveend', () => { clearTimeout(mt); mt = setTimeout(() => { names(); pois(); }, 60); });

  // ---------- live status ----------
  let failed = false, busy = false;
  async function refresh() {
    if (busy) return; busy = true;
    const slot = Math.floor((Date.now() - 25e3) / 300e3), have = S ? Date.parse(S.read_at) : 0;
    let got = null;
    try {
      for (const u of [`s/${slot}.json`, `s/${slot - 1}.json`, 'status.json']) {
        if (have >= slot * 300e3 && S.ok) { got = S; break; }
        const r = await fetch(RAW + u, { cache: 'no-store', signal: AbortSignal.timeout?.(12e3) }).catch(() => null);
        if (r && r.ok) { const j = await r.json().catch(() => null); if (j && j.lifts && (!got || j.read_at > got.read_at)) got = j; break; }
      }
      failed = !got;
      if (got && (!S || got.read_at !== S.read_at || got.ok !== S.ok)) {
        const before = S && JSON.stringify([S.lifts, S.trails]);
        if (!S || got.read_at >= S.read_at) { S = got; store.set('status', JSON.stringify(S)); }
        idx = R.index(S);
        if (before !== JSON.stringify([S.lifts, S.trails])) { draw(); pins(); turnBack = null; }
        if (routing) reroute(true); else { if (isTo()) drawTo(); render(); }
      }
    } finally { busy = false; }
    head();
  }
  const age = () => S ? (Date.now() - Date.parse(S.read_at)) / 60e3 : Infinity;
  const ago = a => a < 1.5 ? 'just now' : a < 90 ? `${Math.round(a)} min ago` : 'at ' + when();
  const when = () => { const t = paris(new Date(S.read_at)), n = paris(); return hm(t.m) + (t.day === n.day ? '' : ' on ' + new Date(S.read_at).toLocaleDateString('en-US', { timeZone: 'Europe/Paris', month: 'short', day: 'numeric' })); };
  const night = t => t.m < 8 * 60 + 15 || t.m > 17 * 60 + 30;
  function head() {
    const p = $('#live'), t = paris(), o = ours(), g = S && info(map0.lifts[o.i].k), G1 = usual() ? 'Gondola' : `${o.n} gondola`, a = age();
    const stale = a > 14, today = S && paris(new Date(S.read_at)).day === t.day;
    let cls = 'ok', line = '';
    if (!S) { cls = 'bad'; line = navigator.onLine === false ? 'No signal yet' : 'No status yet'; }
    else if (g && g.state !== 'O') { cls = 'bad'; line = `${G1} closed`; }
    else if (g && today && t.m >= R.mins(g.from) && t.m <= R.mins(g.to)) line = `${G1} open until ${g.to}`;
    else if (g && today && t.m < R.mins(g.from)) line = `${G1} opens ${g.from}`;
    else { line = `${G1} done for today`; cls = ''; }
    if (S && stale && !night(t)) cls = 'old';
    p.className = 'pill ' + cls;
    p.querySelector('span').innerHTML = `<b>${esc(line)}</b>${S ? 'Status checked ' + esc(ago(a)) : 'It keeps trying'}`;
    const w = $('#warn'); let msg = '';
    if (S && !night(t) && a > 30) msg = `This status is from ${when()}, so lifts and trails may have changed. Go by the boards and signs.`;
    else if (S && night(t)) msg = `Lifts are closed for the night. Colors show the last check, ${when()}.`;
    w.hidden = !msg; w.textContent = msg; soon();
  }
  $('#live').onclick = () => { refresh(); show('open'); };

  // ---------- where we are ----------
  let me = null, follow = true, watch = null, denied = false, dot = null, ring = null, course = null, lastFit = 0;
  const near = () => me && R.nearest(map0, me.p, (w, k) => k === 'lift' || w.d !== 'F');
  const inArea = () => me && me.p[0] > 45.95 && me.p[0] < 46.13 && me.p[1] > 6.58 && me.p[1] < 6.84;
  function place() { // slopes, valley or away
    if (!inArea()) return 'away';
    const n = near(); me.near = n;
    if (n && n.d < 250 + me.acc && !(R.dist(me.p, baseOf(ours())) < 200)) return 'slopes';
    if (!usual() && villageOf(ours(), me.p)) return 'valley';
    return R.dist(me.p, BASE) < 4500 || R.dist(me.p, TOP) > 6000 ? 'valley' : 'slopes';
  }
  // Trails only go down and lifts go up, so steady progress up a lift's line means someone is riding it.
  let ride = null, track = new Map();
  function along(l, p) { let best = null, s = 0; for (let i = 1; i < l.c.length; i++) { const a = l.c[i - 1], b = l.c[i], n = R.dist(a, b), t = n ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) * 12226 + (p[1] - a[1]) * (b[1] - a[1]) * 5970) / ((b[0] - a[0]) ** 2 * 12226 + (b[1] - a[1]) ** 2 * 5970))) : 0, d = R.dist(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); if (!best || d < best.d) best = { d, s: s + t * n }; s += n; } return { ...best, left: s - best.s }; }
  function rideTick(p, acc) {
    if (acc > 60) return; let now = null;
    map0.lifts.forEach((l, i) => {
      if (l.t === 'magic_carpet' || Math.abs(l.c[0][0] - p[0]) > 0.05) return;
      const q = along(l, p), w = track.get(i);
      if (q.d > 40 || (w && Date.now() - w.t > 20 * 60e3)) return void track.delete(i);
      if (!w) return void track.set(i, { min: q.s, max: q.s, dir: 0, t: Date.now() });
      w.t = Date.now();
      if (w.dir <= 0) { w.min = Math.min(w.min, q.s); if (q.s - w.min > 45) { w.dir = 1; w.max = q.s; } }
      if (w.dir >= 0) { w.max = Math.max(w.max, q.s); if (w.max - q.s > 45) { w.dir = -1; w.min = q.s; } }
      if (w.dir > 0 && q.left > 35 && (!now || !now.up || q.d < now.d)) now = { i, d: q.d, left: q.left, up: true };
      if (w.dir < 0 && l.dn && q.s > 60 && !now) now = { i, d: q.d, left: q.s, up: false }; // gondolas are the only lifts people ride down
    });
    ride = now; if (now && now.up) lastUp = now.i;
    else { let b = 80; map0.lifts.forEach((l, i) => { const d = R.dist(l.c.at(-1), p); if (d < b && !DRAG.test(l.t) && l.t !== 'magic_carpet' && R.stateOf(l.k, idx) === 'o') { b = d; lastUp = i; } }); }
  }
  const origin = () => ride && ride.up ? map0.lifts[ride.i].c.at(-1) : me && me.place === 'slopes' ? me.p : baseOf(ours());
  function locate(byTap) {
    if (!navigator.geolocation) { denied = true; return byTap && show('loc'); }
    if (watch != null) navigator.geolocation.clearWatch(watch);
    watch = navigator.geolocation.watchPosition(g => {
      const p = [g.coords.latitude, g.coords.longitude], prev = me;
      denied = false; store.set('loc', '1');
      if (g.coords.speed > 1 && g.coords.heading != null && !isNaN(g.coords.heading)) course = g.coords.heading; else if (g.coords.speed != null && g.coords.speed < 0.4) course = null;
      me = { p, acc: g.coords.accuracy || 30, v: g.coords.speed || 0, t: Date.now() };
      rideTick(p, me.acc); me.place = ride ? ride.up ? 'slopes' : 'valley' : place(); paintMe();
      if (!prev || panel === 'loc') { if (panel === 'loc') panel = null; render(); }
      if (follow) frame(!prev);
      if (routing) reroute(); else if (!panel) render(); else if (isTo()) { if (run && ride && ride.up && ride.i === run.i) close(); else { drawTo(); render(); } }
      buttons(); beat();
    }, e => { if (e.code === 1) { denied = true; store.set('loc', null); me = null; paintMe(); if (byTap || routing) show('loc'); } buttons(); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    buttons();
  }
  // Which way the phone points. It stays on this phone and only turns the cone on the person's own marker.
  // iPhones ask once, and only after a tap, so it hangs on the taps people make anyway.
  const CP = { ask: typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function', on: false, busy: false, no: false, x: 0, y: 0, deg: null, wide: 0, t: 0, shown: null };
  function onTurn(e) {
    let h = null, err = 20;
    if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) { h = e.webkitCompassHeading; err = e.webkitCompassAccuracy; if (!(h >= 0) || err == null || err < 0) { CP.off = Date.now(); return; } } // below zero means the compass has no reading
    else if (e.absolute && e.alpha != null) { // Android: where the back of the phone, or its top edge when flat, points
      const R1 = Math.PI / 180, a = e.alpha * R1, b = (e.beta || 0) * R1, g = (e.gamma || 0) * R1;
      if (Math.abs(e.beta || 0) < 55) h = 360 - e.alpha; else h = Math.atan2(-Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g), -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g)) / R1;
    } else return;
    h += (screen.orientation && screen.orientation.angle) || +window.orientation || 0; // the phone held sideways
    const now = Date.now(), gap = CP.t ? Math.min(1, (now - CP.t) / 1000) : 1, k = CP.deg == null || now - CP.t > 3000 ? 1 : 1 - Math.exp(-gap / 0.25), q = h * Math.PI / 180;
    CP.x += (Math.sin(q) - CP.x) * k; CP.y += (Math.cos(q) - CP.y) * k; CP.t = now; CP.wide = err; if (!CP.on) { CP.on = true; store.set('compass', '1'); }
    const first = CP.shown == null; CP.shown = 1; CP.deg = (Math.atan2(CP.x, CP.y) * 180 / Math.PI + 360) % 360; if (first) { if (me) paintMe(); if (panel === 'info') render(); } turnCone();
  }
  if (store.get('compass') && mode !== 'view') setTimeout(() => listen(), 0); // allowed earlier: phones that remember it need no tap
  const listen = () => { for (const n of ['deviceorientation', 'deviceorientationabsolute']) { removeEventListener(n, onTurn); addEventListener(n, onTurn); } };
  // Has to run right inside a tap, or an iPhone won't put its question up. Answers ok, no, or error.
  function compass() {
    if (mode === 'view' || CP.busy) return null; if (typeof DeviceOrientationEvent === 'undefined') return Promise.resolve('none');
    if (!CP.ask) { if (!CP.on) listen(); return Promise.resolve('ok'); }
    let p; try { p = DeviceOrientationEvent.requestPermission(); } catch { return Promise.resolve('error'); }
    CP.busy = true;
    return Promise.resolve(p).then(v => { CP.busy = false; CP.no = v !== 'granted'; if (CP.no) { store.set('compass', null); if (panel === 'info') render(); return 'no'; } if (!live()) listen(); return 'ok'; }, () => { CP.busy = false; return 'error'; });
  }
  const live = () => CP.deg != null && Date.now() - CP.t < 15e3 && !(CP.off && CP.off > CP.t && Date.now() - CP.off < 15e3);
  const facing = () => `Facing ${CP.wide > 45 ? 'roughly ' : ''}${['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(CP.deg / 45) % 8]}`;
  // A line at the top of the map, over whatever is open.
  let sayT = 0, sayLive = false;
  function tell(text, ms, isLive) { const el = $('#say'); clearTimeout(sayT); sayLive = !!isLive; el.textContent = text; el.classList.toggle('long', text.length > 40); el.hidden = !text; if (text) sayT = setTimeout(() => { el.hidden = true; sayLive = false; }, ms); }
  // A tap on someone's own icon: the compass comes on, the map goes to them and says which way they face.
  let faceN = 0;
  function faceMe() {
    const n = ++faceN, app = navigator.standalone || matchMedia('(display-mode: standalone)').matches, was = live(), q = was ? Promise.resolve('ok') : compass();
    follow = true; if (panel && !routing && !isTo()) close(); buttons(); frame(true);
    if (was) return tell(facing(), 8000, true);
    if (!q) return tell('Tap Allow to see which way you’re facing.', 8000);
    tell('Turning on the compass…', 20e3);
    q.then(async v => {
      if (n !== faceN) return;
      if (v === 'ok') { for (let i = 0; i < 12 && !live(); i++) await new Promise(f => setTimeout(f, 250)); if (n !== faceN) return; paintMe(); if (panel === 'info' || !panel) render(); return live() ? tell(facing(), 8000, true) : tell('No compass reading yet. Move your phone in a figure 8, then tap your icon again.', 12e3); }
      tell(v === 'no' ? `Your phone said no to the compass. ${app ? 'Close this map fully' : 'Close Safari fully'}, open it again, tap your icon and choose Allow.` : v === 'none' ? 'This browser has no compass. Open the map in Safari.' : 'The compass didn’t start. Tap your icon once more.', 15e3);
    });
  }
  // A double tap zooms in on the spot. A single tap waits a quarter of a second, so a double tap never opens a trail, a lift or a person.
  const box = map.getContainer(), PAIR = 250; let tap1 = null, held = null, hush = 0, down = null;
  const mineAt = (x, y) => { if (!me || mode === 'view') return false; const b = box.getBoundingClientRect(), q = map.latLngToContainerPoint(me.p); return Math.hypot(x - b.left - q.x, y - b.top - q.y) <= 32; };
  const drop = () => { if (held) clearTimeout(held); held = null; };
  function zoomAt(x, y) {
    const b = box.getBoundingClientRect(), at = map.containerPointToLatLng([x - b.left, y - b.top]), go = () => map.setZoomAround(at, Math.min(map.getMaxZoom(), map.getZoom() + 1));
    drop(); tap1 = null; unfollow(); map._animatingZoom ? map.once('zoomend', go) : go();
  }
  const pairs = (x, y, t) => tap1 && t - tap1.t < PAIR && Math.hypot(x - tap1.x, y - tap1.y) < 40;
  box.addEventListener('touchstart', e => {
    if (e.touches.length > 1 || e.target.closest('.leaflet-control')) { down = null; tap1 = null; return drop(); }
    const p = e.touches[0], two = pairs(p.clientX, p.clientY, e.timeStamp); if (two) drop(); down = { x: p.clientX, y: p.clientY, t: e.timeStamp, two };
  }, { passive: true, capture: true });
  box.addEventListener('touchmove', e => { const p = e.touches[0]; if (down && Math.hypot(p.clientX - down.x, p.clientY - down.y) > 12) { down = null; tap1 = null; } }, { passive: true, capture: true });
  box.addEventListener('touchend', e => {
    const d = down; down = null; if (!d || e.touches.length || e.timeStamp - d.t > 350) { tap1 = null; return; }
    if (d.two) { e.preventDefault(); hush = e.timeStamp + 400; return zoomAt(d.x, d.y); } // no click, and no page zoom from Safari
    tap1 = { x: d.x, y: d.y, t: e.timeStamp, touch: true };
  }, { passive: false, capture: true });
  box.addEventListener('click', e => {
    if (e.again || e.target.closest('.leaflet-control')) return;
    if (e.timeStamp < hush) { e.stopImmediatePropagation(); return e.preventDefault(); }
    const finger = tap1 && tap1.touch && e.timeStamp - tap1.t < 1000;
    if (!finger && pairs(e.clientX, e.clientY, e.timeStamp)) { e.stopImmediatePropagation(); return zoomAt(e.clientX, e.clientY); } // a mouse
    if (!finger) tap1 = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    if (map.dragging.moved() || (mineAt(e.clientX, e.clientY) && !live())) return; // the compass question has to come right in the tap
    e.stopImmediatePropagation(); drop(); const { clientX, clientY, target } = e;
    held = setTimeout(() => { held = null; const el = target.isConnected ? target : document.elementFromPoint(clientX, clientY); if (!el || !box.contains(el)) return; const c = new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX, clientY }); c.again = true; el.dispatchEvent(c); }, PAIR);
  }, true);
  // The icon itself is redrawn with every GPS fix, so the tap is matched by where it lands. It wins over a face on top of it.
  map.getContainer().addEventListener('click', e => {
    if (!me || mode === 'view' || map.dragging.moved()) return; const b = map.getContainer().getBoundingClientRect(), q = map.latLngToContainerPoint(me.p);
    if (Math.hypot(e.clientX - b.left - q.x, e.clientY - b.top - q.y) > 32 || e.target.closest('.leaflet-control')) return;
    e.stopPropagation(); e.preventDefault(); faceMe();
  }, true);
  // Sharp when the compass is sure, wide and faint when it isn't, gone when there's no fresh reading.
  function turnCone() {
    const el = document.querySelector('.cone'); if (!el) return;
    const up = live(); el.hidden = !up; if (sayLive) { if (up) $('#say').textContent = facing(); else tell(''); } if (!up) return;
    const half = Math.max(26, Math.min(80, CP.wide + 8)); el.style.setProperty('--half', half + 'deg'); el.style.opacity = CP.wide > 45 ? 0.4 : CP.wide > 25 ? 0.65 : 1; el.style.transform = `translate(-50%,-50%) rotate(${CP.deg.toFixed(1)}deg)`;
  }
  setInterval(turnCone, 2000);
  function paintMe() {
    G.me.clearLayers(); if (!me) return;
    if (me.acc > 25) L.circle(me.p, { radius: me.acc, stroke: false, fillColor: '#1f7bff', fillOpacity: 0.13, interactive: false }).addTo(G.me);
    L.marker(me.p, { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: '', iconSize: [0, 0], html: '<div class="cone" hidden></div>' + (P.on ? `<div class="face mine">${pic(P.emoji)}</div>` : `<div class="meDot${Date.now() - me.t > 90e3 ? ' old' : ''}">${course != null && !live() ? `<i style="transform:rotate(${course}deg)"></i>` : ''}</div>`) }) }).addTo(G.me); turnCone();
  }
  // The map sizes itself to what matters where the phone is.
  function focus() {
    if (mode === 'view') return people.length ? L.latLngBounds(people.map(x => x.p)).pad(0.15) : RESORT;
    const g = nav(), pk = picked(); if (pk) return L.latLngBounds((pk.lift ? [pk.lift.c] : pk.ways.map(i => map0.ways[i].c)).flatMap(ll)); if (g) return g.steps.length ? L.latLngBounds(ll(g.line)) : L.latLngBounds(ll(g.ways && g.ways.length ? g.ways.flatMap(i => map0.ways[i].c) : g.line));
    if (!me || me.place === 'away') return RESORT;
    if (me.place === 'valley') { if (!usual()) return L.latLngBounds([me.p, baseOf(ours()), topOf(ours())]); const b = L.latLngBounds([me.p, BASE, ST.pont]); if (home) b.extend(home); return b; }
    // On the slopes: far enough to show the nearest open lift, wider when moving fast or when GPS is vague.
    const d = map0.lifts.filter(l => l.t !== 'magic_carpet' && R.stateOf(l.k, idx) === 'o').map(l => Math.min(R.dist(l.c[0], me.p), R.dist(l.c.at(-1), me.p))).sort((a, b) => a - b)[0] || 600;
    const r = Math.max(340, Math.min(850, d * 1.15), Math.min(2500, me.acc * 2.5), Math.min(1200, me.v * 45));
    return L.latLng(me.p).toBounds(r * 2);
  }
  function frame(now) {
    const b = focus(), sheet = innerWidth >= 700 ? 0 : $('#sheet').offsetHeight;
    const g = picked() || nav(), side = g ? g.x && g.x.place ? Math.max(48, Math.min(120, pinName(g.x).length * 4.6 + (g.x.place.who ? 30 : 16))) : picked() || g.back ? 64 : 48 : me && me.place === 'valley' ? 70 : 22, right = g ? picked() ? 124 : 92 : side, top = g ? 116 : 130, low = sheet + (g ? 40 : 18), o = { paddingTopLeft: [side, top], paddingBottomRight: [right, low], maxZoom: g ? 16.75 : 16.25 };
    const z = map._getBoundsCenterZoom(L.latLngBounds(b), o);
    const zoom = Math.abs(z.zoom - map.getZoom()) > (now ? 0.1 : 0.6) ? z.zoom : map.getZoom();
    const q = zoom === z.zoom ? z.center : map.unproject(map.project(L.latLngBounds(b).getCenter(), zoom).add([(right - side) / 2, (low - top) / 2]), zoom);
    lastFit = Date.now();
    map.flyTo(q, zoom, { duration: now ? 0.7 : 0.5, animate: !matchMedia('(prefers-reduced-motion: reduce)').matches });
  }
  const unfollow = () => { if (follow && (me || mode === 'view')) { follow = false; buttons(); } };
  map.on('dragstart', unfollow);
  map.getContainer().addEventListener('touchstart', e => { if (e.touches.length > 1) unfollow(); }, { passive: true });
  map.getContainer().addEventListener('wheel', unfollow, { passive: true });
  function buttons() { const b = $('#me'); b.classList.toggle('on', !!me && follow); b.classList.toggle('paused', !me || !follow); b.querySelector('b').textContent = me ? 'Follow me' : 'Where am I?'; $('#go').textContent = mode === 'view' ? 'Show everyone' : routing ? 'Stop the directions' : usual() ? 'Back to the gondola' : `Back to ${ours().n}`; $('#me').hidden = mode === 'view'; const sb = $('#shareb'); sb.hidden = mode !== 'fam'; const ow = !(P.on && twinOf(P.name)) && ownState(), sh = P.on ? pic(P.emoji) + (ow ? ' Not sent' : ' Sharing') : 'Share'; if (sb._h !== sh) { sb.innerHTML = sh; sb._h = sh; } sb.classList.toggle('live', P.on && !ow); sb.classList.toggle('stuck', !!(P.on && ow)); $('#go').classList.toggle('end', routing); document.body.classList.toggle('go', !!nav() && (routing ? !panel : true)); document.body.classList.toggle('pick', !!picked()); for (const x of document.querySelectorAll('#bar [data-p]')) x.classList.toggle('sel', panel === x.dataset.p); }
  $('#me').onclick = () => { follow = true; if (watch == null || denied || !me) locate(true); if (me) { if (panel && !routing && !isTo()) close(); frame(true); } buttons(); };
  const whole = d => { const s = innerWidth >= 700 ? 0 : Math.min($('#sheet').offsetHeight, Math.max(90, innerHeight - (home ? 112 : 70) - 230)), o = { paddingTopLeft: [6, home ? 112 : 70], paddingBottomRight: [home ? 96 : 6, s + 14] }; d ? map.flyToBounds(RESORT, { ...o, duration: d }) : map.fitBounds(RESORT, o); };
  $('#steep').onclick = () => show('steep');
  $('#all').onclick = () => { unfollow(); follow = false; if (innerWidth < 700 && $('#sheet').offsetHeight > innerHeight * 0.4) setTuck(true); whole(0.7); }; // a tall menu would cover the resort

  // ---------- sharing with the family ----------
  const seen = at => { const m = (Date.now() + skew - at) / 60e3; return m < 1.5 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 120 ? 'over an hour ago' : `${Math.floor(m / 60)} hours ago`; };
  // No update for half an hour: the person goes gray, and the map warns that the spot is old.
  const OLD = 30, minsOld = at => (Date.now() + skew - at) / 60e3, stale = at => minsOld(at) >= OLD;
  async function beat(force, last) {
    if (!P.on || !me || !inArea() || Date.now() - me.t > 120e3) return;
    if (!force && Date.now() - P.sent < 55e3 && !(P.at && R.dist(P.at, me.p) > 60 && Date.now() - P.sent > 15e3)) return;
    P.sent = Date.now(); P.at = me.p;
    try {
      const a = await svc('/here', { id: pid, data: await seal({ n: P.name, p: me.p.map(x => +x.toFixed(5)), a: Math.round(me.acc) }) }, last);
      if (a.status === 409) { P.on = false; P.moved = P.emoji; store.set('share', null); paintMe(); buttons(); if (!panel && !routing) render(); }
      if (!P.on && a.status === 200) await svc('/stop', { id: pid }, true);
      P.bad = a.status !== 200 && a.status !== 409; if (!P.bad) { P.ok = Date.now(); P.since = 0; } else P.since ||= Date.now();
    } catch { P.bad = true; P.since ||= Date.now(); P.sent = Date.now() - 40e3; }
    buttons();
    if (panel === 'share' || (!panel && !routing)) render();
  }
  let seenN = 0;
  async function look() {
    if (!mode) return;
    try {
      const a = await svc('/people'); if (a.status !== 200) throw 0;
      skew = a.now - Date.now(); const list = [];
      for (const x of a.people) try { const d = await unseal(x.data); if (Array.isArray(d.p)) list.push({ e: x.emoji, n: String(d.n || '').slice(0, 24), p: d.p, a: d.a, at: x.at }); } catch { }
      const first = peopleOK == null; people = list; peopleOK = true; drawPeople(); if ($('#nm')) paintForm();
      if (placeT && placeT.who) follower(); else if (panel === 'who') render();
      if (!panel && !routing) render();
      if (mode === 'view' && follow) frame(first || people.length !== seenN); seenN = people.length;
    } catch { peopleOK = peopleOK || false; }
    if (!panel && !routing) render();
  }
  // Faces that would sit on top of each other are set side by side.
  function drawPeople() {
    const to = nav(), hide = to && to.x && to.x.place && to.x.place.who && !to.x.gap ? to.x.place.who : null;
    G.people.clearLayers(); const left = people.filter(x => !(P.on && x.e === P.emoji) && x.e !== hide), done = [];
    for (const x of left) {
      const q = map.latLngToContainerPoint(x.p), g = done.find(o => o.q.distanceTo(q) < 44);
      if (g) g.all.push(x); else done.push({ q, all: [x] });
    }
    const mine = me && mode !== 'view' ? map.latLngToContainerPoint(me.p) : null;
    for (const g of done) g.all.forEach((x, i) => {
      const old = stale(x.at), by = mine && mine.distanceTo(map.latLngToContainerPoint(g.all[0].p)) < 46, off = by ? (i + 1) * 52 : (i - (g.all.length - 1) / 2) * 52;
      L.marker(g.all[0].p, { zIndexOffset: 900, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="who ${old ? 'old' : ''}" style="margin-left:${off}px"><div class="face">${pic(x.e)}</div><b>${esc(x.n || 'No name')}<small>${seen(x.at)}</small></b></div>` }) }).on('click', () => { if (mode === 'fam') return meet(x.e); unfollow(); map.flyTo(x.p, Math.max(map.getZoom(), 15), { duration: 0.6 }); }).addTo(G.people);
    });
  }
  function whereIs(p) {
    const b = GDS.find(g => R.dist(p, baseOf(g)) < 200); if (b) return `at ${the(b)} base`;
    const n = R.nearest(map0, p, (w, k) => k === 'lift' || w.n);
    if (n && n.d < 60) { const w = (n.kind === 'way' ? map0.ways : map0.lifts)[n.i]; return n.kind === 'way' ? `on ${w.n}, ${/^[VBRN]$/.test(w.d) ? 'a ' + NAME[w.d].split(',')[0].toLowerCase() + ' trail' : 'a trail'}` : `at the ${w.n} lift`; }
    return n && n.d < 400 ? 'near the slopes' : 'off the slopes';
  }
  const peopleList = () => people.length ? `<ul>${people.map((x, i) => `<li class="tap ${stale(x.at) ? 'gray' : ''}" data-who="${i}"><span class="face sm">${pic(x.e)}</span><div><strong>${esc(x.n || 'No name')}</strong><span>${esc(whereIs(x.p))}</span></div><span class="tag ${stale(x.at) ? '' : 'o'}">${seen(x.at)}</span></li>`).join('')}</ul>` : '';
  const draft = { name: P.name, pick: P.emoji, taken: [], all: EMOJI, msg: '', wait: false, free: [], mine: false, ask: '', twin: '' };
  // Each browser counts as its own phone, so one person can end up on the map twice. The same name under another emoji is how that shows.
  const plain = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const twinOf = (n, but) => plain(n) ? people.find(x => plain(x.n) === plain(n) && x.e !== but && !(P.emoji === x.e && !P.moved)) : null;
  // Someone whose own sharing stopped or isn't getting through sees it here, on the main screen.
  function ownState() {
    if (mode !== 'fam') return '';
    const tw = P.on && twinOf(P.name); if (tw) return ['bad', `${pic(P.emoji)} and ${pic(tw.e)} are both ${esc(tw.n)}. Tap to fix it.`, 'share', 1];
    if (P.on) return denied ? ['bad', 'Your location is off, so your family can’t see you. Tap to fix it.', 'loc'] : P.bad && P.since && Date.now() - P.since > 90e3 ? ['bad', `Your spot hasn’t gone out for ${Math.max(2, Math.round((Date.now() - Math.max(P.ok || 0, P.since - 6e4)) / 6e4))} min. No signal? It keeps trying.`, 'share'] : '';
    return P.moved ? ['off', `${pic(P.moved)} is sharing from another phone now. Tap to share from this one.`, 'share', 1] : P.name ? ['off', 'You’re not sharing your spot. Tap to turn it on.', 'share'] : '';
  }
  const ownBar = () => { const o = ownState(); return (o ? `<button class="own ${o[0]}" data-own="${o[2]}">${o[3] ? o[1] : esc(o[1])}</button>` : '') + (mode === 'fam' && forgets ? `<p class="own bad">${esc(forgets)}</p>` : ''); };
  const nameOf = e => (people.find(x => x.e === e) || {}).n || '';
  async function loadEmojis() { try { const a = await svc('/emojis', { id: pid }); if (a.status !== 200) throw 0; draft.taken = a.taken; draft.free = a.free || []; if (a.mine) { P.emoji = a.mine.emoji; store.set('emoji', P.emoji); draft.pick = draft.pick || P.emoji; } else if (P.emoji) { P.emoji = ''; draft.pick = ''; } if (draft.taken.includes(draft.pick) && !draft.mine) draft.pick = ''; draft.err = false; } catch { draft.err = true; } paintForm(); }
  // The form is built once and then only touched up, so the keyboard stays put while someone types.
  const form = () => `${forgets ? `<p class="own bad">${esc(forgets)}</p>` : ''}<div id="bk" hidden><p class="lab">Shared before? Tap yourself</p><div class="crew" id="bkl"></div></div><label class="fld">Your name<input id="nm" maxlength="20" autocomplete="off" autocapitalize="words" autocorrect="off" enterkeyhint="done"></label>
    <p class="lab">Your emoji</p><div class="emo" id="emo"></div>
    <p class="mute" id="tkn" hidden>Faded ones are taken. If one is yours, tap it.</p>`;
  function paintForm() {
    const n = $('#nm'); if (!n) return;
    if (n.value !== draft.name && document.activeElement !== n) n.value = draft.name;
    const h = draft.all.map(e => { const t = draft.taken.includes(e), sel = draft.pick === e; return `<button data-e="${e}" class="${sel ? 'sel' : ''} ${t && !sel ? 'gone' : ''}" aria-label="${say(e)}${t ? ', taken' : ''}">${pic(e)}</button>`; }).join('');
    const g = $('#emo'); if (g._h !== h) { g.innerHTML = h; g._h = h; }
    const bk = people.filter(x => draft.free.includes(x.e)), bh = bk.map(x => `<button data-back="${esc(x.e)}" class="${draft.mine && draft.pick === x.e ? 'sel' : ''}"><span class="face sm">${pic(x.e)}</span><span>${esc(x.n || 'No name')}<small>${seen(x.at)}</small></span></button>`).join(''), bl = $('#bkl');
    $('#bk').hidden = !bh || P.on; if (bl._h !== bh) { bl.innerHTML = bh; bl._h = bh; }
    $('#tkn').hidden = !draft.taken.length;
    const tw = people.find(x => x.e === draft.twin); if (!tw) draft.twin = '';
    const m = $('#fmsg'); m.hidden = !draft.msg && !draft.ask && !tw; m.innerHTML = tw ? `${pic(tw.e)} ${esc(tw.n)} is already on the map, seen ${seen(tw.at)}. Is that you? <button class="lnk" data-twin="1">Yes, that’s me</button> <button class="lnk" data-twin="0">No, someone else</button>` : draft.ask ? `${pic(draft.ask)} is taken${nameOf(draft.ask) ? ' by ' + esc(nameOf(draft.ask)) + ', seen ' + seen(people.find(x => x.e === draft.ask).at) : ''}. Is that you? <button class="lnk" data-yes>Yes, that’s me</button>` : esc(draft.msg);
    const b = $('[data-start]'); b.disabled = draft.wait; b.innerHTML = draft.wait ? 'One moment…' : draft.mine && draft.pick ? `Share as ${pic(draft.pick)} ${esc(draft.name || 'you')}` : starting ? 'Share my location' : P.on ? 'Save' : 'Start sharing';
  }
  async function startSharing(sure) {
    draft.name = (sure && draft.name || $('#nm').value).trim().slice(0, 20); draft.msg = '';
    if (!draft.name) { draft.msg = 'Type your name first.'; return paintForm(); }
    if (!sure) {
      if (peopleOK == null || peopleOK === false) { draft.wait = true; paintForm(); await look(); draft.wait = false; }
      const tw = twinOf(draft.name, draft.mine ? draft.pick : ''); if (tw) { document.activeElement?.blur?.(); draft.twin = tw.e; draft.ask = ''; return paintForm(); }
    }
    if (!draft.pick) { draft.msg = 'Pick an emoji first.'; return paintForm(); }
    document.activeElement?.blur?.(); draft.wait = true; paintForm();
    if (!me) locate(true); // asked for right at the tap, so the phone shows its location question now
    let a; try { a = await svc('/claim', { id: pid, emoji: draft.pick, ...(draft.mine ? { mine: true, sure: true } : {}) }); } catch { a = { status: 0 }; }
    draft.wait = false;
    if (a.status === 200) {
      Object.assign(P, { on: true, name: draft.name, emoji: a.emoji, sent: 0 });
      for (const [k, v] of [['share', '1'], ['started', '1'], ['stopq', null], ['name', P.name], ['emoji', P.emoji]]) store.set(k, v);
      draft.edit = false; draft.mine = false; draft.ask = ''; P.moved = ''; P.since = 0; P.bad = false; navigator.storage?.persist?.().catch(() => { }); look(); const first = starting; leaveStart(); if (me) { paintMe(); beat(true); } drawPeople();
      if (panel !== 'loc') panel = first ? null : 'share'; render(); if (first && me && follow) frame(true); return;
    }
    draft.msg = a.error === 'full' ? 'Too many phones are on the map today.' : a.status === 409 ? `Someone just took ${say(draft.pick)}. Pick another one, or tap it if it’s yours.` : 'No connection. Try again when you have signal, or open the map without sharing.';
    draft.mine = false; if (a.status === 409) { draft.pick = ''; loadEmojis(); } paintForm();
  }
  // Two spots, one person: take over the other spot, which removes this phone's own, then go back to the emoji this phone had.
  async function merge(other) {
    const old = P.emoji; draft.wait = true; draft.msg = ''; render();
    try {
      let a = await svc('/claim', { id: pid, emoji: other, mine: true, sure: true });
      if (a.status === 200) {
        const b = await svc('/claim', { id: pid, emoji: old }).catch(() => ({})); if (b.status === 200) a = b;
        P.emoji = draft.pick = a.emoji; store.set('emoji', P.emoji);
        people = people.filter(x => x.e !== other && x.e !== old); draft.msg = 'Fixed. You’re on the map once now.'; paintMe(); drawPeople(); if (me) await beat(true); look();
      } else draft.msg = 'That didn’t work. Try again in 10 minutes.';
    } catch { draft.msg = 'No connection. Try again when you have signal.'; }
    draft.wait = false; render();
  }
  const rename = n => { draft.twin = ''; draft.msg = `Add an initial, so your family can tell you apart. For example: ${n} B`; };
  function openStart() {
    const el = $('#start'); el.hidden = false;
    el.innerHTML = `<div class="in"><h1>Who’s skiing?</h1><p>Your name and emoji show where you are on the family map.</p>${form()}
      <p class="seen"><b>Who sees you:</b> ${viewers ? esc(viewers) + ', and everyone' : 'everyone'} with the family’s private links. They see where you last had this map open in the ski area. It clears at midnight, and you can stop any time.</p></div>
      <div class="ft"><p class="warnt" id="fmsg" hidden></p><button class="btn" data-start></button><button class="lnk" data-skip>Just open the map</button></div>`;
    paintForm(); loadEmojis();
  }
  function leaveStart() { if (!starting) return; starting = false; store.set('started', '1'); const el = $('#start'); el.hidden = true; el.innerHTML = ''; }
  async function stopSharing() { P.on = false; store.set('share', null); paintMe(); draft.msg = ''; render(); try { const a = await svc('/stop', { id: pid }, true); draft.msg = a.status === 200 ? 'Stopped, and your last spot is gone.' : ''; } catch { store.set('stopq', '1'); draft.msg = 'Stopped. Your last spot will be removed when you have signal.'; } render(); }

  // ---------- way back ----------
  let routing = false, plan = null, planAt = 0, planFrom = null, max = +(store.get('max') || 2), turnBack = null;
  // The chosen gondola, or Vercland's next to our usual one when the resort lists ours as closed.
  const isOpen = i => R.stateOf(map0.lifts[i].k, idx) === 'o';
  let via = null; // set while the other gondola down is being tried
  const goal = () => { if (via != null) return via; const o = ours(); return isOpen(o.i) ? o.i : o.alt >= 0 && isOpen(o.alt) ? o.alt : -1; };
  function setGondola(id) { // everything worked out for the other gondola starts over
    gPick = [paris().day, id]; store.set('gond', gPick.join(' ')); store.set('soon', null);
    exits = null; homeS = null; turnBack = null; homeC = null; homeKeep = null; nearAt = 0; toVillage = false; planFrom = null; runTo = null; if (pickWas && pickWas.follow) follow = true;
    if (me && !ride) me.place = place(); panel = null; pickWas = null; pickT = null; colKey = null; placeT = null; run = null;
    pins(); head(); drawTo(); render(); $('#body').scrollTop = 0; if (routing) reroute(true); else if (me && follow) frame(true);
  }
  // Someone standing at another gondola's base, who hasn't said yet where they start today.
  const askAt = () => S && me && !ride && !picked1() && GDS.find(g => g !== GDS[0] && R.dist(me.p, baseOf(g)) < 600 && villageOf(g, me.p));
  const SHY = map0.lifts.findIndex(l => l.n === 'Damoiseaux'); // the family takes Demoiselles, right beside it, which also runs later
  let homeKeep = null; // the trail the way home stays on, so it doesn't flip between two ways while they ski
  function solve(minutes, m, any, quick, rush) { const a = solve1(minutes, m, any, true, quick, rush); if (a.ok || /^(far|gondola|nostatus)$/.test(a.why)) return a; const b = solve1(minutes, m, any, false, quick, rush); return b.ok ? b : a; }
  function solve1(minutes, m, any, noDrag, quick, rush) { const g = goal(); return g < 0 ? { ok: false, why: S ? 'gondola' : 'nostatus' } : R[quick ? 'route' : 'simple'](map0, net, { from: origin(), idx, goal: g, minutes, max: m, ignoreHours: any, shut: any === 'shut', rush, noDrag, plain: quick, keep: homeKeep, shy: SHY }); }
  // The way home from here at this time, on the easiest trails that work, or why there is none.
  // When the usual lines at the lifts would make it too late, the way that works with hardly any line stays up as "rush".
  function wayHome(m) {
    const p = wayHome1(m); if (p.ok || !/^(late|none)$/.test(p.why)) return p;
    const other = rush => { if (goal() !== GME || !isOpen(VER)) return { ok: false }; via = VER; try { return wayHome1(m, rush); } finally { via = null; } }; // either gondola gets them down
    let q = other(); if (q.ok) return q;
    q = wayHome1(m, true); if (!q.ok) q = other(true); if (!q.ok) return shutWay(m) || p;
    q.rush = q.steps.filter(s => s.t === 'lift' && s.to).sort((a, b) => R.mins(a.to) - a.at - R.mins(b.to) + b.at)[0] || { n: 'The gondola', to: info(map0.lifts[q.goal].k).to }; return q;
  }
  // Nothing gets them there in time: still show the usual way, as if the lifts kept running, and name the first one that stops too soon.
  function shutWay(m) {
    let r = null; for (let x = max; x <= 4; x++) { r = solve(m, x, 'shut'); if (r.ok) { r.used = x; break; } if (r.why !== 'none') return null; }
    if (!r.ok) return null; r.asked = max; r.goal = goal(); const g = info(map0.lifts[r.goal].k), s = r.steps.find(s => s.t === 'lift' && s.to && s.at > R.mins(s.to) - 2);
    r.shut = s ? { n: s.n, to: s.to } : { n: 'The gondola', to: g.to }; r.shut.past = m >= R.mins(r.shut.to); return r;
  }
  // A village below that open trails and lifts still reach in time, where someone can be picked up by car.
  // The minutes by road from their own gondola count too, so a near village wins over a slightly quicker far one.
  const VILL = [['Morillon', gondola('Morillon'), 0], ['Les Esserts, above Morillon', gondola('Morillon'), -1], ['Les Carroz', gondola('Kédeuze'), 0], ['Flaine', gondola('Aup de Véran'), 0], ['Samoëns', GME, 0]].map(([n, i, e]) => [n, i >= 0 && map0.lifts[i].c.at(e)]);
  function villageWay(m) {
    // Skiing down to where they started comes first, up to a red trail: that's where the car is.
    if (!usual()) for (let x = max; x <= Math.max(3, max); x++) {
      const [n, p] = VILL.find(v => v[0] === ours().n), r = R.route(map0, net, { from: origin(), idx, all: true, downloads: true, minutes: m, max: x, noDrag: true }), w = r.ok && r.to(p);
      if (w) return { ...w, ok: true, village: n, used: x, asked: max, goal: -1 };
    }
    for (const noDrag of [true, false]) for (let x = max; x <= 4; x++) {
      const r = R.route(map0, net, { from: origin(), idx, all: true, downloads: true, minutes: m, max: x, noDrag }); if (!r.ok) return null;
      let b = null; for (const [v, [n, p]] of VILL.entries()) { const far = ours().drive[v], w = p && far !== undefined && r.to(p); if (w && (!b || w.minutes + far < b.score)) b = { ...w, ok: true, village: n, score: w.minutes + far, used: x, asked: max, goal: -1 }; }
      if (b) return b;
    }
    return null;
  }
  let toVillage = false; const started = () => plan.village === ours().n; // back where they started, only not by gondola
  const outBtn = () => plan && plan.closed ? '' : toVillage ? '<button class="btn soft" data-village="0">Show the usual way home</button>' : plan && plan.out ? `<button class="btn" data-village="1">Still works: to ${esc(plan.out.village)}, ${Math.max(1, Math.round(plan.out.minutes))} min</button>` : '';
  const SHUT = r => `${r.shut.n} ${r.shut.past ? `stopped at ${r.shut.to}` : `stops at ${r.shut.to}, before you’d get there`}. This is the usual way if the lifts kept running. Ask lift staff before you follow it.`;
  const RUSH = r => `You may not make it. ${r.rush.n} stops at ${r.rush.to}. Ask lift staff before you ride up.`;
  function wayHome1(m, rush) {
    let p = null; for (let x = max; x <= 4; x++) { p = solve(m, x, false, false, rush); if (p.ok || /^(far|gondola|nostatus)$/.test(p.why)) { p.used = x; break; } }
    p.asked = max; p.goal = goal(); const g = p.goal >= 0 && info(map0.lifts[p.goal].k);
    if (p.ok && g && m + p.minutes > R.mins(g.to)) return { ok: false, why: 'late' };
    if (!p.ok && p.why === 'none' && solve(m, 4, true, true).ok) p.why = 'late';
    return p;
  }
  function reroute(force) {
    if (!me) return;
    if (!force && planFrom && Date.now() - planAt < 25e3 && R.dist(planFrom, me.p) < 30) return;
    planAt = Date.now(); planFrom = me.p; plan = null;
    const m = paris().m;
    if (me.place === 'slopes') {
      plan = toVillage && villageWay(m); if (!plan) { toVillage = false; plan = wayHome(m); if (plan.ok) homeKeep = plan.favor || null; else if (plan.why === 'gondola' && !usual()) { const v = villageWay(m); if (v) { v.closed = true; plan = v; } } } // their gondola is closed: the open way down instead
      if (!plan.village && (plan.shut || /^(late|none|gondola)$/.test(plan.why))) plan.out = villageWay(m);
    } else plan = { ok: false, why: me.place };
    drawWay();
    render(); names(); if (follow) frame(!!force);
  }
  // What someone is following right now: the way to a trail or back to the gondola. Null when there's none.
  function nav() {
    if (!routing && isTo() && pickT && run) { const w = { x: pickT, on: true, run: true, lift: map0.lifts[run.i], ways: [], steps: run.r.steps, line: run.r.line, minutes: run.r.minutes }; w.end = w.line.at(-1); return w; }
    const w = routing ? panel ? null : plan && plan.ok ? { back: true, steps: plan.steps, line: plan.line, minutes: plan.minutes } : null : isTo() && pickT ? { x: pickT, ways: pickT.ways, on: pickT.on && !(ride && ride.up), at: !pickT.on && pickT.m < 40 && me && me.place === 'slopes' && !(ride && ride.up), steps: pickT.on || (pickT.m < 40 && me && me.place === 'slopes') ? [] : pickT.steps, line: pickT.line, minutes: pickT.minutes } : null;
    if (!w) return null; w.end = w.line.at(-1);
    if (ride && ride.up && me) { const l = map0.lifts[ride.i]; w.steps = [{ t: 'ride', n: l.n, L: ride.left, line: [me.p, l.c.at(-1)] }, ...w.steps]; w.line = [me.p, ...w.line]; w.minutes += ride.left / 240; }
    return w;
  }
  // The trail or lift someone tapped: it keeps its color and everything else goes gray.
  function picked() {
    if (panel === 'lift') return { lift: map0.lifts[arg], n: map0.lifts[arg].n, ways: [] };
    if (panel !== 'trail') return null; const w = map0.ways[arg];
    return { n: w.n, d: w.d, ways: map0.ways.map((v, i) => i === arg || (w.n && v.n === w.n && v.d === w.d && (!w.k.length || v.k[0] === w.k[0])) ? i : -1).filter(i => i >= 0) };
  }
  const onTop = { renderer: chevR, pane: 'chev', big: true }, onTrail = d => ({ ...onTop, color: '#fff', halo: COL[d] }), onLift = { ...onTop, color: '#3b2a00', halo: '#ffb400' };
  function drawWay() {
    G.route.clearLayers(); const g = nav(), pk = picked();
    if (pk) {
      const put = (c, o) => L.polyline(ll(c), { renderer: wayR, pane: 'way', interactive: false, lineCap: 'round', lineJoin: 'round', ...o }).addTo(G.route), cs = pk.lift ? [pk.lift.c] : pk.ways.map(i => map0.ways[i].c), off = pk.lift ? R.stateOf(pk.lift.k, idx) !== 'o' : !/[opr]/.test(wState(map0.ways[arg]));
      for (const c of cs) put(c, { color: '#fff', weight: 11.5 }); for (const c of cs) put(c, { color: pk.lift ? '#ffb400' : COL[pk.d], weight: 7, dashArray: off ? '2 11' : null });
      if (pk.lift) chev(pk.lift.c, { ...onLift, both: !!pk.lift.dn }, G.route); else for (const i of pk.ways) if (!unsure(map0.ways[i])) chev(map0.ways[i].c, { ...(off ? { ...onLift, halo: '#fff' } : onTrail(pk.d)), both: !!map0.ways[i].w2 }, G.route);
      return;
    }
    if (!g) return;
    const put = (c, o) => L.polyline(ll(c), { renderer: wayR, pane: 'way', interactive: false, lineCap: 'round', lineJoin: 'round', ...o }).addTo(G.route);
    if (g.x) { for (const i of g.ways) put(map0.ways[i].c, { color: '#fff', weight: 11.5 }); for (const i of g.ways) put(map0.ways[i].c, { color: COL[g.x.d], weight: 7.5 }); for (const i of g.ways) if (!unsure(map0.ways[i])) chev(map0.ways[i].c, { ...onTrail(g.x.d), both: !!map0.ways[i].w2 }, G.route); }
    const there = g.x && !g.run && !g.x.place; // the way to a trail is purple, so it can't be mistaken for the trail
    if (g.steps.length && g.line.length > 1) {
      if (!there) put(g.line, { color: '#0f2747', weight: 14 }); put(g.line, { color: '#fff', weight: there ? 9.5 : 11 }); if (there) put(g.line, { color: '#c316c9', weight: 2.2, opacity: 0.6 });
      for (const x of g.steps) { const lift = x.t !== 'ski' && x.t !== 'walk'; put(x.line, { color: lift ? '#ffb400' : x.t === 'walk' ? '#5a6880' : there ? '#c316c9' : COL[x.d], weight: there ? 5.2 : 7.6, dashArray: lift ? '1 11' : x.t === 'walk' ? '1 10' : null }); chev(x.line, lift ? onLift : { ...onTrail(x.d), ...(x.t === 'walk' ? { halo: '#5a6880' } : there ? { halo: '#c316c9' } : {}) }, G.route); }
    }
    if (g.steps.length) L.marker([g.end[0], g.end[1]], { interactive: false, zIndexOffset: 950, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="pin dest"><b>${g.back ? plan.village ? (started() ? '' : 'Pickup: ') + esc(plan.village) : 'Gondola down' : g.run ? esc(g.lift.n) : g.x.place ? (g.x.place.who && !g.x.gap ? pic(g.x.place.who) + ' ' : '') + esc(pinName(g.x)) : 'Start of ' + esc(g.x.n)}</b></div>` }) }).addTo(G.route);
  }
  // The last moment the way back still works: { x: minutes after midnight, by: the lift that sets it }, or null.
  function cutoff() {
    if (!me || me.place !== 'slopes') return null;
    const t = paris().m, on = ride && ride.up ? ride.i : -1;
    if (turnBack && turnBack.on === on && Date.now() - turnBack.t < 150e3 && R.dist(turnBack.p, me.p) < 250) return turnBack.v;
    let v = null, r = solve(t, 4, false, true);
    if (r.ok) {
      let lo = t, hi = 17 * 60; while (hi - lo > 1) { const q = (lo + hi) >> 1, a = solve(q, 4, false, true); if (a.ok) { lo = q; r = a; } else hi = q; }
      const g = info(map0.lifts[goal()].k), end = g ? R.mins(g.to) - r.minutes : Infinity;
      const by = end > lo && r.steps.filter(s => s.t === 'lift' && s.to).sort((a, b) => R.mins(a.to) - a.at - R.mins(b.to) + b.at)[0];
      v = { x: Math.min(lo, end), by: by || null };
    }
    turnBack = { t: Date.now(), p: me.p, on, v }; return v;
  }
  const headBack = x => Math.floor((x - 15) / 5) * 5; // with 15 minutes to spare
  function latest() { const c = age() < 45 ? cutoff() : null; return c && headBack(c.x); }

  // ---------- heads-up before the gondola closes ----------
  // For anyone on the slopes more than 5 minutes from the gondola down, from an hour before its last ride,
  // or earlier when a lift on their way back stops first. 1: soon, 2: go now, 3: the lifts stop too soon.
  const FAR = 5, HOUR = 60, EARLY = 15;
  let homeC = null, woke = 0;
  function homeNow() { // the way home is worked out again after a minute, 100 m, a lift ride or new status
    const on = ride && ride.up ? ride.i : -1;
    if (!homeC || homeC.on !== on || homeC.idx !== idx || homeC.max !== max || Date.now() - homeC.t > 60e3 || R.dist(homeC.p, me.p) > 100) homeC = { t: Date.now(), p: me.p, on, idx, max, r: wayHome(paris().m) };
    return homeC.r;
  }
  function headsUp() {
    if (!S || !me || mode === 'view' || me.place !== 'slopes') return null;
    if (me.t < woke && (Date.now() - woke < 20e3 || Date.now() - me.t > 30 * 60e3)) return null; // back in the app: wait for a new position first
    const t = paris(), gi = goal(), g = gi >= 0 && info(map0.lifts[gi].k), x = !usual() && gi < 0 && info(map0.lifts[ours().i].k);
    if (x && x.to && t.m >= R.mins(x.from) && t.m <= R.mins(x.to) && paris(new Date(S.read_at)).day === t.day) return { level: 2, slack: 0, big: `The ${ours().n} gondola is closed`, sub: 'The map can look for another open way down.' };
    if (!g || !g.to || paris(new Date(S.read_at)).day !== t.day) return null;
    const end = R.mins(g.to), hour = t.m >= end - HOUR, who = gi === VER ? 'Vercland gondola' : usual() ? 'gondola' : `${ours().n} gondola`; if (t.m > end || t.m < R.mins(g.from)) return null;
    const r = homeNow(), up = ride && ride.up ? ride.left / 240 : 0;
    if (!r.ok) {
      if (r.why === 'far') return hour ? { level: 1, big: `The ${who} closes at ${g.to}`, sub: 'You’re off the marked trails, so the map can’t time your way back.' } : null;
      return r.why === 'late' || (hour && r.why === 'none') ? { level: 3, big: `You may miss the ${who}`, sub: 'The lifts on your way back stop too soon. Ask lift staff now.' } : null;
    }
    if (r.shut) return { level: 3, go: true, big: `You may miss the ${who}`, sub: `${r.shut.n}, on your way, ${r.shut.past ? 'stopped' : 'stops'} at ${r.shut.to}. Ask lift staff now.` };
    if (r.rush) return { level: 3, go: true, big: `You may miss the ${who}`, sub: `${r.rush.n}, on your way, stops at ${r.rush.to}. Ask lift staff before you ride up.` };
    const mn = Math.round(r.minutes + up); if (r.minutes + up <= FAR) return { level: 0, slack: Infinity };
    const c = cutoff(), v = c ? headBack(c.x - up) : t.m, slack = v - t.m;
    const stop = c && c.by ? ` ${c.by.n}, on your way, stops at ${c.by.to}.` : '';
    if (slack <= 0) return { level: 2, slack, big: 'Head back now', sub: `The ${who} is about ${mn} min away${stop ? '.' + stop : ` and closes at ${g.to}.`}` };
    if (hour) return { level: 1, slack, big: `The ${who} closes at ${g.to}`, sub: `You’re about ${mn} min away. Head back by ${hm(v)}.${stop}` };
    if (slack <= EARLY) return { level: 1, slack, big: `Head back by ${hm(v)}`, sub: `The ${who} is about ${mn} min away.${stop}` };
    return { level: 0, slack };
  }
  // Each level shows until someone answers it, then stays away unless things get more urgent.
  const heard = () => { const [d, n] = (store.get('soon') || '').split(' '); return d === paris().day ? +n : 0; }, hear = n => store.set('soon', `${paris().day} ${n}`);
  let soonNow = null;
  function soon() {
    const h = headsUp(), el = $('#soon'); let n = heard();
    if (h && n > 1 && h.level < n && (n === 3 || h.slack > 5)) hear(n = Math.max(1, h.level)); // got closer to home, so a later "now" counts again
    soonNow = h && h.level > n && !routing && !starting ? h : null;
    const html = soonNow ? `<b>${esc(h.big)}</b><p>${esc(h.sub)}${age() > 30 ? ` Status is from ${when()}.` : ''}</p><div><button data-soon="go">${h.level === 3 && !h.go ? 'What to do' : 'Take me back'}</button><button data-soon="ok">OK</button></div>` : '';
    if (el._h !== html) { el.innerHTML = html; el._h = html; } el.hidden = !html; el.classList.toggle('now', !!soonNow && h.level > 1); document.body.classList.toggle('soon', !!html);
    if (html) document.documentElement.style.setProperty('--soon', el.offsetTop + el.offsetHeight + 'px'); // on a phone the menu makes room for it
  }
  $('#soon').onclick = e => {
    const b = e.target.closest('[data-soon]'); if (!b || !soonNow) return; hear(soonNow.level);
    if (b.dataset.soon === 'go' && !routing) { setTuck(false); $('#go').onclick(); if (me && !CP.on && !CP.no) compass(); } soon();
  };
  // ---------- open trails nearest to where someone stands ----------
  let nearC = new Map(), nearAt = 0, nearFrom = null, nearS = null, pickT = null, colKey = null, colMax = 0, colQuick = null, colPick = false, colD = 'B';
  // Trails that end where only a drag lift, or nothing open, leads on to a gondola down. key -> 'drag' or 'none'
  let exits = null, lastUp = null, run = null, runTo = null;
  function exitOf(key) {
    if (!exits) {
      exits = new Map(); const g = goal();
      if (g >= 0) {
        const easy = R.homeward(map0, net, idx, g, true), any = R.homeward(map0, net, idx, g, false), by = new Map();
        map0.ways.forEach((w, i) => { if (w.n && w.k.length && wState(w) === 'o') by.set(w.k[0], [...(by.get(w.k[0]) || []), i]); });
        for (const [k, ways] of by) { const n = R.nodeAt(net, R.endOf(map0, ways)); if (n >= 0 && !easy[n]) exits.set(k, any[n] ? 'drag' : 'none'); }
      }
    }
    return exits.get(key);
  }
  // Where a run goes after its trail: the closest chair or gondola from its end. Going back to the lift they just rode is its own button.
  function onward(x) {
    if (exitOf(x.key)) return null; const t = paris(), g = goal(), m = Math.max(max, R.RANK[x.d]); if (g < 0) return null;
    const r = R.route(map0, net, { from: R.endOf(map0, x.ways), idx, toLifts: true, minutes: t.m, ignoreHours: true, max: m, noDrag: true }); if (!r.ok) return null;
    const home1 = R.homeward(map0, net, idx, g, true), l = r.lifts.filter(v => { const q = map0.lifts[v.i], i = info(q.k); return !DRAG.test(q.t) && q.t !== 'magic_carpet' && home1[q.b] && !(i && i.to && t.m + x.minutes + v.minutes > R.mins(i.to) - 5); });
    return l[0] ? l[0].i : null;
  }
  const isTo = () => panel === 'to' || panel === 'col';
  // Open trails in reach without skiing anything harder than m, from the phone on the slopes, otherwise from the bottom of our gondola.
  function reach(m, drag) {
    const from = origin();
    if (nearS !== S.read_at || Date.now() - nearAt > 60e3 || R.dist(nearFrom, from) > 25) { nearC = new Map(); nearAt = Date.now(); if (nearS !== S.read_at) exits = null; nearFrom = from; nearS = S.read_at; }
    const k = m + (drag ? 'd' : ''); if (!nearC.has(k)) { const t = paris(); nearC.set(k, R.route(map0, net, { from, idx, all: true, minutes: t.m, ignoreHours: night(t), max: m, noDrag: !drag })); }
    return nearC.get(k);
  }
  // The family rides drag lifts only when nothing else gets there. Easier trails still win over avoiding one.
  const tries = rank => { const a = Math.max(rank, max), o = []; for (const d of [false, true]) for (let m = rank; m <= a; m++) o.push([m, d]); for (const d of [false, true]) for (let m = a + 1; m <= 4; m++) o.push([m, d]); return o; };
  const DRAG = /^(platter|drag_lift)$/, dragIn = steps => steps.find(s => s.t === 'lift' && DRAG.test(map0.lifts[s.l].t));
  const wayFor = (key, d) => { for (const [m, g] of tries(R.RANK[d])) { const r = reach(m, g), x = r.ok && r.trails.find(v => v.key === key); if (x) return x; } return null; };
  function nearby() {
    if (!S) return null;
    let r; for (const [m, d] of tries(1)) { r = reach(m, d); if (!r.ok || r.trails.some(gentle)) break; }
    return { up: !!(me && me.place === 'slopes'), why: r.ok ? r.trails.length ? 'steep' : r.late ? 'late' : 'none' : r.why, list: r.ok ? (l => [...l.filter(x => !exitOf(x.key)), ...l.filter(x => exitOf(x.key))])(r.trails.filter(gentle)) : [] };
  }
  // Nearest open trail of one color. The way there stays on that color or easier whenever one exists.
  function nearest1(d) {
    if (!S) return { why: 'nostatus' };
    let why = 'none';
    const T = tries(R.RANK[d]), n1 = Math.max(R.RANK[d], max) - R.RANK[d] + 1, order = [...T.slice(0, n1).map(v => [...v, 0]), ...T.slice(0, n1).map(v => [...v, 1]), ...T.slice(n1).map(v => [...v, 0]), ...T.slice(n1).map(v => [...v, 1])];
    for (const [m, g, poor] of order) {
      const r = reach(m, g); if (!r.ok) { why = r.why; break; } if (r.late) why = 'late';
      const l = r.trails.filter(x => x.d === d && gentle(x) && (poor || !exitOf(x.key))), x = l.find(v => !v.on || v.m < 60) || (poor ? l[0] : null);
      if (x) { const q = m < 4 && !x.on && reach(4, false).ok && reach(4, false).trails.find(v => v.d === d && gentle(v) && !v.on && !!exitOf(v.key) === !!exitOf(x.key)); return { x, m, quick: q && x.minutes - q.minutes >= 4 && harder(q) ? q : null }; }
    }
    if (limit && why !== 'far' && (reach(4, true).trails || []).some(x => x.d === d && !gentle(x))) return { why: 'steep' };
    return { why: why !== 'far' && !map0.ways.some(w => w.d === d && w.n && wState(w) === 'o') ? 'closed' : why };
  }
  const harder = x => x.steps.filter(s => s.t === 'ski' && R.RANK[s.d] > R.RANK[x.d]).sort((a, b) => R.RANK[b.d] - R.RANK[a.d] || b.L - a.L)[0];
  const CN = { V: 'Green', B: 'Blue', R: 'Red', N: 'Black' };
  // The top of a tapped trail's card: the button that leads there with the way in one line, or why there's none.
  const wayTo = w => {
    if (!w.n || !w.k.length || !(R.RANK[w.d] <= 4)) return ''; const no = t => `<p class="noway"><b>${t}</b></p>`, s = wState(w), up = me && me.place === 'slopes';
    if (!S) return no('Directions need the resort’s status, and this phone hasn’t reached it yet.');
    if (s !== 'o') return s === 'u' ? '' : no({ c: 'Closed now, so no directions.', s: 'Not open yet, so no directions.', r: 'Reserved now, so no directions.', p: 'Only partly open, so no directions.' }[s]);
    const x = wayFor(w.k[0], w.d);
    if (!x) { const r = reach(4, true); return no(r.why === 'far' ? 'You’re away from the marked trails, so there’s no way to show yet.' : `No open lifts and trails lead there from ${up ? 'here' : 'our gondola'} right now.${r.late ? ' Some lifts have stopped for the day.' : ''}`); }
    if (x.on) return up ? no('You’re on this trail now.') : '';
    const l = x.steps.filter(v => v.t === 'lift'), h = harder(x), dl = dragIn(x.steps);
    return `<button class="btn big way" data-way="${esc(x.key)}" data-m="${R.RANK[x.d]}" data-d="${x.d}">Take me there, ${Math.max(1, Math.round(x.minutes))} min</button><p class="mute">${up ? '' : 'From the bottom of our gondola. '}${l.length ? `Ride ${esc(l.map(v => v.n).join(', then '))}.` : 'No lift needed.'}</p>${h || dl ? `<p class="warnt"><b>${[h && `The way includes a ${CN[h.d].toLowerCase()} trail${h.n ? ', ' + esc(h.n) : ''}.`, dl && `Includes a drag lift, ${esc(dl.n)}.`].filter(Boolean).join(' ')}</b></p>` : ''}`;
  };
  let placeT = null; const PN = p => p.n || { wc: 'Toilets', aid: 'Ski patrol post', food: 'Food' }[p.t];
  function placeWay(p) {
    if (p.who) return personWay(p);
    if (!S) return null; const g = goal();
    for (const [m, d] of tries(1)) {
      const r = reach(m, d); if (!r.ok) return null; const t = r.to(p.p); if (!t) continue;
      const stuck = g >= 0 && !homeOK()[t.node], steps = t.walk > 60 ? [...t.steps, { t: 'walk', L: t.walk, line: t.line.slice(-2) }] : t.steps;
      const here = me && me.place === 'slopes' && R.dist(me.p, p.p) < 70;
      return { ...t, steps: here ? [] : steps, on: !!here, place: p, n: PN(p), d: ['V', 'V', 'B', 'R', 'N'][Math.max(1, Math.min(4, max))], key: '', ways: [], L: 0, stuck };
    }
    return null;
  }
  let homeN = null, homeS = null; const homeOK = () => { if (homeS !== S.read_at) { homeN = R.homeward(map0, net, idx, goal(), true); homeS = S.read_at; } return homeN; };
  // ---------- the way to someone, meaning where their phone last had the map open ----------
  const their = x => x.n || 'them';
  function spot(p) { // where that is, and the point on the slopes to head for
    const b = [ours(), GDS[0]].find(g => R.dist(p, baseOf(g)) < 200); if (b) return { at: 'valley', g: b };
    const w = R.nearest(map0, p, (v, k) => k === 'way'), l = R.nearest(map0, p, (v, k) => k === 'lift' && v.t !== 'magic_carpet'), d = Math.min(w ? w.d : 1e9, l ? l.d : 1e9);
    if (d > 250 && !usual() && villageOf(ours(), p)) return { at: 'valley', g: ours() };
    if (d > 250 && (R.dist(p, BASE) < 4500 || R.dist(p, TOP) > 6000)) return { at: 'valley' };
    if (l && l.d < 35 && w.d > 35) { const L1 = map0.lifts[l.i], c = L1.c; if (R.dist(p, c[0]) > 80 && R.dist(p, c.at(-1)) > 80) return { at: 'lift', n: L1.n, p: c.at(-1) }; }
    return { at: 'slopes', p };
  }
  const target = x => ({ who: x.e, n: their(x), p: x.p, seen: x.at, s: spot(x.p) });
  function personWay(p) {
    if (!S || !p.s.p) return null; const best = reach(4, true); if (!best.ok) return null;
    const q = p.s.p, c = best.closest(q); if (!c || c.d > 2500) return null; const gap = c.d > 160, t0 = paris();
    for (const [m, d] of tries(1)) {
      const r = reach(m, d); if (!r.ok) continue; const n = r.closest(q); if (!n || n.d > (gap ? c.d + 100 : Math.max(45, c.d + 30))) continue;
      const t = r.toSpot(q, gap ? 60 : 30), here = me && me.place === 'slopes' && R.dist(me.p, gap ? t.end : q) < 70;
      let home1 = true; const g = goal();
      if (g >= 0 && !night(t0)) home1 = R.route(map0, net, { from: t.end, idx, goal: g, minutes: t0.m + t.minutes, max: 4 }).ok;
      const soon = night(t0) ? null : t.steps.find(s => s.t === 'lift' && s.to && R.mins(s.to) - s.at < 20);
      return { ...t, steps: here ? [] : t.steps, on: !!here, place: p, n: p.n, d: ['V', 'V', 'B', 'R', 'N'][Math.max(1, Math.min(4, max))], key: '', ways: [], L: 0, stuck: false, gap: gap ? t.d : 0, home1, soon, night: night(t0) };
    }
    return null;
  }
  // Notes that matter before setting off, the most pressing one first.
  function meetWarn(x) {
    const h = harder(x), dl = dragIn(x.steps), o = [];
    if (x.night) o.push('The lifts have stopped for the day.');
    if (x.gap) o.push(`No open way goes all the way. This is the nearest point, ${m2(x.gap)} from ${x.n}. Don’t leave the open trails.`);
    if (stale(x.place.seen)) o.push(`That spot is old, so ${x.n} may have moved. Call first.`);
    if (!x.on && x.soon) o.push(`${x.soon.n} stops at ${x.soon.to}, so go now.`);
    if (!x.home1) o.push('From there the lifts may stop before you’re back at the gondola.');
    if (!x.on && h) o.push(`The way includes a ${CN[h.d].toLowerCase()} trail${h.n ? ', ' + h.n : ''}.`);
    if (!x.on && dl) o.push(`Includes a drag lift, ${dl.n}. There’s no other open way.`);
    return o;
  }
  const pinName = x => x.place.who ? x.gap ? 'Nearest open point' : `${x.n}, ${seen(x.place.seen)}` : x.n;
  // While someone is on the way, a newer spot moves the end of the way with it.
  function follower() {
    const x = people.find(v => v.e === placeT.who), was = placeT;
    if (!x) { if (!placeT.gone) { placeT = { ...placeT, gone: true }; pickT = null; G.route.clearLayers(); drawTo(); render(); } return; }
    placeT = target(x); const moved = was.gone || R.dist(was.p, x.p) > 25;
    if (moved || was.seen !== x.at) { drawTo(); render(); if (moved && follow) frame(); } else render();
  }
  function meet(e) {
    const x = people.find(v => v.e === e); if (!x) return; show('who', e); unfollow();
    const z = Math.max(map.getZoom(), 15), o = innerWidth >= 700 ? 0 : ($('#sheet').offsetHeight - 70) / 2; map.flyTo(map.unproject(map.project(x.p, z).add([0, o]), z), z, { duration: 0.6 });
  }
  const crew = () => { const l = mode === 'fam' ? people.filter(x => !(P.on && x.e === P.emoji)) : []; return l.length ? `<p class="lab">Find someone</p><div class="crew">${l.map(x => `<button class="${stale(x.at) ? 'gray' : ''}" data-meet="${esc(x.e)}"><span class="face sm">${pic(x.e)}</span><span>${esc(x.n || 'No name')}<small>${seen(x.at)}</small></span></button>`).join('')}</div>` : ''; };
  const listed = p => { if (p.who) return `Seen ${seen(p.seen)}`; if (!p.h) return p.x ? p.x : p.src ? `Listed by ${p.src}. Check that it’s open` : 'Check that it’s open'; const t = paris(), out = (p.to && t.day > p.to) || t.m < R.mins(p.h[0]) || t.m > R.mins(p.h[1]); return `Listed hours ${p.h[0].replace(/^0/, '')} to ${p.h[1]}${out ? ', so likely closed now' : ''}`; };
  let placeC = null, placeK = null;
  function places1(t) { // nearest first
    if (!S) return []; reach(1, false); const k = nearAt + '|' + max; if (placeK !== k) { placeK = k; placeC = {}; }
    return placeC[t] ||= map0.places.filter(p => p.t === t).map(p => ({ p, w: placeWay(p) })).filter(x => x.w).sort((a, b) => (a.w.stuck - b.w.stuck) || (!!a.p.x - !!b.p.x) || a.w.minutes - b.w.minutes);
  }
  const placeBar = () => `<div class="pls">${[['food', 'Food'], ['wc', 'Toilets']].map(([t, n]) => { const f = places1(t).find(x => !x.p.own); return `<button data-pl="${t}"><i class="poi ${t} big">${ICON[t]}</i><span>${n}<small>${!S ? '…' : f ? f.w.on ? 'here' : Math.max(1, Math.round(f.w.minutes)) + ' min' : 'see list'}</small></span></button>`; }).join('')}</div>`;
  const colorBar = () => `<p class="lab">Nearest open trail${limit ? ` up to ${limit}%` : ''}</p><div class="cols">${Object.keys(CN).map(d => { const f = S && nearest1(d); return `<button class="c${d} ${f && !f.x ? 'none' : ''}" data-col="${d}" aria-label="Nearest open ${CN[d].toLowerCase()} trail">${CN[d]}<small>${!f ? '…' : !f.x ? 'none' : f.x.on || f.x.m < 40 ? 'here' : Math.max(1, Math.round(f.x.minutes)) + ' min'}</small></button>`; }).join('')}</div>`;
  const far1 = x => { const l = x.steps.filter(s => s.t === 'lift').map(s => s.n); const mn = `${Math.max(1, Math.round(x.minutes))} min`; if (!(me && me.place === 'slopes') && l[0] === map0.lifts[ours().i].n) return mn + (l[1] ? `, gondola, then ${l.slice(1).join(', then ')}` : ' up our gondola'); return mn + (l.length ? `, ride ${l.join(', then ')}` : `, ${m2(x.m)} away`); };
  function nearList() {
    const c = nearby(); if (!c) return '<h2>Getting the lift status…</h2>';
    const l = c.list.filter(x => !x.on);
    if (!l.length) return `<h2>No open trail in reach</h2><p>${c.why === 'steep' ? `Every open trail in reach is steeper than ${limit}%. Tap “Up to ${limit}%” on the map to change that.` : c.why === 'late' ? 'The lifts have stopped for the day.' : c.why === 'far' ? 'You’re away from the marked trails.' : 'Nothing listed as open can be reached from here.'}</p>`;
    return `<h2>${c.up ? 'Open trails nearest you' : 'Open trails nearest our gondola'}</h2><ul class="near">${l.slice(0, 6).map(x => `<li class="tap" data-to="${esc(x.key)}"><i class="dot ${x.d}"></i><div><strong>${esc(x.n)}</strong><span>${NAME[x.d].split(',')[0]}, ${esc(far1(x))}${exitOf(x.key) ? '. Drag lift back' : ''}</span></div><em>›</em></li>`).join('')}</ul>`;
  }
  let full = false;
  const stopBack = () => { routing = false; toVillage = false; homeKeep = null; plan = null; planFrom = null; G.route.clearLayers(); };
  // One step at a time, big enough to read with goggles on.
  function goCard(g) {
    const x = g.steps[0], C = d => CN[d] || 'Link', old = age() > 30 ? `Status is from ${when()}. Check the boards.` : '';
    const mn = Math.max(1, Math.round(g.minutes)), title = g.run ? g.x.loop ? `Loop back to ${g.lift.n}, ${mn} min` : `${g.x.n}, then on to ${g.lift.n}, ${mn} min` : g.back ? plan.village ? `To ${plan.village}, ${mn} min` : `${plan.shut ? 'Usual way back' : usual() ? 'Back to the gondola' : `Back to ${the()}`}, ${mn} min${plan.rush ? ' at best' : ''}` : g.on || g.at ? '' : `To ${g.x.place && g.x.place.who && g.x.gap ? 'the point nearest ' : ''}${g.x.n}, ${mn} min${g.x.place && g.x.place.who ? `, seen ${seen(g.x.place.seen)}` : ''}${me && me.place === 'slopes' ? '' : ' from the gondola base'}`;
    let dot, big, sub;
    if (g.run && !x) [dot, big, sub] = ['lift', `Ride ${g.lift.n}`, (i => i && i.to ? `Last ride ${i.to}` : LK[g.lift.t])(info(g.lift.k))];
    else if (!x && !g.back && g.x.place && g.x.place.who) [dot, big, sub] = ['here', g.x.gap ? 'You’re at the nearest point' : `You’re where ${g.x.n} was`, `Seen ${seen(g.x.place.seen)}`];
    else if (!x && !g.back && g.x.place) [dot, big, sub] = ['here', `You’re at ${g.x.n}`, listed(g.x.place)];
    else if (!x) [dot, big, sub] = g.back ? plan.village ? ['here', `You’re at ${plan.village}`, started() ? 'Where you started' : 'Get picked up here'] : ['gondola', 'Ride the gondola down', ''] : [g.x.d, g.on ? `You’re on ${g.x.n}` : `You’re at ${g.x.n}`, `${C(g.x.d)}, ${m2(g.x.L)} long`];
    else if (x.t === 'ride') [dot, big, sub] = ['lift', `Stay on ${x.n}`, 'Get off at the top'];
    else if (x.t === 'ski') [dot, big, sub] = [x.d, x.n ? `Ski ${x.n}` : 'Follow the link', `${C(x.d)}, ${m2(x.L)}${x.unlisted ? ', check the signs' : ''}`];
    else if (x.t === 'down') [dot, big, sub] = ['gondola', `Ride ${x.n} down`, x.to ? `Last ride ${x.to}` : 'Gondola'];
    else if (x.t === 'lift') [dot, big, sub] = ['lift', `Ride ${x.n}`, (x.to ? `Last ride ${x.to}` : LK[map0.lifts[x.l].t]) + (crowd(map0.lifts[x.l]) ? '. Very busy' : '')];
    else { const y = g.steps[1]; [dot, big, sub] = ['walk', 'Walk or glide', `${m2(x.L)} to ${y ? y.n || 'the next trail' : g.back ? 'the gondola' : g.run ? g.lift.n : g.x.n}`]; }
    let warn = '';
    if (g.back && plan.village) warn = [plan.closed && `The ${ours().n} gondola is listed as closed.`, x && !started() && 'Get picked up there.', dragIn(plan.steps) && `Includes a drag lift, ${dragIn(plan.steps).n}.`, plan.used > plan.asked && `Includes a ${['', 'green', 'blue', 'red', 'black'][plan.hardest]} trail.`, old].filter(Boolean).join(' ');
    else if (g.back) { const i = plan.goal >= 0 && info(map0.lifts[plan.goal].k), late = i && paris().m + plan.minutes > R.mins(i.to) - 15; warn = plan.shut ? SHUT(plan) : plan.rush ? RUSH(plan) : late ? `Go now, the last ride down is ${i.to}.` : dragIn(plan.steps) ? `Includes a drag lift, ${dragIn(plan.steps).n}. There’s no other open way.` : plan.goal === VER ? isOpen(GME) ? 'This goes to the Vercland gondola, beside yours.' : 'Your gondola is listed as closed. This goes to Vercland beside it.' : plan.used > plan.asked ? `Includes a ${['', 'green', 'blue', 'red', 'black'][plan.hardest]} trail. Nothing easier is open.` : old; }
    else if (g.run) { const h = harder({ d: g.x.d, steps: g.steps }); warn = h ? `The way includes a ${C(h.d).toLowerCase()} trail${h.n ? ', ' + h.n : ''}.` : old; }
    else if (g.x.place && g.x.place.who) warn = [...meetWarn(g.x).slice(0, 2), old].filter(Boolean).join(' ');
    else { const ex = g.x.place ? g.x.stuck && 'drag' : exitOf(g.x.key), h = !g.on && harder(g.x), dl = !g.on && dragIn(g.x.steps); warn = dl ? `Includes a drag lift, ${dl.n}. There’s no other open way.${h ? ` Also a ${C(h.d).toLowerCase()} trail.` : ''}` : h ? `The way includes a ${C(h.d).toLowerCase()} trail${h.n ? ', ' + h.n : ''}.` : ex ? '' : old; if (ex) warn = (ex === 'drag' ? g.x.place ? `The way back from ${g.x.n} needs a drag lift.` : `${g.x.n} ends at a drag lift. That’s the only way back.` : `The map finds no open way back from the end of ${g.x.n}.`) + (warn ? ' ' + warn : ''); }
    const sx = steepStep(g.steps, !g.back && g.x && g.x.n); if (sx && !(sx.n && warn.includes(sx.n))) warn += `${warn ? ' ' : ''}The way includes ${sx.n || 'a link'}, steeper than ${limit}%.`;
    const ch = x && x.t !== 'lift' && x.t !== 'down' && g.steps.slice(1).find(s => s.t === 'lift' || s.t === 'down'), next = ch ? { n: ch.n, to: ch.to, l: map0.lifts[ch.l] } : g.run && x ? { n: g.lift.n, l: g.lift, to: (info(g.lift.k) || {}).to } : g.back && x && plan.goal >= 0 ? { n: 'gondola down', to: (info(map0.lifts[plan.goal].k) || {}).to } : null;
    const nx = next && next.to ? `<p class="nx">Next lift: ${esc(next.n)}, last ride <b>${next.to}</b>${next.l && crowd(next.l) ? '. <b class="warnt">Very busy</b>' : ''}</p>` : '';
    const hr = !g.back && g.x && !g.x.place && g.x.ways && runOf(map0.ways[g.x.ways[0]]), ht = hr && hr.top - hr.bot > 3 ? `<p class="nx ht">${esc(g.x.n)}: ${M(hr.top)} down to ${M(hr.bot)}, ${limit && hr.L > 450 ? `steepest 300 m <b>${hr.far}%</b>` : hr.L > 250 ? `steepest <b>${hr.max}%</b>` : `slope <b>${hr.avg}%</b>`}</p>` : '';
    return `${title ? `<p class="gt">${esc(title)}</p>` : ''}<div class="step"><i class="dot ${dot}"></i><div><strong>${esc(big)}</strong><span>${esc(sub)}</span></div></div>${ht}${nx}${warn ? `<p class="${g.back && (plan.shut || plan.rush) ? 'bad' : 'warnt'} gw"><b>${esc(warn)}</b></p>` : ''}${g.back ? outBtn() : ''}`;
  }
  const runList = g => `<h2>To ${esc(g.lift.n)}</h2><ul>${stepList(g.steps)}<li><i class="dot lift"></i><div><strong>Ride ${esc(g.lift.n)}</strong></div></li></ul><div class="safe">Signs, closed ropes and ski patrol come first.</div>`;
  const goBar = g => `<div class="gb">${g.steps.length || g.back ? `<button data-full>${full ? 'Hide steps' : 'All steps'}</button>` : ''}${mode === 'view' ? '' : g.back ? '<button data-gpick>Other gondola</button>' : '<button data-gondola>To the gondola</button>'}<button data-end class="end">End</button></div>`;
  function openTo(p, a) { setTuck(false); if (routing) stopBack(); pickWas = null; placeT = null; panel = p; arg = a; pickT = null; full = false; run = null; runTo = null; drawTo(); render(); $('#body').scrollTop = 0; follow = true; buttons(); frame(true); }
  function drawTo() {
    if (routing) return; G.route.clearLayers(); if (!isTo() || !S) { names(); pois(); drawPeople(); return; }
    if (panel === 'to') pickT = (nearby()?.list || []).find(v => v.key === arg) || pickT;
    else if (colKey) { let f = colPick ? (reach(4, false).trails || []).find(v => v.key === colKey) : wayFor(colKey, colD); if (f) pickT = f; } // stays on the trail that was picked while they move
    if (panel === 'col' && placeT) pickT = placeT.gone ? null : placeWay(placeT) || (placeT.who && S ? null : pickT);
    const x = pickT;
    if (x && !x.place && me && me.place === 'slopes' && !(ride && ride.up)) {
      if (runTo == null && (x.on || x.m < 40)) runTo = onward(x) ?? -1;
      if (runTo != null && runTo >= 0) { const m = Math.max(max, R.RANK[x.d]); let q = null; for (let v = m; v <= 4 && !(q && q.ok); v++) q = R.simple(map0, net, { from: me.p, idx, goal: runTo, bottom: true, minutes: paris().m, ignoreHours: true, max: v, noDrag: true, keep: run && run.r.favor }); run = q && q.ok ? { i: runTo, r: q } : null; }
    }
    drawWay(); names(); pois(); drawPeople();
  }
  // At the top of a lift: the easiest open run back to its bottom.
  function loop() {
    if (!S || !me || me.place !== 'slopes' || ride || lastUp == null || R.dist(me.p, map0.lifts[lastUp].c.at(-1)) > 400) return null;
    const i = info(map0.lifts[lastUp].k), t = paris().m;
    for (let m = 1; m <= Math.max(2, max); m++) { const r = R.simple(map0, net, { from: me.p, idx, goal: lastUp, bottom: true, minutes: t, ignoreHours: true, max: m, noDrag: true }); if (r.ok) return i && i.to && t + r.minutes > R.mins(i.to) - 5 ? null : { i: lastUp, r }; }
    return null;
  }
  const loopBtn = () => { const l = loop(); return l ? `<button class="btn loop" data-loop>Loop back to ${esc(map0.lifts[l.i].n)}<small>${['', 'Green', 'Blue', 'Red', 'Black'][l.r.hardest] || 'Green'}, ${Math.max(1, Math.round(l.r.minutes))} min</small></button>` : ''; };
  $('#go').onclick = () => {
    if (mode === 'view') { follow = true; panel = null; render(); return frame(true); }
    if (routing) { stopBack(); panel = null; render(); names(); pois(); if (me && follow) frame(true); return; }
    if (isTo()) close(); routing = true; panel = null; follow = true; full = false;
    if (!me) { locate(true); render(); } else reroute(true);
    buttons();
  };

  // ---------- panels ----------
  let panel = null, arg = null;
  function show(p, a) { setTuck(false); if (p === 'share' && panel !== 'share') { draft.msg = p === panel ? draft.msg : draft.msg; draft.edit = false; draft.mine = false; draft.ask = ''; draft.twin = ''; draft.name = P.name; draft.pick = P.emoji; loadEmojis(); } if (panel === p && a === arg && a == null) return close(); panel = p; arg = a; render(); $('#body').scrollTop = 0; if (picked()) { if (!pickWas) pickWas = { follow }; follow = false; drawWay(); names(); buttons(); frame(true); } else if (pickWas) unpick(); }
  let pickWas = null; // whether the map was following before a trail was tapped
  function unpick() { const f = pickWas && pickWas.follow; pickWas = null; drawWay(); names(); if (f) follow = true; buttons(); if (f && me) frame(true); }
  map.on('click', () => { if (picked()) close(); });
  function close() { const was = panel; panel = null; if (pickWas) { render(); return unpick(); } const w = was === 'to' || was === 'col'; if (w) { drawTo(); pickT = null; colKey = null; placeT = null; run = null; runTo = null; } render(); if (w && me && follow) frame(true); }
  document.querySelectorAll('#bar [data-p]').forEach(b => b.onclick = () => show(b.dataset.p));
  const X = '<button class="x" data-x aria-label="Close">✕</button>';
  const TAG = { o: 'Open', c: 'Closed', p: 'Partly open', r: 'Reserved', s: 'Opening later', u: 'Not listed' };
  const tag = s => `<span class="tag ${s}">${TAG[s]}</span>`;
  const m2 = v => v < 950 ? `${Math.round(v / 50) * 50 || 50} m` : `${(v / 1000).toFixed(1)} km`;

  function liftLine(l) { const x = info(l.k), s = R.stateOf(l.k, idx), t = paris().m; if (!x) return ''; if (s === 'c') return 'Closed'; const h = x.to ? (t < R.mins(x.from) ? `Opens ${x.from}, last ride ${x.to}` : t > R.mins(x.to) ? `Closed for today (last ride was ${x.to})` : `Until ${x.to}`) : ''; return h + (x.msg && !CROWD.test(x.msg) ? (h ? '. ' : '') + note(x) : ''); }
  const NOTES = [[CROWD, 'The resort says it’s very busy'], [/r[ée]serv.*(luge)/i, 'For sledding only'], [/r[ée]serv.*esf/i, 'Reserved for the ski school'], [/r[ée]serv.*(ski ?club|entra)/i, 'Reserved for ski club training'], [/r[ée]serv.*comp/i, 'Reserved for races'], [/uniquement.*luge/i, 'For sledding only'], [/d[ée]chausser/i, 'You may have to take your skis off for a short stretch']];
  const note = x => { for (const [r, t] of NOTES) if (r.test(x.msg)) return t; return 'Resort note: ' + x.msg; };

  function busBox(t) {
    if (!busOK(t)) return '<p>These bus times ran from December 19 to January 22. Check the board at the stop.</p>';
    const all = buses(t), back = all.filter(b => b.dep >= t.m), up = all.filter(b => b.arr && b.dep + 7 >= t.m), last = all.at(-1);
    const row = (a, b) => `<li><i class="dot bus"></i><div><strong>${a}</strong><span>${b}</span></div></li>`;
    return `<h3>Back to the chalet, from the gondola base</h3><ul>${back.length ? back.slice(0, 3).map(b => row(hm(b.dep) + (b === last ? ', last bus' : ''), `Pont de Clévieux ${hm(b.dep + 7)}`)).join('') : row('No more buses today', `The last one left at ${hm(last.dep)}`)}</ul>${back.length > 3 ? `<p class="mute">Last bus today: ${hm(last.dep)}</p>` : ''}
      <h3>To the gondola, from Pont de Clévieux</h3><ul>${up.length ? up.slice(0, 3).map(b => row(hm(b.dep + 7), `Grand Massif Express ${hm(b.arr)}. Stay on past Vercland`)).join('') : row(`First bus tomorrow: ${hm(buses({ ...t, sat: false })[0].dep + 7)}`, 'Then every 15 to 30 minutes')}</ul>`;
  }
  function facts() {
    const t = paris(), g = info(map0.lifts[ours().i].k), last = busOK(t) ? hm(buses(t).at(-1).dep) : '?', v = latest();
    return `<div class="facts"><div>Last gondola<b>${!g ? '?' : g.state !== 'O' ? 'Closed' : t.m > R.mins(g.to) ? 'Done today' : g.to}</b></div>${usual() ? `<div>Last bus<b>${last}</b></div>` : ''}${v ? `<div>Head back by<b class="${v <= t.m ? 'bad' : ''}">${v <= t.m ? 'Now' : hm(v)}</b></div>` : ''}</div>`;
  }
  const stepList = steps => steps.map(s => {
    if (s.t === 'ski') { const x = info(map0.ways[s.w].k), n = x && x.msg ? '. ' + note(x) : ''; return `<li><i class="dot ${s.d}"></i><div><strong>${s.n ? 'Ski ' + esc(s.n) : 'Follow the short link'}</strong><span>${NAME[s.d].split(',')[0]}, ${m2(s.L)}${steepStep([s]) ? `. Steeper than ${limit}%` : ''}${s.unlisted ? '. No status for this bit, so check the signs' : ''}${esc(n)}</span></div></li>`; }
    if (s.t === 'lift') return `<li><i class="dot lift"></i><div><strong>Ride ${esc(s.n)}</strong><span>${LK[map0.lifts[s.l].t]}${s.to ? `, last ride ${s.to}` : ''}${crowd(map0.lifts[s.l]) ? '. <b class="warnt">Very busy</b>' : ''}</span></div></li>`;
    if (s.t === 'down') return `<li><i class="dot gondola"></i><div><strong>Ride ${esc(s.n)} down</strong><span>Gondola${s.to ? `, last ride ${s.to}` : ''}</span></div></li>`;
    return `<li><i class="dot walk"></i><div><strong>Walk or glide ${m2(s.L)}</strong></div></li>`;
  }).join('');

  const DEG = p => Math.round(Math.atan(p / 100) * 180 / Math.PI);
  // Top, bottom and steepness of a trail, with its side view. The darker stretch is the steepest 100 m.
  function slope(w) {
    const r = runOf(w); if (!r || r.top - r.bot < 4) return '';
    const X1 = 344, Y0 = 20, Y1 = 92, lo = Math.min(...r.z), hi = Math.max(...r.z), sp = Math.max(hi - lo, r.L * 0.12, 40), px = i => +(4 + (X1 - 8) * Math.min(1, i * r.s / r.L)).toFixed(1), py = z => +(Y1 - (z - lo) / sp * (Y1 - Y0)).toFixed(1), at = d => { const i = Math.min(r.z.length - 2, Math.floor(d / r.s)), a = i * r.s, b = Math.min(r.L, (i + 1) * r.s); return r.z[i] + (r.z[i + 1] - r.z[i]) * Math.min(1, (d - a) / (b - a || 1)); }, C = COL[w.d];
    const P = r.z.map((z, i) => `${px(i)} ${py(z)}`), xd = d => +(4 + (X1 - 8) * d / r.L).toFixed(1), cut = [r.a, ...r.z.map((_, i) => i * r.s).filter(d => d > r.a && d < r.b), r.b].map(d => `${xd(d)} ${py(at(d))}`), mid = (r.a + r.b) / 2, tx = Math.max(52, Math.min(X1 - 52, xd(mid)));
    const all = map0.ways.filter(v => v.r === w.r).reduce((a, v) => a + v.L, 0), steep = r.L > 250 && r.max > r.avg + 3;
    return `<div class="facts hts"><div>Top<b>${M(r.top)}</b></div><div>Bottom<b>${M(r.bot)}</b></div><div>Drop<b>${M(r.top - r.bot)}</b></div></div><div class="facts hts"><div>Average slope<b>${r.avg}% <small>${DEG(r.avg)}°</small></b></div>${r.L > 450 && r.far !== undefined ? `<div>Steepest 300 m<b>${r.far}% <small>${DEG(r.far)}°</small></b></div>` : ''}${steep ? `<div>Steepest 100 m<b>${r.max}% <small>${DEG(r.max)}°</small></b></div>` : ''}</div>
      <svg class="prof" data-prof="${w.r}" viewBox="0 0 ${X1} 112" role="img" aria-label="Side view: from ${M(r.top)} down to ${M(r.bot)} over ${m2(r.L)}"><path d="M${P.join('L')}L${X1 - 4} ${Y1 + 2}L4 ${Y1 + 2}Z" fill="${C}" fill-opacity=".12"/>${steep ? `<path d="M${cut.join('L')}L${xd(r.b)} ${Y1 + 2}L${xd(r.a)} ${Y1 + 2}Z" fill="#0f2747" fill-opacity=".22"/>` : ''}<path d="M${P.join('L')}" fill="none" stroke="${C}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${steep ? `<path d="M${cut.join('L')}" fill="none" stroke="#0f2747" stroke-width="4.5" stroke-linecap="round"/><text x="${tx}" y="${Math.max(12, py(at(r.a)) - 9)}" text-anchor="middle" class="st">steepest</text>` : ''}<path d="M4 ${Y1 + 2}H${X1 - 4}" stroke="#c9d2df"/><text x="4" y="109">start</text><text x="${X1 - 4}" y="109" text-anchor="end">${m2(r.L)}</text><g class="cur" hidden><path d="M0 ${Y0 - 6}V${Y1 + 2}" stroke="#5a6880"/><circle r="6" fill="#fff" stroke="#0f2747" stroke-width="4"/></g></svg><p class="mute read">${all > r.L * 1.35 ? 'This is its longest branch. ' : ''}Slide along the line to see the height, and the spot on the map.</p>`;
  }
  // The same line the side view was measured along (see line() in ski/build-heights.mjs): the shortest way through the trail's pieces, top to bottom.
  const dist2 = (a, c) => Math.hypot((a[1] - c[1]) * 111320 * Math.cos(46.04 * Math.PI / 180), (a[0] - c[0]) * 110570);
  function runLine(k) {
    const r = map0.runs[k]; if (r._c) return r._c;
    const ws = map0.ways.filter(w => w.r === k), P = [], E = [], id = ws.map(w => w.c.map(p => { P.push(p); E.push([]); return P.length - 1; }));
    const near = (c, q) => { let b = 0, m = Infinity; ws[c].c.forEach((p, i) => { const d = dist2(p, q); if (d < m) { m = d; b = i; } }); return [id[c][b], m]; };
    ws.forEach((w, a) => { for (let i = 1; i < id[a].length; i++) E[id[a][i - 1]].push([id[a][i], dist2(w.c[i - 1], w.c[i])]); });
    ws.forEach((w, a) => ws.forEach((_, c) => { if (a === c) return; const e = near(c, w.c.at(-1)), s = near(c, w.c[0]); if (e[1] < 60) E[id[a].at(-1)].push(e); if (s[1] < 60) E[s[0]].push([id[a][0], s[1]]); }));
    const ends = p => id.flatMap(x => [x[0], x.at(-1)]).filter(i => dist2(P[i], p) < 3); let best = null;
    for (const up of [false, true]) for (const s of ends(up ? r.Bo : r.T)) { // some paths are drawn uphill
      const d = new Array(P.length).fill(Infinity), from = [], q = new Set([s]); d[s] = 0;
      while (q.size) { let u = -1; for (const x of q) if (u < 0 || d[x] < d[u]) u = x; q.delete(u); for (const [t, L] of E[u]) if (d[u] + L < d[t]) { d[t] = d[u] + L; from[t] = u; q.add(t); } }
      for (const e of ends(up ? r.T : r.Bo)) if (d[e] < Infinity && e !== s && (!best || Math.abs(d[e] - r.L) < Math.abs(best.L - r.L))) { const c = []; for (let x = e; x !== undefined; x = from[x]) c.push(P[x]); best = { L: d[e], c: up ? c : c.reverse() }; }
    }
    return r._c = best ? best.c : [r.T, r.Bo];
  }
  function spotAt(k, f) { // f: 0 at the start of the trail, 1 at its end
    const c = runLine(k), g = c.slice(1).map((p, i) => dist2(c[i], p)); let d = f * g.reduce((a, x) => a + x, 0), i = 0;
    while (i < g.length - 1 && d > g[i]) d -= g[i++];
    const t = Math.min(1, d / (g[i] || 1)); return [c[i][0] + (c[i + 1][0] - c[i][0]) * t, c[i][1] + (c[i + 1][1] - c[i][1]) * t];
  }
  // The spot under the finger, shown on the trail itself. It stays until the trail is closed.
  let mark = null, spotPan = 0;
  function showSpot(p) {
    if (!mark) mark = L.marker(p, { interactive: false, keyboard: false, zIndexOffset: 1200, icon: L.divIcon({ className: '', iconSize: [0, 0], html: '<div class="spot"></div>' }) }).addTo(map); else mark.setLatLng(p);
    // If the map was moved away, or the panel covers this part, bring the spot back into view.
    if (Date.now() - lastFit < 900 || Date.now() - spotPan < 300) return;
    const q = map.latLngToContainerPoint(p), s = map.getSize(), low = s.y - (innerWidth >= 700 ? 0 : $('#sheet').offsetHeight), left = innerWidth >= 700 ? 410 : 0;
    if (q.x > left + 20 && q.x < s.x - 20 && q.y > 70 && q.y < low - 20) return;
    unfollow(); spotPan = Date.now();
    const z = Math.max(map.getZoom(), 12.5); // a very long trail starts so far out that the map's edge would stop the move
    map.setView(map.unproject(map.project(p, z).add([-left / 2, (s.y - 70 - low) / 2]), z), z, { animate: true, duration: 0.25 });
  }
  const dropSpot = () => { if (mark && !document.querySelector('#body .prof .cur:not([hidden])')) { mark.remove(); mark = null; } };
  // Slide a finger along the side view: the height and slope right there.
  function probe(e) {
    const v = e.target.closest && e.target.closest('.prof'); if (!v || (e.type === 'pointermove' && e.pointerType === 'mouse' && false)) return;
    const r = map0.runs[+v.dataset.prof], b = v.getBoundingClientRect(), x = Math.max(4, Math.min(340, (e.clientX - b.left) / b.width * 344)), d = (x - 4) / 336 * r.L, i = Math.min(r.z.length - 2, Math.floor(d / r.s)), w = Math.min(r.L, (i + 1) * r.s) - i * r.s || 1, z = r.z[i] + (r.z[i + 1] - r.z[i]) * Math.min(1, (d - i * r.s) / w), lo = Math.min(...r.z), sp = Math.max(Math.max(...r.z) - lo, r.L * 0.12, 40);
    const j = Math.max(0, i - 1), k = Math.min(r.z.length - 1, i + 2), g = Math.round((r.z[j] - r.z[k]) / (Math.min(r.L, k * r.s) - j * r.s) * 100), c = v.querySelector('.cur'); c.removeAttribute('hidden'); c.setAttribute('transform', `translate(${x.toFixed(1)} 0)`); c.querySelector('circle').setAttribute('cy', (92 - (z - lo) / sp * 72).toFixed(1));
    const t = v.nextElementSibling; if (t && t.classList.contains('read')) t.textContent = `${M(z)}, ${g > 1 ? `${g}% down` : g < -1 ? `${-g}% up` : 'flat'}, ${d < 950 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1) + ' km'} from the start`;
    showSpot(spotAt(+v.dataset.prof, d / r.L));
  }
  for (const n of ['pointerdown', 'pointermove']) $('#body').addEventListener(n, probe);
  const gBtn = () => { const o = ours(), g = info(map0.lifts[o.i].k); return `<button class="gsel" data-gpick><span>Our gondola today<b>${esc(o.n)}${g ? g.state !== 'O' ? ', closed' : `, last ride ${g.to}` : ''}</b></span><em>Change</em></button>`; };
  const askBox = () => { const g = askAt(); return g ? `<div class="ask"><b>Starting at ${esc(g.n)} today?</b><p>Then the way back leads to this gondola.</p><div><button data-gset="${g.id}">Yes, back here</button><button data-gset="sam">No</button></div></div>` : ''; };
  const HTML = {
    gond() { // the three gondolas, with their last ride and how far each one is from here
      const t = paris();
      return X + `<h2>Which gondola today?</h2><p class="mute">The way back and the closing warning go by this one. It’s for this phone, until midnight.</p><ul class="near">${GDS.map(x => {
        const g = info(map0.lifts[x.i].k), open = isOpen(x.i); let far = '';
        if (open && me && me.place === 'slopes' && !night(t)) { via = x.i; try { const p = wayHome1(t.m); far = p.ok ? `. About ${Math.max(1, Math.round(p.minutes))} min from here` : p.why === 'late' ? '. Too far to make the last ride' : p.why === 'none' ? '. No open way there from here' : ''; } finally { via = null; } }
        return `<li class="tap ${x === ours() ? 'sel' : ''}" data-gset="${x.id}"><i class="dot gondola"></i><div><strong>${esc(x.n)}</strong><span>${esc(map0.lifts[x.i].n)}${!g ? '' : open ? `, last ride ${g.to}` : ', closed'}${far}</span></div><em>${x === ours() ? '✓' : '›'}</em></li>`; }).join('')}</ul>`;
    },
    home() {
      if (mode === 'view') return people.length ? `<h2>On the mountain</h2>${peopleList()}` : `<h2>${peopleOK === false ? 'No connection' : peopleOK == null ? 'Looking for everyone…' : 'Nobody is sharing right now'}</h2><p>${peopleOK === false ? 'It keeps trying by itself.' : 'Each person shows up here after opening the map and sharing. You see where they last had it open.'}</p>`;
      if (!me) return `${ownBar()}${gBtn()}${colorBar()}${placeBar()}${crew()}${nearList()}${facts()}<p class="mute">${denied ? 'Location is off, so the list starts at our gondola.' : 'Tap “Where am I?” to list the trails nearest you.'}</p>`;
      if (me.place === 'away') return `${gBtn()}${colorBar()}${placeBar()}${crew()}${nearList()}<p class="mute">You’re outside the ski area, so the map shows all of it.</p>`;
      const n = me.near; let where = '';
      if (me.place === 'valley') where = `You’re in the valley, ${m2(R.dist(me.p, baseOf(ours())))} from ${esc(the())} base.`;
      else if (n && n.d < 40 + me.acc / 2) { const w = (n.kind === 'way' ? map0.ways : map0.lifts)[n.i]; where = w.n ? `You’re ${n.kind === 'way' ? 'on' : 'at'} ${esc(w.n)}${n.kind === 'way' ? ` <span class="mute">(${NAME[w.d].split(',')[0].toLowerCase()})</span>${n.z ? `, at ${M(n.z)}` : ''}` : ''}` : ''; }
      return `${ownBar()}${askBox()}${where ? `<p class="here">${where}</p>` : ''}${CP.on ? '' : '<p class="mute tip">Tap your icon to see which way you face.</p>'}${loopBtn()}${askAt() ? '' : gBtn()}${colorBar()}${placeBar()}${crew()}${nearList()}${facts()}`;
    },
    share() {
      const err = draft.msg ? `<p class="warnt"><b>${esc(draft.msg)}</b></p>` : '';
      const tw = P.on && !draft.edit && twinOf(P.name);
      if (tw) return X + `<h2>${esc(tw.n)} is on the map twice</h2><p>You are ${pic(P.emoji)}. There is also ${pic(tw.e)} ${esc(tw.n)}, seen ${seen(tw.at)}. Is that you too?</p>${err}<button class="btn" data-merge="${esc(tw.e)}" ${draft.wait ? 'disabled' : ''}>${draft.wait ? 'One moment…' : `Yes, keep only ${pic(P.emoji)}`}</button><button class="btn soft" data-other>No, that’s someone else</button>`;
      if (P.on && !draft.edit) return X + `<h2>${pic(P.emoji)} You’re sharing as ${esc(P.name)}</h2><p>${!me ? 'Waiting for your location.' : !inArea() ? 'You’re outside the ski area, so nothing is sent.' : P.bad ? 'No signal, so your last spot hasn’t gone out yet. It keeps trying.' : P.ok ? 'Your family’s private map shows you now.' : 'Sending your spot…'}</p>${err}<button class="btn" data-edit>Change emoji or name</button><button class="btn soft" data-stop>Stop sharing</button><p class="mute">On another phone, type the same name and say yes when it asks if that’s you.</p><p class="mute">Open the map the same way each time. Safari, a private tab and a Home Screen icon don’t remember you for each other.</p><p class="mute">It sends only while this map is open on your screen, in the ski area. Everyone’s spots clear at midnight.</p>`;
      return X + `<h2>${P.on ? 'Change emoji or name' : 'Let your family see you'}</h2><p class="mute">${viewers ? esc(viewers) + ', and everyone' : 'Everyone'} with the family’s private links can see you, and only where you last had this map open.</p>${form()}<p class="warnt" id="fmsg" hidden></p><button class="btn" data-start></button>`;
    },
    loc() { return X + `<h2>Turn on location</h2><p>Your phone isn’t sharing its location with this page.</p><ul><li><div><strong>1. Open Settings, then Privacy & Security, then Location Services</strong></div></li><li><div><strong>2. Tap Safari Websites and pick “While Using the App”</strong></div></li><li><div><strong>3. Come back here and tap “Where am I?”</strong></div></li></ul><p class="mute">${P.on ? 'It goes only to your family’s private map.' : 'Your location stays on this phone.'}</p>`; },
    route() {
      if (!me) return `<h2>Finding you…</h2><p>Allow location when your phone asks.</p>`;
      if (!plan) return '<h2>Working out the way back…</h2>';
      const t = paris(), g = plan.goal >= 0 && info(map0.lifts[plan.goal].k), ver = plan.goal === VER, old = age() > 30, seg = `<div class="seg" role="group" aria-label="Hardest trail">${[[1, 'V', 'Green'], [2, 'B', 'Blue'], [3, 'R', 'Red'], [4, 'N', 'Black']].map(([v, c, n]) => `<button data-max="${v}" class="${max === v ? 'sel' : ''}"><i class="dot ${c}"></i>${n}</button>`).join('')}</div><p class="mute">Hardest trail you’ll ski</p>`;
      const safe = `<div class="safe">Signs, closed ropes and ski patrol come first. In an emergency call <a href="tel:112">112</a>.</div>`;
      if (!plan.ok) {
        if (plan.why === 'valley' && toVillage) return `<h2>Stay on to the bottom</h2>${started() ? '' : '<p>Get picked up there.</p>'}`;
        if (plan.why === 'valley') return `<h2>You’re already down</h2><p>${usual() ? 'The gondola base' : `The ${esc(ours().n)} gondola base`} is ${m2(R.dist(me.p, baseOf(ours())))} away in a straight line.</p>${usual() ? busBox(t) : ''}${gBtn()}`;
        if (plan.why === 'away') return `<h2>You’re outside the ski area</h2><p>Directions start once you’re on the slopes.</p>`;
        const head = plan.why === 'gondola' ? usual() ? 'The gondolas down are listed as closed' : `The ${esc(ours().n)} gondola is listed as closed` : plan.why === 'nostatus' ? 'No lift status yet' : plan.why === 'late' ? 'The lifts you need close too soon' : plan.why === 'far' ? 'You’re away from the marked trails' : 'No open way back found';
        const txt = plan.why === 'gondola' ? !usual() ? 'No other open way down was found from here. Pick another gondola, or ask lift staff or ski patrol.' : 'The resort lists both the Grand Massif Express and Vercland as closed. Ask lift staff or ski patrol how to get down.' : plan.why === 'nostatus' ? 'Directions need the resort’s status, and this phone hasn’t reached it. It keeps trying.' : plan.why === 'late' ? 'By this map, you can’t reach your gondola on lifts before they stop. Ask lift staff or ski patrol now, or ski down to the nearest village and take a taxi.' : plan.why === 'far' ? 'Go back to a marked trail if it’s safe, and this will try again.' : 'No route using only open lifts and trails reaches your gondola from here. Ask lift staff or ski patrol for the way.';
        return `<h2 class="bad">${head}</h2><p>${txt}</p>${outBtn()}${gBtn()}${seg}${safe}`;
      }
      if (plan.village) return `<h2>To ${esc(plan.village)}, about ${Math.max(5, Math.round(plan.minutes / 5) * 5)} min</h2>${plan.closed ? `<p class="warnt"><b>The ${esc(ours().n)} gondola is listed as closed.</b></p>` : ''}<ul>${stepList(plan.steps)}<li><i class="dot" style="background:#c316c9"></i><div><strong>${started() ? `${esc(plan.village)}, where you started` : `Get picked up at ${esc(plan.village)}`}</strong></div></li></ul>${outBtn()}${gBtn()}${safe}<p class="mute">Times are estimates, with 4 minutes in line at each lift.</p>`;
      const arrive = t.m + plan.minutes, gTo = g && R.mins(g.to), HARD = ['', 'green', 'blue', 'red', 'black'][Math.min(4, plan.hardest)] || 'green';
      const li = stepList(plan.steps);
      const nb = busOK(t) && buses(t).find(b => b.dep >= arrive + 18);
      return `<h2>About ${Math.max(5, Math.round(plan.minutes / 5) * 5)} min to ${esc(the())}</h2>${plan.shut || plan.rush ? `<p class="bad"><b>${esc(plan.shut ? SHUT(plan) : RUSH(plan))}</b></p>` : ''}${ver ? `<p class="warnt"><b>${isOpen(GME) ? 'This goes to the Vercland gondola, beside yours.' : 'Your gondola is listed as closed, so this goes to the Vercland gondola beside it.'}</b></p>` : ''}<p>Hardest trail: ${HARD}. ${plan.shut ? '' : gTo && arrive > gTo - 15 ? `<b class="bad">Go now, the last ride down is ${g.to}.</b>` : `You’d get there around ${hm(Math.round(arrive / 5) * 5)}.`}</p>
        ${plan.used > plan.asked ? `<p class="warnt"><b>Nothing open stays on ${['', 'green', 'blue', 'red'][plan.asked]} or easier, so this way includes a harder trail.</b></p>` : ''}${old ? `<p class="warnt"><b>Based on status from ${when()}. Check the boards.</b></p>` : ''}
        <ul>${li}<li><i class="dot gondola"></i><div><strong>Ride the gondola down</strong><span>${esc(map0.lifts[plan.goal].n)}, last ride ${g ? g.to : '?'}</span></div></li>${!usual() ? '' : `<li><i class="dot bus"></i><div><strong>${nb ? `Bus home at ${hm(nb.dep)}` : 'No bus after that today'}</strong><span>${ver ? 'From the gondola base. The Blue Line also stops at Vercland' : nb ? `Blue Line, Pont de Clévieux ${hm(nb.dep + 7)}` : 'You’d walk or call a taxi'}</span></div></li>`}</ul>${gBtn()}${seg}${safe}<p class="mute">Times are estimates, with 4 minutes in line at each lift.</p>`;
    },
    open() {
      if (!S) return X + '<h2>No status yet</h2><p>This phone hasn’t reached the resort’s status. It tries again by itself when there’s signal.</p>';
      const near = ['SAMOENS', 'MORILLON', 'LES CARROZ', 'FLAINE', 'SIXT'], NM = { SAMOENS: 'Samoëns, our side', MORILLON: 'Morillon', 'LES CARROZ': 'Les Carroz', FLAINE: 'Flaine', SIXT: 'Sixt' };
      const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), ok = x => x.state === 'O';
      const T = S.trails.filter(x => /^A-/.test(x.type)), ways = new Map(), lf = new Map();
      map0.ways.forEach((w, i) => w.k.forEach(k => { if (!ways.has(k) || map0.ways[ways.get(k)].L < w.L) ways.set(k, i); })); map0.lifts.forEach((l, i) => l.k.forEach(k => lf.set(k, i)));
      const nice = s => s.replace(/^(TC|TSD|TS|TK) (DES |DE |DU )?/, '').replace(/\.$/, '').toLowerCase().replace(/(^|[\s'-])\S/g, c => c.toUpperCase());
      return X + `<h2>${T.filter(ok).length} of ${T.length} trails open</h2><p class="mute">${S.lifts.filter(ok).length} of ${S.lifts.length} lifts. Checked ${ago(age())} from the resort. Tap one to see it on the map.</p>${limit ? `<p class="warnt"><b>Trails steeper than ${limit}% are left out of this list.</b></p>` : ''}` + near.map(a => {
        const l = S.lifts.filter(x => plain(x.sector).startsWith(a) && x.type !== 'TR'), t = T.filter(x => plain(x.sector).startsWith(a)); const ord = { V: 1, B: 2, R: 3, N: 4 };
        t.sort((x, y) => ord[x.type.at(-1)] - ord[y.type.at(-1)]);
        const st = x => R.stateOf([R.keyOf(x)], idx);
        return `<h3>${NM[a]}: ${t.filter(ok).length} of ${t.length} trails</h3><ul>${l.map(x => { const i = lf.get(R.keyOf(x)); return `<li class="${i != null ? 'tap' : ''}" ${i != null ? `data-l="${i}"` : ''}><i class="dot lift ${ok(x) ? '' : 'off'}"></i><div><strong>${esc(i != null ? map0.lifts[i].n : nice(x.name))}</strong><span>${ok(x) && x.to ? 'Lift, until ' + x.to : 'Lift'}${i != null && crowd(map0.lifts[i]) ? '. <b class="warnt">Very busy</b>' : ''}</span></div>${tag(st(x))}</li>`; }).join('')}${t.map(x => { const i = ways.get(R.keyOf(x)); if (i != null && tooSteep(map0.ways[i])) return ''; return `<li class="${i != null ? 'tap' : ''}" ${i != null ? `data-w="${i}"` : ''}><i class="dot ${x.type.at(-1)} ${ok(x) ? '' : 'off'}"></i><div><strong>${esc(nice(x.name))}</strong>${x.msg ? `<span>${esc(note(x))}</span>` : ''}</div>${tag(st(x))}</li>`; }).join('')}</ul>`;
      }).join('');
    },
    steep() {
      const seenR = new Set(), n = { V: 0, B: 0, R: 0, N: 0 }; let more = 0;
      for (const w of map0.ways) { if (!w.n || !w.k.length || w.r === undefined || !(w.d in n) || seenR.has(w.r) || !/[op]/.test(wState(w))) continue; seenR.add(w.r); tooSteep(w) ? more++ : n[w.d]++; }
      const d = map0.runs[(map0.ways.find(w => w.n === 'Dahu') || {}).r];
      return X + `<h2>How steep is OK?</h2><div class="seg" role="group" aria-label="Steepest trail to show">${[0, ...LIMITS].map(v => `<button data-steep="${v}" class="${limit === v ? 'sel' : ''}" aria-pressed="${limit === v}">${v ? `Up to ${v}%` : 'All'}</button>`).join('')}</div>
        <div class="cnt">${Object.keys(n).map(k => `<span><i class="dot ${k}"></i><b>${n[k]}</b> ${CN[k].toLowerCase()}</span>`).join('')}</div><p>${!S ? 'Waiting for the resort’s status.' : limit ? `Open trails that fit. The ${more} steeper ones are faded on the map.` : 'Open trails. Pick a limit to fade the steeper ones.'}</p>
        <p class="mute">It goes by the steepest 300 m of each trail, so a short dip can be steeper.${d ? ` Dahu counts as ${d.far}%, with one 100 m dip of ${d.max}%.` : ''}</p>
        <p class="mute">This is an estimate from the ground’s height, not a promise. Ice and bumps don’t count. Directions can still use a steeper trail, and they tell you when they do.</p>`;
    },
    bus() { return X + `<h2>Blue Line buses</h2><p class="mute">Free. Our stop is Pont de Clévieux, and Les Beules is 2 minutes earlier on the way home.</p>${busBox(paris())}<a class="btn soft" href="https://maps.apple.com/?daddr=${ST.pont}&dirflg=w" target="_blank" rel="noopener">Walk to Pont de Clévieux</a><p class="mute">From the posted timetable, good until January 22.</p>`; },
    info() {
      const SKY = { 'Soleil': 'Sunny', 'Très nuageux, courtes éclaircies': 'Mostly cloudy', 'Nuageux': 'Cloudy', 'Couvert': 'Overcast', 'Neige': 'Snow', 'Averses de neige': 'Snow showers', 'Pluie': 'Rain', 'Brouillard': 'Fog' };
      const w = S && S.weather.filter(x => /^(TETE DES SAIX|PLATEAU DES SAIX)/.test(x.place)), f = c => `${c}°C (${Math.round(c * 9 / 5 + 32)}°F)`;
      return X + `<h2>Good to know</h2>${w && w.length ? `<h3>Weather from the resort</h3><ul>${w.map(x => `<li><div><strong>${/^TETE/.test(x.place) ? 'Top of Tête des Saix, 2,120 m' : 'Top of the gondola, 1,600 m'}</strong><span>${[x.temp[0] != null ? `${f(x.temp[0])} morning, ${f(x.temp[1])} afternoon` : '', SKY[x.sky[1]] || '', x.wind ? `wind ${x.wind} km/h` : '', x.snow ? `${x.snow} cm of snow` : ''].filter(Boolean).join(', ')}</span></div></li>`).join('')}</ul>${w[0].risk ? `<p>Avalanche risk: <b>${w[0].risk} of 5</b>. Stay on open trails.</p>` : ''}` : ''}
      <h3>On the map</h3><ul>${['V', 'B', 'R', 'N'].map(d => `<li><i class="dot ${d}"></i><div><strong>${NAME[d]}</strong></div></li>`).join('')}<li><i class="dot lift"></i><div><strong>Open lift</strong></div></li><li><i class="dot"></i><div><strong>Gray and dotted: closed</strong><span>Dashed color: partly open or reserved. Thin dotted color: a link the resort gives no status for</span></div></li><li><i class="dot way"></i><div><strong>Arrowheads: which way it goes</strong><span>Two back to back: it goes both ways</span></div></li></ul>
      <div class="safe">Signs, closed ropes and ski patrol come first. In an emergency call <a href="tel:112">112</a>.</div>
      ${mode === 'view' ? '' : `<button class="btn" data-share>Send this map to someone</button><p class="mute">${mode === 'fam' ? 'The link is the private family one: it shows the chalet and who’s sharing. Send it only to people skiing with you.' : home ? 'The link you share includes the chalet’s position, so send it only to family.' : 'This map doesn’t know the chalet yet.'}</p>`}
      ${me && mode !== 'view' && !live() ? '<button class="btn soft" data-cone>Show which way I’m facing</button>' : ''}
      ${me && inArea() ? `<button class="btn soft" data-home>${home ? 'Move the chalet to where I am' : 'Put the chalet where I am'}</button>` : ''}
      <p class="mute">${mode === 'view' ? 'You see where each person last had the map open, and spots clear at midnight.' : mode === 'fam' ? 'Your location stays on this phone unless you tap Share.' : 'Each phone shows only its own location, and it stays on that phone.'} The map keeps working without signal after you’ve opened it once, with the last status it got.</p>
      <p class="mute">Status: <a href="https://bulletin.lumiplan.pro/displayAll.php?lang=fr&region=alpes&pays=france&station=grand-massif" target="_blank" rel="noopener">resort bulletin</a>. Trails and lifts © OpenStreetMap contributors. Background and heights © IGN. Slopes are worked out from the ground’s height, so take them as a guide. Not an official resort map.</p>`;
    },
    who(e) {
      const x = people.find(v => v.e === e); if (!x) return X + '<h2>No longer sharing</h2><p>Their last spot is gone from the map.</p>';
      const p = target(x), n = esc(p.n), up = me && me.place === 'slopes', w = p.s.p ? personWay(p) : null, C = w && (['', 'V', 'B', 'R', 'N'][Math.min(4, w.hardest)] || 'V');
      const head = X + `<h2 class="wh ${stale(x.at) ? 'gray' : ''}"><span class="face">${pic(x.e)}</span>${esc(x.n || 'No name')}</h2><p>Last seen <b>${seen(x.at)}</b>, ${p.s.at === 'lift' ? `riding ${esc(p.s.n)}` : p.s.at === 'valley' ? GDS.some(g => R.dist(x.p, baseOf(g)) < 200) ? whereIs(x.p) : 'down in the valley' : esc(whereIs(x.p))}.</p>`, old = stale(x.at) ? `<p class="warnt"><b>That spot is old, so ${n} may have moved. Call first.</b></p>` : '';
      if (p.s.at === 'valley') return head + old + (up && !usual() && p.s.g !== ours() ? `<p>Your gondola today, ${esc(ours().n)}, goes down somewhere else.</p>${gBtn()}` : up ? `<p>The gondola takes you down there.</p><button class="btn" data-gondola>Back to the gondola</button>` : `<p>${me ? `That’s ${m2(R.dist(me.p, x.p))} from you in a straight line.` : ''}</p>`);
      if (!w) return head + old + `<p><b>${!S ? 'Directions need the resort’s status, and this phone hasn’t reached it yet.' : reach(4, true).why === 'far' ? 'You’re away from the marked trails, so there’s no way to show yet.' : 'No open lifts and trails lead there right now.'}</b></p>`;
      if (w.on) return head + old + (w.gap ? `<p><b>You’re at the nearest open point, ${m2(w.gap)} away. Don’t leave the open trails.</b></p>` : '<p><b>You’re at that spot now.</b></p>');
      if (!me) return head + old + `<button class="btn big" data-take="${esc(x.e)}">Take me to ${n}</button><p class="mute">Allow location when your phone asks, so the way starts where you are.</p>`;
      const ski = w.steps.some(s => s.t === 'ski');
      return head + meetWarn(w).map(t => `<p class="warnt"><b>${esc(t)}</b></p>`).join('') + `${p.s.at === 'lift' ? `<p>This goes to the top of ${esc(p.s.n)}.</p>` : ''}<button class="btn big" data-take="${esc(x.e)}">${w.gap ? 'Take me to the nearest point' : `Take me to ${n}`}, ${Math.max(1, Math.round(w.minutes))} min</button><p>${ski ? `<i class="dot ${C}"></i> Hardest trail on the way: <b>${CN[C].toLowerCase()}</b>` : 'No skiing on the way'}${up ? '' : '. Starts at the gondola base'}</p>`;
    },
    col() {
      if (pickT && pickT.place && pickT.place.who) return `<h2>To ${esc(pickT.n)}</h2><p>Goes to where ${esc(pickT.n)} was ${seen(pickT.place.seen)}. It moves along when their spot does.</p><ul>${stepList(pickT.steps)}<li><i class="dot" style="background:#c316c9"></i><div><strong>${esc(pinName(pickT))}</strong></div></li></ul><div class="safe">Signs, closed ropes and ski patrol come first.</div>`;
      if (placeT && placeT.who) return X + (placeT.gone ? `<h2>${esc(placeT.n)} stopped sharing</h2><p>The last spot is gone from the map.</p>` : placeT.s.at === 'valley' ? `<h2>${esc(placeT.n)} is down in the valley</h2>${usual() || placeT.s.g === ours() ? '<button class="btn" data-gondola>Back to the gondola</button>' : gBtn()}` : `<h2>No open way to ${esc(placeT.n)} right now</h2><p>No open lifts and trails lead to that spot from here.</p>`);
      if (pickT && pickT.place) return `<h2>${esc(pickT.n)}</h2><p>${esc((pickT.place.w ? pickT.place.w + '. ' : '') + listed(pickT.place))}.</p><ul>${stepList(pickT.steps)}<li><i class="dot" style="background:#c316c9"></i><div><strong>${esc(pickT.n)}</strong></div></li></ul><div class="safe">Signs, closed ropes and ski patrol come first.</div>`;
      if (placeT) return X + '<h2>No open way there right now</h2>';
      if (pickT && (colKey || pickT.loop)) return HTML.to();
      const c = CN[arg].toLowerCase(), why = S ? nearest1(arg).why : 'nostatus';
      return X + `<h2><i class="dot ${arg}"></i> No ${c} trail to ski right now</h2><p>${why === 'steep' ? `Every open ${c} trail in reach is steeper than ${limit}%. Tap “Up to ${limit}%” on the map to change that.` : why === 'nostatus' ? 'This phone hasn’t reached the resort’s status yet. It keeps trying.' : why === 'closed' ? `The resort lists no ${c} trail as fully open.` : why === 'late' ? `The lifts you need for a ${c} trail have stopped for the day.` : why === 'far' ? 'You’re away from the marked trails. Go back to one if it’s safe and try again.' : `A ${c} trail is open somewhere, but not in reach from here on open lifts and trails.`}</p>`;
    },
    to() {
      const x = pickT; if (!x) return X + '<h2>That trail isn’t in reach any more</h2>';
      return X + `<h2><i class="dot ${x.d}"></i> ${esc(x.n)}</h2><p><b>${NAME[x.d]}</b>, ${m2(x.L)} long. ${x.on ? 'You’re on it.' : `About ${Math.max(1, Math.round(x.minutes))} min to its start.`}</p>${!x.on && harder(x) ? `<p class="warnt"><b>Before you go: the way there includes a ${CN[harder(x).d]?.toLowerCase() || 'harder'} trail${harder(x).n ? ', ' + esc(harder(x).n) : ''}.${panel === 'col' && colMax > R.RANK[x.d] && !colPick ? '' : ''}</b></p>` : ''}${x.on ? '' : `<h3>${me && me.place === 'slopes' ? 'How to get there' : 'From the bottom of our gondola'}</h3>${dragIn(x.steps) ? '<p class="warnt"><b>Includes a drag lift. There’s no other open way.</b></p>' : ''}<ul>${stepList(x.steps)}<li><i class="dot ${x.d}"></i><div><strong>Start of ${esc(x.n)}</strong></div></li></ul>`}${exitOf(x.key) ? `<p class="warnt"><b>${exitOf(x.key) === 'drag' ? 'It ends at a drag lift. That’s the only way back.' : 'The map finds no open way back from its end.'}</b></p>` : (o => o != null ? `<p>From its end, the way leads on to ${esc(map0.lifts[o].n)}.</p>` : '')(onward(x))}${panel === 'col' && colQuick ? `<button class="btn soft" data-quick>Quicker way: ${Math.max(1, Math.round(colQuick.minutes))} min, but it includes a ${CN[harder(colQuick).d].toLowerCase()} trail</button>` : ''}${slope(map0.ways[x.ways[0]])}<div class="safe">Signs, closed ropes and ski patrol come first.</div>`;
    },
    trail(i) { const w = map0.ways[i], s = wState(w), x = info(w.k), all = map0.ways.filter(v => v.n && v.n === w.n && v.k[0] === w.k[0]).reduce((a, v) => a + v.L, 0) || w.L, ru = runOf(w); return X + `<h2>${esc(w.n || 'Link between trails')}</h2><p>${NAME[w.d]}, ${m2(ru && all < ru.L * 1.35 ? ru.L : all)} ${tag(s)}</p>${x && x.msg ? `<p>${esc(note(x))}</p>` : ''}${s === 'p' && !(x && x.msg) ? '<p>One half is open and the other is closed. The resort doesn’t say where it splits, so check the signs.</p>' : ''}${s === 'u' ? '<p>The resort gives no status for this bit.</p>' : ''}${tooSteep(w) ? `<p class="warnt"><b>Steeper than your ${limit}% limit.</b></p>` : ''}${wayTo(w)}${slope(w)}<button class="btn soft" data-x>Show all trails</button>`; },
    lift(i) { const l = map0.lifts[i], s = R.stateOf(l.k, idx); return X + `<h2>${esc(l.n)}</h2><p>${LK[l.t]}, ${m2(l.L)} ${tag(s)}</p>${l.c[0][2] && l.c.at(-1)[2] ? `<div class="facts hts"><div>Bottom<b>${M(l.c[0][2])}</b></div><div>Top<b>${M(l.c.at(-1)[2])}</b></div><div>Climb<b>${M(l.c.at(-1)[2] - l.c[0][2])}</b></div></div>` : ''}${crowd(l) ? '<p class="warnt"><b>The resort says this lift is very busy these days.</b></p><p class="mute">That’s the resort’s own note. It gives no minutes.</p>' : ''}<p>${esc(liftLine(l))}</p>${mode !== 'view' && GDS.some(g => g.i === i) ? ours().i === i ? '<p><b>This is our gondola today.</b></p>' : `<button class="btn" data-gset="${GDS.find(g => g.i === i).id}">Go home from here today</button>` : ''}<button class="btn soft" data-x>Show all trails</button>`; },
    eat(t) {
      const l = places1(t); return X + `<h2>${t === 'wc' ? 'Toilets' : 'Food'} nearest ${me && me.place === 'slopes' ? 'you' : 'our gondola'}</h2><p class="mute">Hours are the listed ones, not checked live.</p>` + (l.length ? `<ul class="near">${l.slice(0, 12).map(x => `<li class="tap" data-go="${map0.places.indexOf(x.p)}"><i class="poi ${t} big">${ICON[t]}</i><div><strong>${esc(PN(x.p))}</strong><span>${x.w.on ? 'You’re here' : esc(far1(x.w))}${x.w.stuck ? '. Drag lift back' : ''}</span><span class="mute">${esc((x.p.w ? x.p.w + '. ' : '') + listed(x.p))}</span></div><em>›</em></li>`).join('')}</ul>` : `<p>${S ? 'None on this map can be reached from here on open lifts and trails.' : 'This phone hasn’t reached the resort’s status yet.'}</p>`);
    },
    place(p) { if (p.t !== 'aid') { const w = placeWay(p); return X + `<h2>${esc(PN(p))}</h2><p>${esc((p.w ? p.w + '. ' : '') + listed(p))}.</p>${w && !w.on ? `<button class="btn" data-go="${map0.places.indexOf(p)}">Show me the way, ${Math.max(1, Math.round(w.minutes))} min</button>` : ''}`; } return X + `<h2>${esc(p.n || { wc: 'Toilets', aid: 'Ski patrol post', food: 'Food' }[p.t])}</h2><p>${{ food: 'Restaurant or bar. Check that it’s open.', wc: 'Public toilets', aid: 'First aid. In an emergency call 112.' }[p.t]}${me && inArea() ? ` ${m2(R.dist(me.p, p.p))} from you in a straight line.` : ''}</p>`; },
  };
  // ---------- hiding the menu ----------
  let tuck = false, hadWay = false, hadBad = false;
  function paintSlim(g) {
    const el = $('#slim'); let h = '<b>Show the menu</b>';
    if (g) { const d = document.createElement('div'); d.innerHTML = goCard(g); const i = d.querySelector('.dot'), a = d.querySelector('.step strong').textContent, c = d.querySelector('.step span').textContent; h = `${i.outerHTML}<b>${esc(a)}</b><span>${esc(c)}</span>`; }
    else if (routing || isTo()) { const t = $('#body h2'); if (t) h = `<b>${esc(t.textContent)}</b>`; } // no way to show: say why
    if (el._h !== h) { el.innerHTML = h; el._h = h; }
  }
  function setTuck(v) {
    if (tuck === v) return; tuck = v; document.body.classList.toggle('tuck', v); $('#slim').hidden = !v;
    $('#grip').setAttribute('aria-label', v ? 'Show the menu' : 'Hide the menu'); $('#grip').setAttribute('aria-expanded', String(!v));
    if (follow && (me || nav())) frame(true);
  }
  $('#grip').onclick = () => setTuck(!tuck); $('#slim').onclick = () => setTuck(false);
  {
    const sh = $('#sheet'); let y0 = 0, x0 = 0, t0 = 0, dy = 0, how = null; // how: null undecided, 'us' moving the panel, 'page' leave it to the page
    sh.addEventListener('touchstart', e => { how = e.touches.length > 1 || e.target.tagName === 'INPUT' ? 'page' : null; y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = Date.now(); dy = 0; }, { passive: true });
    sh.addEventListener('touchmove', e => {
      if (how === 'page') return; const y = e.touches[0].clientY - y0, x = e.touches[0].clientX - x0;
      if (!how) {
        if (Math.hypot(x, y) < 4) return;
        const list = !tuck && $('#body').contains(e.target) && ($('#body').scrollTop > 0 || y < 0); // a list that can still scroll keeps the finger
        how = Math.abs(y) <= Math.abs(x) || list || (tuck ? y > 0 : y < 0) ? 'page' : 'us'; if (how === 'page') { if (!list && e.cancelable) e.preventDefault(); return; }
      }
      if (e.cancelable) e.preventDefault(); dy = y; sh.style.transition = 'none'; sh.style.transform = `translateY(${tuck ? Math.max(-40, y / 2) : Math.max(0, y)}px)`;
    }, { passive: false });
    const end = () => {
      if (how !== 'us') return; how = null; const fast = Math.abs(dy) / Math.max(1, Date.now() - t0) > 0.45 && Math.abs(dy) > 24;
      sh.style.transition = ''; sh.style.transform = ''; if (!tuck && (dy > 70 || fast)) setTuck(true); else if (tuck && (dy < -22 || fast)) setTuck(false);
    };
    sh.addEventListener('touchend', end); sh.addEventListener('touchcancel', () => { how = null; sh.style.transition = ''; sh.style.transform = ''; });
  }
  function render() {
    const b = $('#body'), y = b.scrollTop, g = nav(), html = g && !(routing && panel) ? (full ? (g.back ? HTML.route() : g.run ? runList(g) : HTML[panel](arg)).replace(X, '') : goCard(g)) + goBar(g) : panel ? HTML[panel](arg) : routing ? HTML.route() : HTML.home();
    if (b._h !== html) { b.innerHTML = html; b._h = html; b.scrollTop = y; dropSpot(); }
    const bad = !!(g && g.back && (plan.shut || plan.rush)), lost = (hadWay && !g && (routing || isTo())) || (bad && !hadBad); hadWay = !!g; hadBad = bad; if (lost) setTuck(false); // directions never just vanish
    paintSlim(g);
    if (panel === 'share' && !starting) paintForm();
    buttons(); soon();
  }
  document.addEventListener('input', e => { if (e.target.id === 'nm') { draft.name = e.target.value; if (draft.twin) { draft.twin = ''; paintForm(); } } });
  const tapped = async e => {
    const q = s => e.target.closest(s); let t;
    if (q('[data-x]')) { draft.msg = ''; return close(); }
    if (t = q('[data-who]')) { unfollow(); const z = 15, o = innerWidth >= 700 ? 0 : ($('#sheet').offsetHeight - 70) / 2; return map.flyTo(map.unproject(map.project(people[+t.dataset.who].p, z).add([0, o]), z), z, { duration: 0.7 }); }
    if (t = q('[data-e]')) { const e = t.dataset.e, tk = draft.taken.includes(e); draft.msg = ''; draft.ask = tk && !(draft.mine && draft.pick === e) ? e : ''; if (!tk) { draft.pick = e; draft.mine = false; } paintForm(); if (draft.ask && !starting) $('#fmsg').scrollIntoView({ block: 'center' }); return; }
    if (t = q('[data-back]')) { draft.pick = t.dataset.back; draft.mine = true; draft.msg = ''; draft.ask = ''; draft.name = nameOf(draft.pick) || draft.name; document.activeElement?.blur?.(); return paintForm(); }
    if (q('[data-yes]')) { draft.pick = draft.ask; draft.mine = true; draft.ask = ''; draft.name = draft.name.trim() || nameOf(draft.pick); paintForm(); return draft.name ? startSharing(true) : $('#nm').focus(); }
    if (t = q('[data-twin]')) { if (t.dataset.twin === '0') { rename(nameOf(draft.twin)); paintForm(); return $('#nm').focus(); } draft.pick = draft.twin; draft.mine = true; draft.twin = ''; return startSharing(true); }
    if (t = q('[data-merge]')) return merge(t.dataset.merge);
    if (q('[data-other]')) { draft.edit = true; draft.name = P.name; draft.pick = P.emoji; rename(P.name); loadEmojis(); return render(); }
    if (t = q('[data-own]')) return show(t.dataset.own);
    if (q('[data-skip]')) return leaveStart();
    if (q('[data-start]')) return startSharing();
    if (q('[data-stop]')) return stopSharing();
    if (q('[data-edit]')) { draft.edit = true; draft.name = P.name; draft.pick = P.emoji; loadEmojis(); return render(); }
    if (t = q('[data-max]')) { max = +t.dataset.max; store.set('max', max); return reroute(true); }
    if (t = q('[data-to]')) { const x = (nearby()?.list || []).find(v => v.key === t.dataset.to); return x ? show('trail', x.ways[0]) : render(); }
    if (t = q('[data-steep]')) return setLimit(+t.dataset.steep);
    if (t = q('[data-village]')) { toVillage = t.dataset.village === '1'; $('#body').scrollTop = 0; return reroute(true); }
    if (q('[data-gpick]')) { full = false; return show('gond'); }
    if (t = q('[data-gset]')) return setGondola(t.dataset.gset);
    if (q('[data-cone]')) return faceMe();
    if (t = q('[data-meet]')) return meet(t.dataset.meet);
    if (t = q('[data-take]')) { const x = people.find(v => v.e === t.dataset.take); if (!x) return render(); if (!me) locate(true); openTo('col', 'B'); colKey = null; colQuick = null; placeT = target(x); drawTo(); render(); return frame(true); }
    if (t = q('[data-pl]')) return show('eat', t.dataset.pl);
    if (t = q('[data-go]')) { const p = map0.places[+t.dataset.go]; openTo('col', 'B'); colKey = null; colQuick = null; placeT = p; drawTo(); render(); return frame(true); }
    if (t = q('[data-col]')) { const f = nearest1(t.dataset.col); colKey = f.x ? f.x.key : null; colMax = f.m; colQuick = f.quick || null; colPick = false; colD = t.dataset.col; return openTo('col', colD); }
    if (q('[data-loop]')) {
      const l = loop(); if (!l) return render(); openTo('col', 'B'); colKey = null; colQuick = null;
      pickT = { loop: true, n: 'Loop', d: ['V', 'V', 'B', 'R', 'N'][l.r.hardest], key: '', ways: [], steps: [], line: l.r.line, minutes: 0, m: 0, L: 0, on: true }; runTo = l.i; drawTo(); render(); return frame(true);
    }
    if (q('[data-full]')) { full = !full; render(); $('#body').scrollTop = 0; return follow && frame(true); }
    if (q('[data-end]')) return routing ? $('#go').onclick() : close();
    if (q('[data-gondola]')) return $('#go').onclick();
    if (t = q('[data-way]')) { if (!me && !denied && mode !== 'view') locate(false); colKey = t.dataset.way; colMax = +t.dataset.m; colQuick = null; colPick = false; colD = t.dataset.d; return openTo('col', colD); }
    if (q('[data-quick]')) { colKey = colQuick.key; colMax = 4; colQuick = null; colPick = true; return openTo('col', arg); }
    if (t = q('[data-l]')) return show('lift', +t.dataset.l);
    if (t = q('[data-w]')) return show('trail', +t.dataset.w);
    if (q('[data-home]')) { home = [+me.p[0].toFixed(5), +me.p[1].toFixed(5)]; store.set('home', home.join(',')); history.replaceState(null, '', privateHash()); pins(); return render(); }
    if (q('[data-share]')) { const url = location.origin + location.pathname + (mode === 'fam' || home ? privateHash() : ''); try { if (navigator.share) await navigator.share({ title: 'Our ski map', url }); else { await navigator.clipboard.writeText(url); e.target.textContent = 'Link copied'; } } catch { } }
  };
  // The compass question comes with a tap on the map's own buttons, once per visit and never beside the location question.
document.addEventListener('click', e => { if (e.target.closest('#me, #go, [data-take], [data-way], [data-go], [data-col], [data-loop]') && me && !starting && !CP.on && !CP.no) compass(); }, true);
  $('#body').addEventListener('click', tapped); $('#start').addEventListener('click', tapped);

  new ResizeObserver(() => document.documentElement.style.setProperty('--sheet', (innerWidth >= 700 ? 0 : $('#sheet').offsetHeight) + 'px')).observe($('#sheet'));

  // ---------- go ----------
  if (starting) openStart();
  paintSteep(); render(); whole(0); draw(); pins(); head(); refresh(); look();
  if (store.get('stopq') && mode === 'fam' && !P.on) svc('/stop', { id: pid }).then(() => store.set('stopq', null), () => { });
  if (mode !== 'view' && (store.get('loc') || P.on)) locate(false);
  setInterval(() => { if (!document.hidden) { look(); beat(); } }, 25e3);
  setInterval(() => { if (!document.hidden) refresh(); }, 20e3);
  setInterval(() => { if (document.hidden) return; head(); if (me) paintMe(); if (people.length) drawPeople(); if (!panel || panel === 'bus' || panel === 'who' || (placeT && placeT.who)) render(); }, 30e3);
  // A newer version of this page loads by itself when someone comes back to it, never in the middle of something.
  const APP = '36'; let newer = false;
  const fresh = async () => { try { const v = (await (await fetch('version.txt?t=' + Date.now(), { cache: 'no-store' })).text()).trim(); newer = /^\d+$/.test(v) && +v > +APP && sessionStorage.getItem('ski.tried') !== v; if (newer) { newer = v; navigator.serviceWorker?.getRegistration().then(g => g && g.update()).catch(() => { }); } } catch { } };
  const swap = async () => { await fresh(); if (!newer || routing || (starting && (draft.name || draft.pick || draft.wait || draft.ask)) || panel || document.hidden) return; try { sessionStorage.setItem('ski.tried', newer); } catch { return; } location.reload(); };
  const wake = () => { if (document.hidden) { if (Date.now() - P.sent > 8e3) beat(true, true); return; } woke = Date.now(); refresh(); look(); swap(); if (watch != null) locate(false); };
  setTimeout(swap, 3000);
  document.addEventListener('visibilitychange', wake); addEventListener('online', refresh); addEventListener('pageshow', e => e.persisted && wake());
  addEventListener('hashchange', () => { if (KEY.test(location.hash)) return location.reload(); readHome(); pins(); });
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => { });
  globalThis.skiMap = { map, runLine, spotAt, spot: () => mark && mark.getLatLng(), way: () => nav(), state: () => ({ me, follow, routing, plan, panel, status: S && S.read_at }) };
})();
