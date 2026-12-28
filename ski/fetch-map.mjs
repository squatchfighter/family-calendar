// Downloads the public data behind the ski map: OpenStreetMap trails and lifts,
// IGN heights and background, and one copy of the resort's status page.
import { mkdirSync, writeFileSync } from 'node:fs';
const out = process.argv[2] || 'out';
mkdirSync(out, { recursive: true });
const UA = { 'User-Agent': 'ski-map-build/1.0' };
export const BBOX = { s: 45.975, w: 6.625, n: 46.105, e: 6.80 };
const { s, w, n, e } = BBOX, bb = `(${s},${w},${n},${e})`;
const q = `[out:json][timeout:120];(
way["piste:type"]${bb};relation["piste:type"]${bb};way["aerialway"]${bb};node["aerialway"]${bb};
node["highway"="bus_stop"](46.05,6.66,46.105,6.76);
nwr["amenity"~"^(restaurant|cafe|bar|fast_food|toilets)$"](45.975,6.625,46.066,6.80);
nwr["tourism"~"^(alpine_hut|viewpoint|picnic_site)$"]${bb};
nwr["emergency"]${bb};nwr["natural"="peak"]${bb};nwr["place"~"^(village|town|hamlet)$"]${bb};
);out geom;`;
let osm;
for (const host of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
  const r = await fetch(host, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) }).catch(x => ({ ok: false, status: String(x) }));
  console.log(host, r.status);
  if (r.ok) { osm = await r.json(); break; }
}
if (!osm) throw new Error('no trail data');
console.log('elements', osm.elements.length);
writeFileSync(`${out}/osm.json`, JSON.stringify(osm));

// (The live status is read by ski/status-loop.mjs.)
const b = await fetch('https://bulletin.lumiplan.pro/displayAll.php?lang=fr&region=alpes&pays=france&station=grand-massif', { headers: { ...UA, Origin: 'https://squatchfighter.github.io' } });
console.log('bulletin', b.status, 'cors:', b.headers.get('access-control-allow-origin'));
writeFileSync(`${out}/bulletin.html`, await b.text());

// Background: IGN (open licence), one picture in web-mercator so it lines up with GPS.
const R = 6378137, X = l => l * Math.PI / 180 * R, Y = l => R * Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360));
const WIDTH = { plan: 3600, detail: 3200 };
for (const [name, layer, c] of [['plan', 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'], ['detail', 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', [6.665, 45.99, 6.757, 46.087]]]) {
  const [w0, s0, e0, n0] = c || [w, s, e, n], W = WIDTH[name], box = [X(w0), Y(s0), X(e0), Y(n0)], H = Math.round(W * (box[3] - box[1]) / (box[2] - box[0]));
  const u = `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&CRS=EPSG:3857&BBOX=${box.join(',')}&WIDTH=${W}&HEIGHT=${H}&FORMAT=image/jpeg`;
  const r = await fetch(u, { headers: UA });
  const buf = Buffer.from(await r.arrayBuffer());
  console.log(name, r.status, r.headers.get('content-type'), buf.length, H);
  writeFileSync(`${out}/${name}.${/jpeg/.test(r.headers.get('content-type')) ? 'jpg' : 'txt'}`, buf);
}
// Heights for every trail and lift point.
const pts = new Map();
for (const el of osm.elements) if (el.type === 'way' && el.geometry && (el.tags?.['piste:type'] || el.tags?.aerialway))
  for (const g of el.geometry) pts.set(g.lon.toFixed(5) + ',' + g.lat.toFixed(5), null);
const keys = [...pts.keys()];
for (let i = 0; i < keys.length; i += 1000) {
  const k = keys.slice(i, i + 1000).map(x => x.split(','));
  const r = await fetch('https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json', { method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: k.map(x => x[0]).join('|'), lat: k.map(x => x[1]).join('|'), resource: 'ign_rge_alti_wld', delimiter: '|', indent: 'false', measures: 'false', zonly: 'true' }) });
  if (!r.ok) { console.log('heights', r.status, (await r.text()).slice(0, 200)); break; }
  const z = (await r.json()).elevations;
  keys.slice(i, i + 1000).forEach((key, j) => pts.set(key, Math.round(typeof z[j] === 'number' ? z[j] : z[j].z)));
  await new Promise(f => setTimeout(f, 400));
}
writeFileSync(`${out}/heights.json`, JSON.stringify(Object.fromEntries(pts)));
