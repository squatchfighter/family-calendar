"""Contour lines (100 m) for the ski map, from the grid that fetch-dem.mjs saved.
Usage: python3 build-relief.py <raw folder> <site/ski/contours.json>"""
import sys, json, gzip, math
import numpy as np
from contourpy import contour_generator
raw, out = sys.argv[1], sys.argv[2]
m = json.load(open(f'{raw}/dem.json')); W, H, box = m['W'], m['H'], m['box']
z = np.frombuffer(gzip.open(f'{raw}/dem.i16.gz').read(), '<i2').reshape(H, W).astype('f4') / 10
def blur(a, s):
    k = np.exp(-np.arange(-3 * s, 3 * s + 1) ** 2 / (2 * s * s)); k /= k.sum(); r = len(k) // 2
    a = np.pad(a, r, 'edge'); a = np.apply_along_axis(np.convolve, 0, a, k, 'valid'); return np.apply_along_axis(np.convolve, 1, a, k, 'valid')
z = blur(z, 4)[::3, ::3]; h, w = z.shape
R = 6378137; mx = np.linspace(box[0], box[0] + (box[2] - box[0]) * (w - 1) * 3 / W, w); my = np.linspace(box[3], box[3] - (box[3] - box[1]) * (h - 1) * 3 / H, h)
COS = math.cos(math.radians(46.04))
def simplify(p, tol):  # Douglas-Peucker
    keep = np.zeros(len(p), bool); keep[0] = keep[-1] = True; st = [(0, len(p) - 1)]
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        d = p[b] - p[a]; L = np.hypot(*d); q = p[a + 1:b] - p[a]
        e = np.abs(q[:, 0] * d[1] - q[:, 1] * d[0]) / L if L > 1 else np.hypot(q[:, 0], q[:, 1])
        i = int(e.argmax())
        if e[i] > tol: keep[a + 1 + i] = True; st += [(a, a + 1 + i), (a + 1 + i, b)]
    return p[keep]
g = contour_generator(mx, my, z); res = []; n = 0
for lev in range(700, 2800, 100):
    for p in g.lines(lev):
        if np.hypot(*np.diff(p, axis=0).T).sum() * COS < 700: continue
        p = simplify(p, 7 / COS); n += len(p)
        lat = np.degrees(2 * np.arctan(np.exp(p[:, 1] / R)) - math.pi / 2); lon = np.degrees(p[:, 0] / R)
        a, o = np.round(lat * 1e5).astype(int), np.round(lon * 1e5).astype(int)
        res.append([lev, int(a[0]), int(o[0]), np.column_stack([np.diff(a), np.diff(o)]).ravel().tolist()])   # first point, then steps, in 1e-5 degrees
json.dump(res, open(out, 'w'), separators=(',', ':')); print(len(res), 'lines', n, 'points')
