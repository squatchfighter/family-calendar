// Downloads the ground heights behind the ski map's relief, contour lines and trail profiles:
// IGN RGE ALTI (open licence), as one grid in web-mercator. Saved as gzipped int16 decimetres.
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const out = process.argv[2] || 'out'; mkdirSync(out, { recursive: true });
const B = { s: 45.975, w: 6.625, n: 46.105, e: 6.80 }, R = 6378137, X = l => l * Math.PI / 180 * R, Y = l => R * Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360));
const box = [X(B.w), Y(B.s), X(B.e), Y(B.n)], W = 2700, H = Math.round(W * (box[3] - box[1]) / (box[2] - box[0])), grid = new Float32Array(W * H).fill(-9999), ROWS = 4;
const get = async (y0, h) => { // y0 from the north
  const top = box[3] - (box[3] - box[1]) * y0 / H, low = box[3] - (box[3] - box[1]) * (y0 + h) / H;
  for (const layer of ['ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES', 'ELEVATION.ELEVATIONGRIDCOVERAGE']) for (const st of ['normal', '']) {
    const u = `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=${st}&CRS=EPSG:3857&BBOX=${[box[0], low, box[2], top].join(',')}&WIDTH=${W}&HEIGHT=${h}&FORMAT=${encodeURIComponent('image/x-bil;bits=32')}`;
    const r = await fetch(u, { headers: { 'User-Agent': 'ski-map-build/1.0' } }), b = Buffer.from(await r.arrayBuffer());
    console.log(layer, st || '-', r.status, r.headers.get('content-type'), b.length, b.length < 2000 ? b.toString('utf8').slice(0, 300) : '');
    if (b.length === W * h * 4) return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  }
  throw new Error('no heights');
};
for (let i = 0; i < ROWS; i++) { const y0 = Math.round(H * i / ROWS), y1 = Math.round(H * (i + 1) / ROWS); grid.set(await get(y0, y1 - y0), y0 * W); await new Promise(f => setTimeout(f, 500)); }
const dm = new Int16Array(W * H); let lo = 1e9, hi = -1e9, bad = 0; grid.forEach((z, i) => { if (!(z > 0 && z < 5000)) { bad++; dm[i] = -1; return; } lo = Math.min(lo, z); hi = Math.max(hi, z); dm[i] = Math.min(32767, Math.round(z * 10)); });
console.log({ W, H, lo, hi, bad });
writeFileSync(`${out}/dem.i16.gz`, gzipSync(Buffer.from(dm.buffer), { level: 9 })); writeFileSync(`${out}/dem.json`, JSON.stringify({ W, H, box, unit: 'dm', source: 'IGN RGE ALTI' }));
