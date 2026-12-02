"""Builds Nexora brand assets (app icons, favicon, logo mark, splash) from the supplied artwork."""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

IMG = sys.argv[1]       # folder with 1.png (icon) and 2.png (wordmark)
ROOT = sys.argv[2]      # project root
OUT_PREVIEW = sys.argv[3]
RES = os.path.join(ROOT, 'android/app/src/main/res')
PUBLIC = os.path.join(ROOT, 'public')
os.makedirs(OUT_PREVIEW, exist_ok=True)


def outside_mask(img: Image.Image, light: int) -> np.ndarray:
    """True for the light background connected to the image border (flood fill from the edges)."""
    lum = np.asarray(img.convert('L'))
    b = Image.fromarray(np.where(lum > light, 255, 0).astype(np.uint8)).copy()
    w, h = b.size
    seeds = [(x, 0) for x in range(0, w, 7)] + [(x, h - 1) for x in range(0, w, 7)] + [(0, y) for y in range(0, h, 7)] + [(w - 1, y) for y in range(0, h, 7)]
    for s in seeds:
        if b.getpixel(s) == 255:
            ImageDraw.floodfill(b, s, 128)
    return np.asarray(b) == 128


def fill_missing(rgb: np.ndarray, known: np.ndarray, radius: int) -> np.ndarray:
    """Fills unknown pixels with a smooth extension of the known ones (normalised blur)."""
    k = known.astype(np.float32)
    out = rgb.astype(np.float32).copy()
    acc = np.zeros_like(out)
    wsum = np.zeros(k.shape, np.float32)
    for r in (radius, radius * 2, radius * 4):
        m = Image.fromarray((k * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
        mw = np.asarray(m).astype(np.float32) / 255
        chans = []
        for c in range(3):
            ch = Image.fromarray(np.clip(out[..., c] * k, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
            chans.append(np.asarray(ch).astype(np.float32))
        est = np.stack(chans, -1) / np.maximum(mw[..., None], 1e-3)
        sel = (wsum < 0.5) & (mw > 0.02) & (~known)
        acc[sel] = est[sel]
        wsum[sel] = 1
    res = out.copy()
    res[~known] = acc[~known]
    return np.clip(res, 0, 255).astype(np.uint8)


# ------------------------------------------------------------------ the square icon artwork
src = Image.open(os.path.join(IMG, '1.png')).convert('RGB')
# The purple tile: rows / columns that are mostly dark (the glow and white around it are light).
lum = np.asarray(src.convert('L'))
dark = lum < 150
rows = np.where(dark.mean(1) > 0.3)[0]
cols = np.where(dark.mean(0) > 0.3)[0]
x0, x1, y0, y1 = int(cols.min()), int(cols.max()), int(rows.min()), int(rows.max())
# Corner radius: how far down the left edge first reaches the tile's left side.
radius = next(y for y in range(y0, y1) if dark[y, : x0 + 6].any()) - y0
print('tile', (x0, y0, x1, y1), 'radius', radius)
inset = 10
mask = Image.new('L', src.size, 0)
ImageDraw.Draw(mask).rounded_rectangle((x0 + inset, y0 + inset, x1 - inset, y1 - inset), radius=max(1, radius - inset), fill=255)
inside = np.asarray(mask) > 128
side = min(x1 - x0, y1 - y0) - 2 * inset
cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
box = (cx - side // 2, cy - side // 2, cx - side // 2 + side, cy - side // 2 + side)
tile = np.asarray(src.crop(box))
known = inside[box[1]:box[3], box[0]:box[2]]
full = Image.fromarray(fill_missing(tile, known, 12))  # full-bleed square, no white corners
full = full.resize((1024, 1024), Image.LANCZOS)
full.save(os.path.join(OUT_PREVIEW, 'full_bleed.png'))
edge = np.asarray(full)
bg = tuple(int(v) for v in np.median(np.concatenate([edge[:40, :].reshape(-1, 3), edge[-40:, :].reshape(-1, 3)]), axis=0))
print('background', '#%02X%02X%02X' % bg)


def rounded(img: Image.Image, radius_frac: float) -> Image.Image:
    s = img.size[0]
    m = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, s * 4 - 1, s * 4 - 1), radius=int(s * 4 * radius_frac), fill=255)
    m = m.resize((s, s), Image.LANCZOS)
    o = img.convert('RGBA')
    o.putalpha(m)
    return o


def circle(img: Image.Image) -> Image.Image:
    s = img.size[0]
    m = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(m).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    m = m.resize((s, s), Image.LANCZOS)
    o = img.convert('RGBA')
    o.putalpha(m)
    return o


def on_bg(img: Image.Image, scale: float, size: int) -> Image.Image:
    """Artwork scaled down inside a canvas of the icon's background (so circles / masks keep the whole logo)."""
    canvas = Image.new('RGB', (1024, 1024), bg)
    inner = int(1024 * scale)
    # Extend the art's own gradient outward instead of a flat colour.
    big = full.resize((inner, inner), Image.LANCZOS)
    canvas.paste(big, ((1024 - inner) // 2, (1024 - inner) // 2))
    known = np.zeros((1024, 1024), bool)
    o = (1024 - inner) // 2
    known[o:o + inner, o:o + inner] = True
    canvas = Image.fromarray(fill_missing(np.asarray(canvas), known, 30))
    return canvas.resize((size, size), Image.LANCZOS)


# ------------------------------------------------------------------ Android launcher icons
DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for d, k in DENS.items():
    folder = os.path.join(RES, f'mipmap-{d}')
    legacy = int(48 * k)
    rounded(full.resize((legacy * 4, legacy * 4), Image.LANCZOS), 0.22).resize((legacy, legacy), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher.png'))
    circle(on_bg(full, 0.86, legacy * 4)).resize((legacy, legacy), Image.LANCZOS).save(os.path.join(folder, 'ic_launcher_round.png'))
    # Adaptive foreground: 108dp layer, launchers show the centre ~72dp. The tile fills 80dp so
    # the whole logo stays visible in circle, squircle and rounded-square masks.
    fg_size = int(108 * k)
    fg = Image.new('RGBA', (fg_size, fg_size), (0, 0, 0, 0))
    art = int(fg_size * 74 / 108)
    fg.paste(full.resize((art, art), Image.LANCZOS).convert('RGBA'), ((fg_size - art) // 2, (fg_size - art) // 2))
    fg.save(os.path.join(folder, 'ic_launcher_foreground.png'))

with open(os.path.join(RES, 'values/ic_launcher_background.xml'), 'w', encoding='utf-8') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#%02X%02X%02X</color>\n</resources>\n' % bg)

# Play Store icon (512, full square; Play applies its own mask).
full.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT_PREVIEW, 'play_store_512.png'))

# ------------------------------------------------------------------ web: favicon, PWA icons
os.makedirs(os.path.join(PUBLIC, 'icons'), exist_ok=True)
fav = rounded(full, 0.22)
fav.save(os.path.join(PUBLIC, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
fav.resize((32, 32), Image.LANCZOS).save(os.path.join(PUBLIC, 'icons/favicon-32.png'))
for s in (192, 512):
    full.resize((s, s), Image.LANCZOS).save(os.path.join(PUBLIC, f'icons/icon-{s}.png'))
    on_bg(full, 0.8, s).save(os.path.join(PUBLIC, f'icons/icon-maskable-{s}.png'))
full.resize((180, 180), Image.LANCZOS).save(os.path.join(PUBLIC, 'icons/apple-touch-icon.png'))
rounded(full, 0.22).resize((256, 256), Image.LANCZOS).save(os.path.join(PUBLIC, 'icons/app-icon-256.png'))

# ------------------------------------------------------------------ logo: mark + full wordmark, transparent
word = Image.open(os.path.join(IMG, '2.png')).convert('RGB')


def white_to_alpha(img: Image.Image) -> Image.Image:
    """Background white (connected to the border) becomes transparent, with soft anti-aliased edges."""
    a = np.asarray(img).astype(np.float32)
    outside = outside_mask(img, 235)
    band = np.asarray(Image.fromarray((outside * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 128
    alpha = np.ones(outside.shape, np.float32)
    # Colour-to-alpha against white in the edge band.
    amax = np.max((255 - a) / 255, axis=2)
    alpha[band] = np.clip(amax[band] * 1.15, 0, 1)
    alpha[outside & (amax < 0.06)] = 0
    rgb = a.copy()
    sel = band & (alpha > 0)
    rgb[sel] = np.clip((a[sel] - 255 * (1 - alpha[sel, None])) / alpha[sel, None], 0, 255)
    out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


wa = white_to_alpha(word)
bb = wa.getbbox()
wa = wa.crop(bb)
# Mark = the "N" emblem left of the text. Find the first fully transparent column gap.
alpha = np.asarray(wa)[..., 3]
cols = (alpha > 40).sum(0)
gap_start = None
for x in range(int(wa.size[0] * 0.2), int(wa.size[0] * 0.5)):
    if cols[x] == 0:
        gap_start = x
        break
gx = gap_start or int(wa.size[0] * 0.34)
# Text part: every white pixel (letter holes too) becomes transparent; the emblem keeps its white calendar cells.
arr = np.asarray(wa).astype(np.float32).copy()
txt = arr[:, gx:, :3]
a_txt = np.clip(np.max((255 - txt) / 255, axis=2) * 1.1, 0, 1)
safe = np.maximum(a_txt, 1e-3)[..., None]
arr[:, gx:, :3] = np.clip((txt - 255 * (1 - a_txt[..., None])) / safe, 0, 255)
arr[:, gx:, 3] = a_txt * 255
wa = Image.fromarray(arr.astype(np.uint8), 'RGBA')
mark = wa.crop((0, 0, gx, wa.size[1]))
mark = mark.crop(mark.getbbox())
os.makedirs(os.path.join(PUBLIC, 'brand'), exist_ok=True)
h = 256
mark.resize((int(mark.size[0] * h / mark.size[1]), h), Image.LANCZOS).save(os.path.join(PUBLIC, 'brand/nexora-mark.png'), optimize=True)
w2 = 1400
wa.resize((w2, int(wa.size[1] * w2 / wa.size[0])), Image.LANCZOS).save(os.path.join(PUBLIC, 'brand/nexora-wordmark.png'), optimize=True)
print('mark', mark.size, 'gap', gap_start, 'wordmark', wa.size)

# ------------------------------------------------------------------ splash screens (white, centred icon)
icon_r = rounded(full, 0.22)
for root, _, files in os.walk(RES):
    if 'splash.png' in files and 'drawable' in os.path.basename(root):
        p = os.path.join(root, 'splash.png')
        w, hh = Image.open(p).size
        s = int(min(w, hh) * 0.28)
        canvas = Image.new('RGB', (w, hh), (255, 255, 255))
        ic = icon_r.resize((s, s), Image.LANCZOS)
        canvas.paste(ic, ((w - s) // 2, (hh - s) // 2), ic)
        canvas.save(p, optimize=True)

# Previews.
prev = Image.new('RGB', (1100, 420), (235, 235, 240))
prev.paste(rounded(full, 0.22).resize((200, 200)), (20, 20), rounded(full, 0.22).resize((200, 200)))
rc = circle(on_bg(full, 0.86, 200))
prev.paste(rc, (240, 20), rc)
fgp = Image.open(os.path.join(RES, 'mipmap-xxxhdpi/ic_launcher_foreground.png'))
ad = Image.new('RGBA', fgp.size, bg + (255,))
ad.alpha_composite(fgp)
ad = circle(ad.crop((72, 72, 360, 360)).convert('RGB')).resize((200, 200))
prev.paste(ad, (460, 20), ad)
mk = Image.open(os.path.join(PUBLIC, 'brand/nexora-mark.png'))
prev.paste(mk.resize((int(mk.size[0] * 160 / mk.size[1]), 160)), (700, 30), mk.resize((int(mk.size[0] * 160 / mk.size[1]), 160)))
dark = Image.new('RGB', (1060, 160), (20, 18, 40))
wm = Image.open(os.path.join(PUBLIC, 'brand/nexora-wordmark.png'))
wm2 = wm.resize((int(wm.size[0] * 140 / wm.size[1]), 140))
dark.paste(wm2, (10, 10), wm2)
prev.paste(dark, (20, 240))
prev.save(os.path.join(OUT_PREVIEW, 'preview.png'))
print('done')
