"""Cuts the two IGN background pictures into 512 px map tiles with a paler, snowier look and shaded slopes.
Usage: python3 make-tiles.py <raw folder> <site/ski/tiles>"""
import sys, math, os, json, gzip
import numpy as np
from PIL import Image, ImageEnhance, ImageChops
raw, out = sys.argv[1], sys.argv[2]
BOX = {'plan': (45.975, 6.625, 46.105, 6.80), 'detail': (45.99, 6.665, 46.087, 6.757)}
def merc(lat, lon):  # 0..1 world coordinates
    return (lon + 180) / 360, (1 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi) / 2
def snow(im):
    grey = im.convert('L').convert('RGB')
    im = Image.blend(im, grey, 0.7)
    im = ImageChops.multiply(im, Image.new('RGB', im.size, (240, 246, 255)))
    return Image.blend(im, Image.new('RGB', im.size, (252, 254, 255)), 0.45)
def relief():  # light from the north-west, as on printed maps; white where the slope faces it
    m = json.load(open(f'{raw}/dem.json')); W, H, b = m['W'], m['H'], m['box']
    z = np.frombuffer(gzip.open(f'{raw}/dem.i16.gz').read(), '<i2').reshape(H, W).astype('f4') / 10
    k = np.array([1, 4, 6, 4, 1], 'f4') / 16
    for ax in (0, 1, 0, 1): z = np.apply_along_axis(np.convolve, ax, z, k, 'same')
    z = np.asarray(Image.fromarray(z).resize((W // 2, H // 2), Image.BICUBIC)); step = (b[2] - b[0]) / (W // 2) * math.cos(math.radians(46.04))
    gy, gx = np.gradient(z, step); gx, gy = gx * 1.25, gy * 1.25
    def sun(az, alt):
        az, alt = math.radians(az), math.radians(alt); n = np.sqrt(gx ** 2 + gy ** 2 + 1)
        return np.clip((-gx * math.sin(az) * math.cos(alt) + gy * math.cos(az) * math.cos(alt) + math.sin(alt)) / n, 0, 1)
    s = 0.7 * sun(315, 42) + 0.3 * sun(270, 55); flat = 0.7 * math.sin(math.radians(42)) + 0.3 * math.sin(math.radians(55))
    d = np.clip((flat - s) / flat, 0, 1) ** 0.9                      # 0 lit or flat .. 1 in full shade
    return Image.fromarray((d * 255).astype('u1'))
SHADE = relief()
def shaded(im, box):
    s, w, n, e = box; S, Wd, N, E = BOX['plan']; X0, Y0 = merc(N, Wd); X1, Y1 = merc(S, E); x0, y0 = merc(n, w); x1, y1 = merc(s, e); q = SHADE.size
    a = SHADE.crop(((x0 - X0) / (X1 - X0) * q[0], (y0 - Y0) / (Y1 - Y0) * q[1], (x1 - X0) / (X1 - X0) * q[0], (y1 - Y0) / (Y1 - Y0) * q[1])).resize(im.size, Image.BICUBIC).point(lambda v: int(v * 0.5))
    return Image.composite(Image.new('RGB', im.size, (92, 106, 134)), im, a)
names, total = [], 0
for name, zooms in (('plan', (11, 12, 13, 14)), ('detail', (15,))):   # zooms for 512 px tiles
    im = shaded(snow(Image.open(f'{raw}/{name}.jpg').convert('RGB')), BOX[name])
    s, w, n, e = BOX[name]; x0, y0 = merc(n, w); x1, y1 = merc(s, e)
    for z in zooms:
        size = 2 ** z * 512
        W, H = round((x1 - x0) * size), round((y1 - y0) * size)
        big = im.resize((W, H), Image.LANCZOS); ox, oy = round(x0 * size), round(y0 * size)
        for tx in range(ox // 512, (ox + W - 1) // 512 + 1):
            for ty in range(oy // 512, (oy + H - 1) // 512 + 1):
                t = Image.new('RGB', (512, 512), (236, 241, 248)); t.paste(big, (ox - tx * 512, oy - ty * 512))
                if name == 'detail' and (tx * 512 < ox or ty * 512 < oy or tx * 512 + 512 > ox + W or ty * 512 + 512 > oy + H):
                    continue   # edge tiles would show a blank strip; the page falls back to the coarser level
                p = f'{z}/{tx}_{ty}.webp'; os.makedirs(f'{out}/{z}', exist_ok=True)
                t.save(f'{out}/{p}', quality=62, method=6); total += os.path.getsize(f'{out}/{p}'); names.append(p)
json.dump(names, open(f'{out}/list.json', 'w'))
print(len(names), 'tiles', round(total / 1e6, 1), 'MB', {z: sum(n.startswith(f'{z}/') for n in names) for z in range(11, 16)})
