"""Which spots on the ski map see Mont Blanc: line of sight over the ground's height, with the earth's curve and normal refraction.
Usage: python3 ski/mont-blanc-views.py <raw folder with dem.i16.gz and dem.json, from fetch-dem.mjs> <site/ski/map.json> [tile cache folder]
Near ground: IGN RGE ALTI. Beyond that grid: Terrarium tiles (Mapzen/AWS open data), zoom 13. Trees and buildings aren't in either.
margin is how many degrees the summit stands clear of everything in front; below zero it's hidden."""
import sys, os, json, gzip, math, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
raw, mapf = sys.argv[1:3]; cache = sys.argv[3] if len(sys.argv) > 3 else f'{raw}/terrarium'; os.makedirs(cache, exist_ok=True)
Z, X0, Y0, X1, Y1, R, ER, MB = 13, 4246, 2910, 4253, 2920, 6378137, 6371000, (45.83261, 6.86517, 4806)
def tile(t):
    p = f'{cache}/{t[0]}_{t[1]}.png'
    if not os.path.exists(p):
        with urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{t[0]}/{t[1]}.png', timeout=60) as r: d = r.read()
        open(p, 'wb').write(d)
    a = np.asarray(Image.open(p).convert('RGB')).astype('f4'); return t, a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
far = np.zeros(((Y1 - Y0 + 1) * 256, (X1 - X0 + 1) * 256), 'f4')
with ThreadPoolExecutor(12) as e:
    for (x, y), a in e.map(tile, [(x, y) for x in range(X0, X1 + 1) for y in range(Y0, Y1 + 1)]): far[(y - Y0) * 256:(y - Y0 + 1) * 256, (x - X0) * 256:(x - X0 + 1) * 256] = a
m = json.load(open(f'{raw}/dem.json')); W, H, box = m['W'], m['H'], m['box']; near = np.frombuffer(gzip.open(f'{raw}/dem.i16.gz').read(), '<i2').reshape(H, W).astype('f4') / 10
def bil(G, x, y):
    h, w = G.shape; i = np.clip(np.floor(x).astype(int), 0, w - 2); j = np.clip(np.floor(y).astype(int), 0, h - 2); fx, fy = x - i, y - j
    return (G[j, i] * (1 - fx) + G[j, i + 1] * fx) * (1 - fy) + (G[j + 1, i] * (1 - fx) + G[j + 1, i + 1] * fx) * fy
def ground(la, lo):
    la, lo = np.atleast_1d(np.asarray(la, float)), np.atleast_1d(np.asarray(lo, float)); n = 2 ** Z * 256
    f = bil(far, (lo + 180) / 360 * n - X0 * 256 - .5, (1 - np.arcsinh(np.tan(np.radians(la))) / np.pi) / 2 * n - Y0 * 256 - .5)
    x = (np.radians(lo) * R - box[0]) / (box[2] - box[0]) * W - .5; y = (box[3] - R * np.log(np.tan(np.pi / 4 + np.radians(la) / 2))) / (box[3] - box[1]) * H - .5
    return np.where((x > 1) & (x < W - 2) & (y > 1) & (y < H - 2), bil(near, np.clip(x, 0, W - 2), np.clip(y, 0, H - 2)), f)
def view(la, lo, eye=1.7):
    a, b = math.radians(la), math.radians(MB[0]); dl = math.radians(MB[1] - lo)
    brg = math.degrees(math.atan2(math.sin(dl) * math.cos(b), math.cos(a) * math.sin(b) - math.sin(a) * math.cos(b) * math.cos(dl))) % 360
    D = ER * 2 * math.asin(math.sqrt(math.sin((b - a) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(dl / 2) ** 2)); bend = lambda d: d * d / (2 * ER) * .87
    d = np.concatenate([np.arange(15, 2000, 8), np.arange(2000, D - 600, 12)]); g = float(ground(la, lo)[0]) + eye
    an = np.degrees(np.arctan2(ground(la + (MB[0] - la) * d / D, lo + (MB[1] - lo) * d / D) - bend(d) - g, d))
    return round(brg, 1), round(D / 1000, 1), round(float(math.degrees(math.atan2(MB[2] - bend(D) - g, D)) - an.max()), 2)
M = json.load(open(mapf)); rows = [(f"{p['t']} {p['n']}", p['p']) for p in M['places']] + [(f"top of {l['n']}", l['c'][-1][:2]) for l in M['lifts']]
for n, p in rows:
    b, km, mg = view(*p)
    if mg > 0 or n.startswith('view '): print(f'{n:40} {p[0]:.5f},{p[1]:.5f}  {b} deg  {km} km  margin {mg}')
