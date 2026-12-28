"""Cuts the two IGN background pictures into 512 px map tiles with a paler, snowier look.
Usage: python3 make-tiles.py <raw folder> <site/ski/tiles>"""
import sys, math, os, json
from PIL import Image, ImageEnhance, ImageChops
raw, out = sys.argv[1], sys.argv[2]
BOX = {'plan': (45.975, 6.625, 46.105, 6.80), 'detail': (45.99, 6.665, 46.087, 6.757)}
def merc(lat, lon):  # 0..1 world coordinates
    return (lon + 180) / 360, (1 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi) / 2
def snow(im):
    grey = im.convert('L').convert('RGB')
    im = Image.blend(im, grey, 0.62)
    im = ImageChops.multiply(im, Image.new('RGB', im.size, (240, 246, 255)))
    return Image.blend(im, Image.new('RGB', im.size, (250, 252, 255)), 0.22)
names, total = [], 0
for name, zooms in (('plan', (11, 12, 13, 14)), ('detail', (15,))):   # zooms for 512 px tiles
    im = snow(Image.open(f'{raw}/{name}.jpg').convert('RGB'))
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
