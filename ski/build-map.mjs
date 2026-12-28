// Turns the raw public data (see fetch-map.mjs) into site/ski/map.json.
// Usage: node ski/build-map.mjs <raw folder>
import { readFileSync, writeFileSync } from 'node:fs';
import { parseBulletin } from './parse-bulletin.mjs';
const raw = process.argv[2], out = new URL('../site/ski/', import.meta.url).pathname;
const els = JSON.parse(readFileSync(`${raw}/osm.json`, 'utf8')).elements;
const H = JSON.parse(readFileSync(`${raw}/heights.json`, 'utf8'));
const B = parseBulletin(readFileSync(`${raw}/bulletin.html`, 'utf8'));

export const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[’]/g, "'").replace(/^(LES|LE|LA|L)[ ']/, '').replace(/[^A-Z0-9]/g, '').replace(/S$/, '');
const key = x => `${x.sector}|${x.type}|${x.name}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const dist = (a, b) => Math.hypot((a[1] - b[1]) * 111320 * Math.cos(46.04 * Math.PI / 180), (a[0] - b[0]) * 110570);
const pt = g => [+g.lat.toFixed(5), +g.lon.toFixed(5), H[g.lon.toFixed(5) + ',' + g.lat.toFixed(5)] ?? null];
const DIFF = { novice: 'V', easy: 'B', intermediate: 'R', advanced: 'N', freeride: 'F' };
const len = c => c.slice(1).reduce((s, p, i) => s + dist(p, c[i]), 0);

// ---------- trails ----------
const by = new Map();
for (const t of B.trails) if (/^(A|S|ZL|PE)-/.test(t.type)) {
  const base = norm(t.name.replace(/ (BAS|HAUT|INF\.?|SUP\.?)$/, ''));
  if (!by.has(base)) by.set(base, []);
  by.get(base).push(t);
}
const RENAME = { TRAVERSEEDIAMANTNOIR: 'TRAVDIAMANTNOIR', '7FRERE': 'SEPTFRERE' };
const BYID = { 30160804: 'STADE SOLEIL', 675061153: 'STADE MORILLON', 1223500515: 'STADE DE SLALOM' };
const ways = [];
for (const e of els) {
  const t = e.tags || {};
  if (e.type !== 'way' || t.area === 'yes' || !/^(downhill|connection)$/.test(t['piste:type'] || '')) continue;
  if (t.abandoned || /^ancien/i.test(t.name || '')) continue;
  const pn = t['piste:name'], nm = pn && pn !== 'None' ? pn : t.name;
  ways.push({ id: e.id, n: nm || '', d: DIFF[t['piste:difficulty']] || '', conn: t['piste:type'] === 'connection' || undefined, c: e.geometry.map(pt), w2: t.oneway === 'no' || undefined });
}
const cand = w => {
  if (BYID[w.id]) return B.trails.filter(t => t.name === BYID[w.id]);
  if (!w.n || w.conn) return [];
  if (w.n === 'Méphisto supérieure') return B.trails.filter(t => t.name === 'MEPHISTO SUP.');
  if (w.n === 'Méphisto') return B.trails.filter(t => t.name === 'MEPHISTO INF.');
  if (w.n === 'Stade') return [];
  const n = norm(w.n);
  return by.get(RENAME[n] || n) || [];
};
// Places of the resort's sectors, from trails whose name exists only once.
const cen = {};
for (const w of ways) {
  const c = cand(w), secs = new Set(c.map(x => x.sector));
  if (secs.size === 1) (cen[c[0].sector] ??= []).push(w.c[w.c.length >> 1]);
}
for (const s in cen) cen[s] = [0, 1].map(i => cen[s].reduce((a, p) => a + p[i], 0) / cen[s].length);
for (const w of ways) {
  let c = cand(w);
  const letters = new Set(c.map(x => x.type.split('-')[1]));
  if (letters.size > 1 && letters.has(w.d)) c = c.filter(x => x.type.endsWith('-' + w.d));
  const secs = [...new Set(c.map(x => x.sector))];
  if (secs.length > 1) { const m = w.c[w.c.length >> 1]; secs.sort((a, b) => dist(cen[a], m) - dist(cen[b], m)); w.sec = secs; c = c.filter(x => x.sector === secs[0]); }
  w.k = c.map(key);
  if (c.length && /-[VBRN]$/.test(c[0].type)) w.d = c[0].type.slice(-1);
  w.L = Math.round(len(w.c));
}
// ---------- lifts ----------
const LT = { gondola: ['TC', 'TB'], chair_lift: ['TSD', 'TS'], platter: ['TK'], drag_lift: ['TK'], magic_carpet: ['TR'] };
const LN = { 'Télébenne de Flaine Supérieur': 'TELEBENNE', Stade: 'TK STADE DE SLALOM', 'Grand Vans': 'TSD GRANDS VANS', 'Lindars Nord': 'TS LINDARS', Ballacha: 'TK BALACHA', 'Ourson 1': 'TAPIS ESF OURSON 1', 'Ourson 2': 'TAPIS ESF OURSON 2' };
const lifts = [];
for (const e of els) {
  const t = e.tags || {};
  if (e.type !== 'way' || !LT[t.aerialway]) continue;
  const c = e.geometry.map(pt);
  if ((c.at(-1)[2] ?? 0) < (c[0][2] ?? 0)) c.reverse();
  const m = B.lifts.filter(l => LT[t.aerialway].includes(l.type) && (LN[t.name] ? l.name === LN[t.name] : norm(l.name.replace(/^(TC|TSD|TS|TK|TAPIS)( DES| DE| DU)? /, '')) === norm(t.name)));
  if (!m.length && t.aerialway === 'magic_carpet') continue;     // small beginners' belts the resort doesn't list
  lifts.push({ id: e.id, n: t.name || '', t: t.aerialway, k: m.map(key), c, L: Math.round(len(c)), dn: t.aerialway === 'gondola' && !/benne/i.test(t.name) || undefined });
}
// Another small resort (Romme) falls inside the picture: leave it out.
const romme = lifts.filter(l => /^(Vagnys|Pralet)$/.test(l.n)).map(l => l.c[l.c.length >> 1]);
const other = w => !w.k.length && romme.some(r => dist(r, w.c[w.c.length >> 1]) < 2000);
for (const a of [ways, lifts]) for (let i = a.length; i--;) if (other(a[i])) a.splice(i, 1);
// ---------- places ----------
const places = [];
const at = e => e.lat ? [e.lat, e.lon] : e.bounds ? [(e.bounds.minlat + e.bounds.maxlat) / 2, (e.bounds.minlon + e.bounds.maxlon) / 2] : null;
const vert = [...ways, ...lifts].flatMap(w => w.c);
for (const e of els) {
  const t = e.tags || {}, p = at(e);
  if (!p) continue;
  const near = Math.min(...vert.map(v => Math.abs(v[0] - p[0]) + Math.abs(v[1] - p[1]) < 0.01 ? dist(v, p) : 1e9));
  const kind = /^(restaurant|cafe|bar|fast_food)$/.test(t.amenity || '') ? 'food' : t.amenity === 'toilets' ? 'wc' : t.emergency === 'mountain_rescue' ? 'aid' : null;
  if (!kind || near > 150 || p[1] > 6.76 || (kind !== 'aid' && p[1] < 6.65) || (kind === 'food' && !t.name)) continue;
  if (places.some(q => q.t === kind && dist(q.p, p) < 25)) continue;
  places.push({ t: kind, n: t.name || '', p: p.map(x => +x.toFixed(5)) });
}
const extra = JSON.parse(readFileSync(new URL('./places-extra.json', import.meta.url)));
for (const e of extra.edit) { const q = places.find(p => p.t === e.t && dist(p.p, e.p) < 15); if (q) Object.assign(q, e); }
places.push(...extra.add);
const stop = n => { const e = els.find(x => x.tags?.highway === 'bus_stop' && x.tags.name === n); return [+e.lat.toFixed(5), +e.lon.toFixed(5)]; };
const stops = { gme: stop('Grand Massif Express'), pont: stop('Pont de Clévieux'), beules: stop('Les Beules'), vercland: stop('Vercland Télécabine') };
const areas = els.filter(e => e.type === 'way' && e.tags?.area === 'yes' && e.tags['piste:type'] === 'downhill').map(e => ({ d: DIFF[e.tags['piste:difficulty']] || '', n: e.tags.name || '', c: e.geometry.map(g => [+g.lat.toFixed(5), +g.lon.toFixed(5)]) }));
for (const a of areas) { const w = ways.filter(w => w.n === a.n && w.n).sort((x, y) => dist(x.c[0], a.c[0]) - dist(y.c[0], a.c[0]))[0]; a.k = w?.k || []; delete a.n; }
const map = { made: new Date().toISOString().slice(0, 10), ways: ways.map(({ sec, ...w }) => w), lifts, areas: areas.filter(a => a.k.length), places, stops };
writeFileSync(out + 'map.json', JSON.stringify(map));
if (process.argv[3] === '-v') {
  console.log('trails', ways.length, 'with status', ways.filter(w => w.k.length).length, 'km', Math.round(ways.reduce((s, w) => s + w.L, 0) / 1000), 'km without status', (ways.filter(w => !w.k.length).reduce((s, w) => s + w.L, 0) / 1000).toFixed(1));
  console.log('several sectors:', ways.filter(w => w.sec).map(w => `${w.n}@${w.c[0].slice(0, 2)}→${w.k[0]}`).join('\n  '));
  console.log('letter differs', ways.filter(w => w.k.length > 2).map(w => w.n + w.k));
  const used = new Set([...ways, ...lifts].flatMap(w => w.k));
  console.log('resort entries not on the map:', [...B.trails.filter(t => /^A-/.test(t.type)), ...B.lifts].filter(t => !used.has(key(t))).map(t => t.name).join(', '));
  console.log('lifts w/o status', lifts.filter(l => !l.k.length).map(l => l.n + '/' + l.t).join(', '));
  console.log('places', places.map(p => p.t + ':' + p.n).join(', ')); console.log(stops, areas.length, JSON.stringify(map).length);
}
