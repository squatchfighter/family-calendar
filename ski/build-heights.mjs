// Adds each trail's height profile to site/ski/map.json, from the grid that fetch-dem.mjs saved.
// Usage: node ski/build-heights.mjs <raw folder> [-v]
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const raw = process.argv[2], file = new URL('../site/ski/map.json', import.meta.url).pathname, map = JSON.parse(readFileSync(file)), v = process.argv.includes('-v');
const { W, H, box } = JSON.parse(readFileSync(`${raw}/dem.json`)), b = gunzipSync(readFileSync(`${raw}/dem.i16.gz`)), G = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const LONG = 300; // metres: the stretch the map's steepness filter goes by, long enough that one short dip doesn't decide
const R = 6378137, COS = Math.cos(46.04 * Math.PI / 180), dist = (a, c) => Math.hypot((a[1] - c[1]) * 111320 * COS, (a[0] - c[0]) * 110570);
export function height(p) { // bilinear
  const x = (p[1] * Math.PI / 180 * R - box[0]) / (box[2] - box[0]) * W - .5, y = (box[3] - R * Math.log(Math.tan(Math.PI / 4 + p[0] * Math.PI / 360))) / (box[3] - box[1]) * H - .5;
  const i = Math.max(0, Math.min(W - 2, Math.floor(x))), j = Math.max(0, Math.min(H - 2, Math.floor(y))), fx = x - i, fy = y - j, g = (a, c) => G[c * W + a] / 10;
  return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy;
}
// The main line of a trail drawn in several pieces: from its highest start to its lowest end, the shortest way through.
function line(ws) {
  const P = [], E = [], id = ws.map(w => w.c.map(p => { P.push(p); E.push([]); return P.length - 1; }));
  ws.forEach((w, a) => { for (let i = 1; i < id[a].length; i++) { E[id[a][i - 1]].push([id[a][i], dist(w.c[i - 1], w.c[i])]); } });
  ws.forEach((w, a) => ws.forEach((u, c) => { if (a === c) return; const near = q => u.c.map((p, i) => [dist(p, q), id[c][i]]).sort((x, y) => x[0] - y[0])[0], e = near(w.c.at(-1)), s = near(w.c[0]); if (e[0] < 60) E[id[a].at(-1)].push([e[1], e[0]]); if (s[0] < 60) E[s[1]].push([id[a][0], s[0]]); }));
  let best = null; const Z = P.map(height), every = [];
  for (const s of id.map(x => x[0])) {
    const d = new Array(P.length).fill(Infinity), from = [], q = new Set([s]); d[s] = 0;
    while (q.size) { let u = -1; for (const x of q) if (u < 0 || d[x] < d[u]) u = x; q.delete(u); for (const [t, L] of E[u]) if (d[u] + L < d[t]) { d[t] = d[u] + L; from[t] = u; q.add(t); } }
    for (const e of id.map(x => x.at(-1))) if (d[e] < Infinity && e !== s) { const drop = Z[s] - Z[e], sc = Math.abs(drop) + d[e] / 50, c = []; for (let x = e; x !== undefined; x = from[x]) c.push(P[x]); c.reverse(); if (d[e] >= LONG) every.push(c); if (!best || sc > best.sc) best = { sc, L: d[e], c }; }
  }
  if (best && height(best.c[0]) < height(best.c.at(-1)) - 3) best.c.reverse(); // a path drawn uphill
  if (best) best.every = every.map(c => height(c[0]) < height(c.at(-1)) - 3 ? [...c].reverse() : c);
  return best;
}
const STEP = 10, WIN = 100;
function profile(c) {
  const cum = [0]; for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + dist(c[i - 1], c[i]));
  const L = cum.at(-1), n = Math.max(2, Math.round(L / STEP)), pts = []; let k = 1;
  for (let i = 0; i <= n; i++) { const d = L * i / n; while (k < c.length - 1 && cum[k] < d) k++; const t = (d - cum[k - 1]) / (cum[k] - cum[k - 1] || 1); pts.push([c[k - 1][0] + (c[k][0] - c[k - 1][0]) * t, c[k - 1][1] + (c[k][1] - c[k - 1][1]) * t]); }
  const z0 = pts.map(height), z = z0.map((_, i) => { let s = 0, w = 0; for (let j = -3; j <= 3; j++) if (z0[i + j] !== undefined) { const g = Math.exp(-j * j / 4.5); s += z0[i + j] * g; w += g; } return s / w; }); // evens out the ditch or bank beside a trail
  const st = L / n, most = len => { const m = Math.min(n, Math.round(len / st)); let max = 0, at = 0; for (let i = 0; i + m <= n; i++) { const g = (z[i] - z[i + m]) / (m * st); if (g > max) { max = g; at = i; } } return { m, max, at }; }, { m, max, at } = most(WIN);
  const keep = Math.max(1, Math.round(Math.max(30, L / 60) / st)), out = []; for (let i = 0; i <= n; i += keep) out.push(z[i]); if ((n % keep) !== 0) out.push(z[n]);
  return { L: Math.round(L), s: +(keep * st).toFixed(1), z: out.map(Math.round), top: Math.round(Math.max(z[0], z[n])), bot: Math.round(Math.min(z[0], z[n])), avg: Math.round((z[0] - z[n]) / L * 100), max: Math.round(max * 100), far: Math.round(most(LONG).max * 100), a: Math.round(at * st), b: Math.round((at + m) * st), T: pts[0].map(x => +x.toFixed(5)), Bo: pts[n].map(x => +x.toFixed(5)), p: [pts[at + (m >> 1)][0], pts[at + (m >> 1)][1]].map(x => +x.toFixed(5)) };
}
const groups = new Map(); map.ways.forEach((w, i) => { delete w.r; if (w.d === 'F') return; const k = !w.n ? 'link ' + i : `${w.n}|${w.d}|${w.k[0] || (w.k.length ? '' : 'u')}`; groups.has(k) ? groups.get(k).push(i) : groups.set(k, [i]); });
map.runs = []; for (const [k, is] of groups) {
  const ws = is.map(i => map.ways[i]), l = line(ws); if (!l || l.L < 60) continue; const p = profile(l.c); p.far = Math.max(p.far, ...l.every.map(c => profile(c).far)); const all = ws.reduce((a, w) => a + w.L, 0);
  is.forEach(i => { map.ways[i].r = map.runs.length; }); map.runs.push(p);
  if (v) console.log([k.slice(0, 44).padEnd(44), 'pieces ' + is.length, 'line ' + p.L, 'all ' + all, `${p.top}->${p.bot}`, 'avg ' + p.avg, 'max ' + p.max, 'far ' + p.far, all > p.L * 1.4 ? 'BRANCHES' : ''].join('  '));
}
if (v) { for (const l of map.lifts) if (/Chariande E|Grands? Vans|Grand Massif E|Vernant|Corbal|Damois|Saix|Plati/.test(l.n)) console.log(l.n, Math.round(height(l.c[0])), Math.round(height(l.c.at(-1))), '| before', l.c[0][2], l.c.at(-1)[2]);
  const by = {}; map.ways.forEach(w => { if (w.r !== undefined && w.k.length && map.runs[w.r].L > 400) (by[w.d] ??= new Map()).set(w.r, map.runs[w.r]); }); for (const d of 'VBRN') { const a = [...by[d].values()], md = f => a.map(f).sort((x, y) => x - y)[a.length >> 1]; console.log(d, a.length, 'median avg', md(x => x.avg), 'median max', md(x => x.max), 'top max', Math.max(...a.map(x => x.max))); } }
writeFileSync(file, JSON.stringify(map)); console.log('runs', map.runs.length, 'bytes', JSON.stringify(map).length);
