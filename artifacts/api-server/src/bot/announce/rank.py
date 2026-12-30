"""Imaginile de nivel: /rank, anunțul de nivel nou și /toplvl, fiecare cu peisajul temei.

JSON pe stdin, GIF pe stdout:
  {kind: "rank", scene, name, level, next, progress (0..1), xp_text, total, place, left, avatar, booster}
  {kind: "level", scene, name, from, level, progress, xp_text, total, avatar, simple}   `simple` = fără omulețul 3D
  {kind: "top", scene, title, note, rows: [{name, level, xp, share (0..1), scene, avatar, me}]}
"""
import json
import math
import os
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import render as base  # noqa: E402
import hall  # noqa: E402
import people  # noqa: E402
from cards import SANS, SERIF, label  # noqa: E402
from PIL import Image, ImageChops, ImageDraw, ImageFilter  # noqa: E402

W, H = 1040, 400
S = 2
# Încărcarea ține primele cadre, apoi bara rămâne plină cât trebuie și sclipește.
FILL, HOLD = 16, 18
FRAMES = FILL + HOLD
CHARGE, LEVEL_FRAMES, TOP_FRAMES = 12, 42, 38

# cerul (sus, jos), siluetele (departe, aproape), bara (început, capăt), textul principal, ce plutește, felul
SCENES = {
    "cenusa": dict(sky=((14, 8, 8), (120, 38, 12)), hills=((52, 20, 12), (20, 9, 8)), bar=((196, 54, 18), (255, 190, 92)), text=(255, 214, 160), spark=(255, 170, 90), motion="up"),
    "gheata": dict(sky=((8, 22, 48), (74, 140, 186)), hills=((92, 150, 190), (30, 66, 104)), bar=((52, 132, 220), (206, 244, 255)), text=(214, 240, 255), spark=(240, 250, 255), motion="down"),
    "noapte": dict(sky=((10, 8, 34), (64, 40, 128)), hills=((38, 26, 86), (15, 11, 42)), bar=((112, 74, 230), (232, 200, 255)), text=(230, 216, 255), spark=(236, 226, 255), motion="twinkle"),
    "padure": dict(sky=((6, 22, 18), (44, 104, 66)), hills=((24, 68, 46), (7, 26, 20)), bar=((44, 146, 74), (214, 250, 122)), text=(222, 248, 190), spark=(216, 255, 130), motion="fireflies"),
    "ocean": dict(sky=((4, 20, 40), (10, 112, 128)), hills=((10, 78, 100), (4, 34, 54)), bar=((10, 140, 168), (150, 255, 232)), text=(196, 255, 244), spark=(190, 255, 250), motion="up"),
    "craciun": dict(sky=((10, 16, 42), (86, 38, 58)), hills=((214, 226, 240), (160, 184, 212)), bar=((186, 28, 40), (255, 214, 120)), text=(255, 238, 214), spark=(255, 255, 255), motion="down"),
    "galaxie": dict(sky=((8, 4, 26), (92, 18, 104)), hills=((48, 14, 74), (18, 6, 38)), bar=((210, 40, 170), (110, 220, 255)), text=(255, 214, 250), spark=(255, 255, 255), motion="twinkle"),
    "aur": dict(sky=((24, 16, 4), (150, 100, 22)), hills=((92, 60, 14), (34, 22, 6)), bar=((190, 126, 22), (255, 246, 190)), text=(255, 236, 170), spark=(255, 236, 160), motion="up"),
    "neon": dict(sky=((14, 4, 38), (120, 14, 110)), hills=((36, 10, 76), (12, 4, 32)), bar=((255, 40, 160), (60, 240, 255)), text=(170, 248, 255), spark=(255, 120, 230), motion="twinkle"),
}


def mix(a, b, t):
    return tuple(int(x + (y - x) * t) for x, y in zip(a, b))


def gradient(top, bottom):
    strip = Image.new("RGB", (1, H))
    for y in range(H):
        strip.putpixel((0, y), mix(top, bottom, (y / H) ** 1.35))
    return strip.resize((W, H))


def ridge(d, rnd, y, rough, color, steps):
    points, x = [(0, H * S)], 0
    while x <= W:
        points.append((x * S, (y + rnd.uniform(-rough, rough)) * S))
        x += rnd.uniform(steps * 0.6, steps * 1.4)
    d.polygon([*points, (W * S, y * S), (W * S, H * S)], fill=color)


def fir(d, x, y, size, color, snow=None):
    for k in range(3):
        top, half = y - size + k * size * 0.26, size * (0.2 + k * 0.1)
        low = top + size * 0.42
        d.polygon([(x * S, top * S), ((x - half) * S, low * S), ((x + half) * S, low * S)], fill=color)
        if snow:
            d.polygon([(x * S, top * S), ((x - half * 0.5) * S, (top + size * 0.17) * S), (x * S, (top + size * 0.13) * S), ((x + half * 0.5) * S, (top + size * 0.17) * S)], fill=snow)
    d.rectangle(((x - size * 0.04) * S, (y - size * 0.1) * S, (x + size * 0.04) * S, y * S), fill=color)


def glow_disc(img, cx, cy, r, color, blur, alpha=255):
    light = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(light).ellipse((cx - r, cy - r, cx + r, cy + r), fill=color + (alpha,))
    return Image.alpha_composite(img, light.filter(ImageFilter.GaussianBlur(blur)))


def castle(d, x, y, k, color, window):
    """Cetate: turnuri cu creneluri și ferestre aprinse."""
    for dx, w, h in ((-92, 40, 92), (-46, 92, 66), (0, 48, 132), (52, 86, 74), (104, 38, 104)):
        left, right, top = x + (dx - w / 2) * k, x + (dx + w / 2) * k, y - h * k
        d.rectangle((left * S, top * S, right * S, (y + 40) * S), fill=color)
        tooth = 8 * k
        t = left
        while t < right - 1:
            d.rectangle((t * S, (top - tooth) * S, min(right, t + tooth) * S, (top + 1) * S), fill=color)
            t += tooth * 1.8
        if w < 60:
            d.polygon([((left - 3) * S, (top - tooth) * S), ((right + 3) * S, (top - tooth) * S), ((left + right) / 2 * S, (top - 40 * k) * S)], fill=color)
        mid = (left + right) / 2
        d.rounded_rectangle(((mid - 3 * k) * S, (top + 16 * k) * S, (mid + 3 * k) * S, (top + 28 * k) * S), radius=3 * S, fill=window)


def landscape(name, scene):
    rnd = random.Random(name)
    img = gradient(*scene["sky"]).convert("RGBA")
    far, near = scene["hills"]
    if name in ("noapte", "gheata", "galaxie", "craciun", "neon"):
        sd = ImageDraw.Draw(img)
        for _ in range(150 if name == "galaxie" else 80):
            x, y, r = rnd.uniform(0, W), rnd.uniform(0, H * 0.66), rnd.choice((0.6, 0.8, 1.2))
            sd.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, rnd.randrange(60, 200)))
    if name == "cenusa":
        img = glow_disc(img, 840, 300, 150, (255, 96, 30), 70, 200)
    elif name == "noapte":
        img = glow_disc(img, 700, 100, 74, (190, 170, 255), 40, 150)
        md = Image.new("RGBA", (120 * S, 120 * S), (0, 0, 0, 0))
        ImageDraw.Draw(md).ellipse((10 * S, 10 * S, 110 * S, 110 * S), fill=(246, 238, 255, 255))
        ImageDraw.Draw(md).ellipse((38 * S, 0, 128 * S, 96 * S), fill=(0, 0, 0, 0))
        img.alpha_composite(md.resize((120, 120), Image.Resampling.LANCZOS), (640, 40))
    elif name == "gheata":
        aurora = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ad = ImageDraw.Draw(aurora)
        for k, color in enumerate(((90, 255, 200), (110, 180, 255), (170, 130, 255))):
            ad.line([(x, 70 + k * 34 + math.sin(x / 105 + k) * 26) for x in range(420, W + 40, 20)], fill=color + (150,), width=24)
        img = Image.alpha_composite(img, aurora.filter(ImageFilter.GaussianBlur(20)))
    elif name == "galaxie":
        for cx, cy, r, color, a in ((700, 90, 170, (255, 60, 200), 110), (930, 210, 150, (60, 120, 255), 120), (560, 230, 120, (150, 60, 255), 90)):
            img = glow_disc(img, cx, cy, r, color, 62, a)
        planet = Image.new("RGBA", (260 * S, 180 * S), (0, 0, 0, 0))
        pd = ImageDraw.Draw(planet)
        pd.ellipse((70 * S, 30 * S, 190 * S, 150 * S), fill=(255, 170, 120, 255))
        for k, color in enumerate(((255, 196, 150), (232, 124, 118), (255, 210, 170), (206, 96, 128))):
            pd.rectangle((70 * S, (44 + k * 26) * S, 190 * S, (56 + k * 26) * S), fill=color)
        disc = Image.new("L", planet.size, 0)
        ImageDraw.Draw(disc).ellipse((70 * S, 30 * S, 190 * S, 150 * S), fill=255)
        shade = Image.new("RGBA", planet.size, (20, 0, 40, 0))
        ImageDraw.Draw(shade).ellipse((92 * S, 40 * S, 250 * S, 200 * S), fill=(20, 0, 40, 150))
        body = Image.composite(Image.alpha_composite(planet, shade.filter(ImageFilter.GaussianBlur(14 * S))), Image.new("RGBA", planet.size, (0, 0, 0, 0)), disc)
        ring = Image.new("RGBA", planet.size, (0, 0, 0, 0))
        ImageDraw.Draw(ring).ellipse((14 * S, 66 * S, 246 * S, 114 * S), outline=(255, 226, 190, 235), width=7 * S)
        front = ring.copy()
        front.paste((0, 0, 0, 0), (0, 0, planet.size[0], 90 * S))
        whole = Image.alpha_composite(Image.alpha_composite(ring, body), front).rotate(14, resample=Image.Resampling.BICUBIC)
        img.alpha_composite(whole.resize((260, 180), Image.Resampling.LANCZOS), (590, 6))
    elif name == "aur":
        rays = Image.new("RGBA", img.size, (0, 0, 0, 0))
        rd = ImageDraw.Draw(rays)
        for k in range(26):
            a = math.pi + k * math.pi / 13
            if k % 2:
                rd.polygon([(850, 250), (850 + math.cos(a) * 1100, 250 + math.sin(a) * 1100), (850 + math.cos(a + 0.12) * 1100, 250 + math.sin(a + 0.12) * 1100)], fill=(255, 226, 130, 46))
        img = Image.alpha_composite(img, rays.filter(ImageFilter.GaussianBlur(3)))
        img = glow_disc(img, 850, 250, 90, (255, 236, 160), 36, 230)
    elif name == "neon":
        img = glow_disc(img, 720, 190, 120, (255, 60, 170), 44, 170)
        sun = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ud = ImageDraw.Draw(sun)
        for y in range(80, 300):
            half = math.sqrt(max(0, 110 ** 2 - (y - 190) ** 2))
            if not (y > 180 and (y - 180) % 22 < (y - 180) / 12):
                ud.line((720 - half, y, 720 + half, y), fill=mix((255, 226, 90), (255, 40, 150), (y - 80) / 220) + (255,))
        img = Image.alpha_composite(img, sun)
    elif name == "ocean":
        shafts = Image.new("RGBA", img.size, (0, 0, 0, 0))
        hd = ImageDraw.Draw(shafts)
        for x in (520, 640, 780, 900, 1000):
            hd.polygon([(x, -10), (x + 46, -10), (x - 60, H), (x - 180, H)], fill=(170, 255, 240, 44))
        img = Image.alpha_composite(img, shafts.filter(ImageFilter.GaussianBlur(16)))
    ground = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(ground)
    if name == "neon":
        d.rectangle((0, 300 * S, W * S, H * S), fill=near + (255,))
        for k in range(-16, 34):
            d.line(((520 + (k - 9) * 34) * S, 300 * S, (520 + (k - 9) * 150) * S, H * S), fill=(255, 60, 200, 190), width=S)
        for k in range(8):
            y = 300 + 100 * (k / 7) ** 1.9
            d.line((0, y * S, W * S, y * S), fill=(90, 230, 255, 200), width=S)
    elif name == "ocean":
        ridge(d, rnd, 330, 14, far + (255,), 90)
        ridge(d, rnd, 366, 9, near + (255,), 60)
        for x in (560, 640, 742, 880, 960, 1010):
            tall = rnd.uniform(60, 130)
            for side in (-1, 0, 1):
                d.line([((x + side * 12 + math.sin(k / 2.2 + side) * 8) * S, (376 - tall * k / 9) * S) for k in range(10)], fill=mix(near, (30, 150, 130), 0.5) + (255,), width=7 * S, joint="curve")
    else:
        peaks = name in ("gheata", "galaxie", "noapte")
        ridge(d, rnd, 286 if peaks else 306, 46 if peaks else 20, far + (255,), 74 if peaks else 100)
        if name == "cenusa":
            castle(d, 838, 322, 1.0, (26, 11, 10, 255), (255, 196, 96, 255))
        if name in ("padure", "craciun"):
            for _ in range(26):
                x = rnd.uniform(380, W + 10)
                fir(d, x, rnd.uniform(334, 356), rnd.uniform(70, 150), mix((8, 34, 26) if name == "padure" else (22, 62, 52), far if name == "padure" else (40, 90, 80), rnd.uniform(0, 0.5)) + (255,), (240, 248, 255, 255) if name == "craciun" else None)
        if name == "aur":
            castle(d, 850, 330, 1.05, (54, 34, 8, 255), (255, 246, 196, 255))
        ridge(d, rnd, 350, 12, near + (255,), 80)
    return Image.alpha_composite(img, ground.resize((W, H), Image.Resampling.LANCZOS))


def panel(img, scene):
    """Stânga mai închisă, ca textul să se citească peste orice peisaj, și un chenar fin."""
    veil = Image.new("L", (W, 1), 0)
    for x in range(W):
        veil.putpixel((x, 0), int(172 * max(0.0, 1 - max(0, x - 340) / 470)))
    dark = Image.new("RGBA", (W, H), mix(scene["sky"][0], (0, 0, 0), 0.45) + (255,))
    img = Image.composite(dark, img, veil.resize((W, H)))
    low = Image.new("L", (1, H), 0)
    for y in range(H):
        low.putpixel((0, y), int(120 * max(0.0, (y - 230) / 170)))
    img = Image.composite(dark, img, low.resize((W, H)))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((12, 12, W - 13, H - 13), radius=20, outline=mix(scene["bar"][1], scene["bar"][0], 0.4), width=2)
    return img


def particles(scene):
    rnd = random.Random(5)
    bits = [(rnd.uniform(16, W - 16), rnd.uniform(0, 1), rnd.uniform(1.1, 3.1), rnd.choice((1, 1, 2)), rnd.uniform(0, 6.28), rnd.uniform(14, H - 60)) for _ in range(60)]
    color, motion = scene["spark"], scene["motion"]

    def draw(t):
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        for x, phase, r, speed, ph, still in bits:
            p = (phase + t * speed) % 1
            if motion == "twinkle":
                xx, y, a = x, still, int(255 * (0.5 + 0.5 * math.sin((t * speed + phase) * 6.283)) ** 2)
            elif motion == "fireflies":
                xx, y = x + math.sin((t * speed + phase) * 6.283) * 26, still + 40 + math.cos((t + phase) * 6.283) * 14
                a = int(255 * (0.5 + 0.5 * math.sin((t * speed + ph) * 6.283)))
            else:
                y = 10 + p * (H - 20) if motion == "down" else H - 14 - p * (H - 28)
                xx, a = x + math.sin(p * 6.283 + ph) * 14, int(255 * math.sin(p * math.pi))
            d.ellipse((xx - r * 2.4, y - r * 2.4, xx + r * 2.4, y + r * 2.4), fill=color + (a // 4,))
            d.ellipse((xx - r, y - r, xx + r, y + r), fill=color + (a,))
        return layer.filter(ImageFilter.GaussianBlur(0.5))
    return draw


def bar_fill(start, end, width, height):
    """Umplerea barei: trecere de culoare, dungi oblice și lumina de sus."""
    fill = Image.new("RGB", (width, height))
    fd = ImageDraw.Draw(fill)
    for k in range(width):
        fd.line((k, 0, k, height), fill=mix(start, end, k / width))
    white = Image.new("RGB", fill.size, (255, 255, 255))
    stripes = Image.new("L", fill.size, 0)
    zd = ImageDraw.Draw(stripes)
    for k in range(-60, width + 60, 44):
        zd.polygon([(k, height), (k + 22, height), (k + 44, 0), (k + 22, 0)], fill=34)
    fill = Image.composite(white, fill, stripes)
    gloss = Image.new("L", fill.size, 0)
    ImageDraw.Draw(gloss).rounded_rectangle((8, height // 10, width - 8, height * 3 // 8), radius=height * 3 // 20, fill=70)
    return Image.composite(white, fill, gloss)


def bar_mask(full, height, width):
    mask = Image.new("L", (full * S, height * S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, max(height, width) * S, height * S - 1), radius=height * S // 2, fill=255)
    return mask.resize((full, height), Image.Resampling.LANCZOS)


def shine(fill, length, t):
    """O sclipire care trece peste partea umplută."""
    at = int(-80 + (length + 160) * t)
    light = Image.new("L", fill.size, 0)
    ImageDraw.Draw(light).polygon([(at, fill.height), (at + 40, fill.height), (at + 66, 0), (at + 26, 0)], fill=170)
    return Image.composite(Image.new("RGB", fill.size, (255, 255, 255)), fill, light.filter(ImageFilter.GaussianBlur(7)))


def trough(img, x0, x1, y0, y1, scene, pad=4):
    """Șanțul gol al barei."""
    w, h = x1 - x0 + pad * 2 + 2, y1 - y0 + pad * 2 + 2
    layer = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle((S, S, (w - 1) * S, (h - 1) * S), radius=h * S // 2, fill=mix(scene["sky"][0], (0, 0, 0), 0.55) + (235,), outline=mix(*scene["bar"], 0.35) + (255,), width=2 * S)
    img.alpha_composite(layer.resize((w, h), Image.Resampling.LANCZOS), (x0 - pad - 1, y0 - pad - 1))


def ring(img, cx, cy, radius, start, end, share):
    side = radius + 23
    layer = Image.new("RGBA", (side * 2 * S, side * 2 * S), (0, 0, 0, 0))
    rd = ImageDraw.Draw(layer)
    c, r = side * S, (radius + 11) * S
    rd.arc((c - r, c - r, c + r, c + r), 0, 360, fill=mix(start, (0, 0, 0), 0.5) + (255,), width=8 * S)
    if share > 0:
        rd.arc((c - r, c - r, c + r, c + r), -90, -90 + 360 * share, fill=end + (255,), width=8 * S)
    img.alpha_composite(layer.resize((side * 2, side * 2), Image.Resampling.LANCZOS), (cx - side, cy - side))


def face(img, cx, cy, radius, encoded, name, scene, rim=14):
    """Poza rotundă a membrului; fără poză, prima literă."""
    base.disc(img, cx, cy, radius + rim, mix(scene["sky"][0], (0, 0, 0), 0.4) + (255,))
    avatar = base.picture(encoded, radius * 2)
    if avatar:
        img.alpha_composite(avatar, (cx - radius, cy - radius))
    else:
        base.disc(img, cx, cy, radius, mix(scene["bar"][0], (0, 0, 0), 0.55) + (255,))
        ImageDraw.Draw(img).text((cx, cy), name[:1].upper(), font=base.font(SERIF, int(radius * 0.96)), fill=scene["text"], anchor="mm")
    return img


def crown(img, cx, bottom, size, color):
    w, h = size, int(size * 0.62)
    layer = Image.new("RGBA", (w * 4, h * 4), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    p = lambda x, y: (x * w * 4, y * h * 4)
    d.polygon([p(0.08, 0.95), p(0.02, 0.3), p(0.28, 0.58), p(0.5, 0.06), p(0.72, 0.58), p(0.98, 0.3), p(0.92, 0.95)], fill=color + (255,))
    d.rectangle((*p(0.08, 0.8), *p(0.92, 0.97)), fill=mix(color, (120, 60, 10), 0.35) + (255,))
    img.alpha_composite(layer.resize((w, h), Image.Resampling.LANCZOS), (cx - w // 2, max(0, bottom - h)))


def one_palette(frames, picks, boxes, source=(-4,)):
    """O singură paletă pentru toate cadrele; barele intră de mai multe ori, ca trecerea de culoare să fie lină."""
    w, h = frames[0].size
    parts = [frames[n] for n in picks] + [frames[n].crop(box) for n in source for box in boxes]
    sample = Image.new("RGB", (w, sum(part.height for part in parts)))
    y = 0
    for part in parts:
        for x in range(0, w, part.width):
            sample.paste(part, (x, y))
        y += part.height
    palette = sample.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    return [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]


def rank(data):
    key = data.get("scene") if data.get("scene") in SCENES else "cenusa"
    scene = SCENES[key]
    base.H = H
    progress = max(0.0, min(1.0, float(data.get("progress") or 0)))
    name = label(data.get("name"), "Un membru")
    start, end = scene["bar"]
    ground = panel(landscape(key, scene), scene)
    # Tot ce se citește stă pe un strat al lui, deasupra scânteilor.
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    cx, cy, radius = 172, 156, 92
    img = glow_disc(img, cx, cy, radius + 22, end, 26, 110)
    face(img, cx, cy, radius, data.get("avatar"), name, scene)

    x, right = 316, W - 60
    d = ImageDraw.Draw(img)
    level = int(data.get("level") or 0)
    tag = " ".join("BOOSTER" if data.get("booster") else "RANG DE ACTIVITATE")
    d.text((x, 62), tag, font=base.font(SANS, 17), fill=mix(end, (255, 255, 255), 0.15), anchor="lm")
    title, big = base.fitted(d, name, SERIF, 64, 28, right - x - d.textlength(str(int(data.get("level") or 0)), font=base.font(SERIF, 96)) - 40)
    d.text((x + 2, 121), title, font=big, fill=(0, 0, 0, 150), anchor="lm")
    d.text((x, 118), title, font=big, fill=scene["text"], anchor="lm")
    # Nivelul, mare, în dreapta
    d.text((right, 62), "N I V E L", font=base.font(SANS, 17), fill=mix(end, (255, 255, 255), 0.15), anchor="rm")
    d.text((right + 2, 125), str(level), font=base.font(SERIF, 96), fill=(0, 0, 0, 170), anchor="rm")
    d.text((right, 121), str(level), font=base.font(SERIF, 96), fill=(255, 255, 255), anchor="rm")
    # Trei cifre scurte
    left = x
    for title, value in (("XP total", data.get("total")), ("Locul lunii", data.get("place")), ("Până la nivelul " + str(data.get("next") or level + 1), data.get("left"))):
        value = label(value)
        if not value:
            continue
        small, strong = base.font(SANS, 16), base.font(SANS, 25)
        d.text((left, 194), title, font=small, fill=mix(scene["text"], scene["sky"][0], 0.25), anchor="lm")
        d.text((left, 224), value, font=strong, fill=(255, 255, 255), anchor="lm")
        left += max(d.textlength(title, font=small), d.textlength(value, font=strong)) + 44

    # Bara: șanțul gol rămâne pe fundal, umplerea se desenează la fiecare cadru.
    bx0, bx1, by0, by1 = 60, W - 60, 300, 340
    trough(img, bx0, bx1, by0, by1, scene)
    d = ImageDraw.Draw(img)
    d.text((bx0 + 4, 368), label(data.get("xp_text")), font=base.font(SANS, 21), fill=(255, 255, 255), anchor="lm")
    fill = bar_fill(start, end, bx1 - bx0, by1 - by0)
    percent = base.font(SANS, 21)
    drift = particles(scene)
    still = img

    frames = []
    for n in range(FRAMES):
        t = n / FRAMES
        grow = min(1.0, n / (FILL - 1))
        done = 1 - (1 - grow) ** 3
        now = progress * done
        frame = Image.alpha_composite(Image.alpha_composite(ground, drift(t)), still)
        width = int(fill.width * now)
        if progress > 0:
            mask = bar_mask(fill.width, fill.height, width)
            tip = bx0 + max(fill.height, width) - 14
            strength = 230 if grow < 1 else int(120 + 60 * math.sin((n - FILL) / HOLD * 6.283))
            frame = glow_disc(frame, tip, (by0 + by1) // 2, 26, end, 16, strength)
            shown = fill
            if grow >= 1:
                # După ce s-a umplut, o sclipire trece peste bară.
                shown = shine(fill, max(fill.height, width), (n - FILL) / HOLD)
            frame.paste(shown, (bx0, by0), mask)
        fdraw = ImageDraw.Draw(frame)
        # Inelul din jurul pozei se umple odată cu bara.
        ring(frame, cx, cy, radius, start, end, now)
        fdraw.text((bx1 - 4, 368), f"{int(round(now * 100))}%", font=percent, fill=mix(end, (255, 255, 255), 0.3), anchor="rm")
        frames.append(frame.convert("RGB"))
    return one_palette(frames, (0, FILL, FRAMES - 4), [(bx0 - 6, by0 - 6, bx1 + 6, by1 + 6)] * 8)


def level_up(data):
    """Bara veche se umple, numărul se schimbă cu o explozie, apoi pornește bara nouă."""
    key = data.get("scene") if data.get("scene") in SCENES else "cenusa"
    scene = SCENES[key]
    base.H = H
    start, end = scene["bar"]
    name = label(data.get("name"), "Un membru")
    level, before = int(data.get("level") or 0), int(data.get("from") or 0)
    progress = max(0.0, min(1.0, float(data.get("progress") or 0)))
    ground = panel(landscape(key, scene), scene)
    still = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    cx, cy, radius = 172, 156, 92
    still = face(glow_disc(still, cx, cy, radius + 22, end, 26, 110), cx, cy, radius, data.get("avatar"), name, scene)
    x, nx, ny = 316, 880, 128
    d = ImageDraw.Draw(still)
    title, big = base.fitted(d, name, SERIF, 60, 28, nx - 120 - x)
    d.text((x + 2, 109), title, font=big, fill=(0, 0, 0, 150), anchor="lm")
    d.text((x, 106), title, font=big, fill=scene["text"], anchor="lm")
    d.text((x, 164), f"a urcat de la nivelul {before} la {level}", font=base.font(SANS, 25), fill=(255, 255, 255), anchor="lm")
    d.text((x, 210), f"{label(data.get('total'), '0')} XP în total", font=base.font(SANS, 21), fill=mix(scene["text"], scene["sky"][0], 0.2), anchor="lm")
    bx0, bx1, by0, by1 = 60, W - 60, 300, 340
    trough(still, bx0, bx1, by0, by1, scene)
    fill = bar_fill(start, end, bx1 - bx0, by1 - by0)
    drift = particles(scene)
    rnd = random.Random(level)
    bits = [(rnd.uniform(0, 6.283), rnd.uniform(90, 330), rnd.uniform(3, 8), rnd.choice((start, end, scene["spark"], (255, 255, 255)))) for _ in range(70)]

    def number(value, size, color):
        d = ImageDraw.Draw(frame)
        fnt = base.font(SERIF, max(8, int(size)))
        d.text((nx + 3, ny + 5), str(value), font=fnt, fill=(0, 0, 0, 190), anchor="mm")
        d.text((nx, ny), str(value), font=fnt, fill=color, anchor="mm")

    size = 150 if level < 100 else 120
    frames = []
    for n in range(LEVEL_FRAMES):
        boom = n - CHARGE
        frame = Image.alpha_composite(Image.alpha_composite(ground, drift(n / LEVEL_FRAMES)), still)
        if boom < 0:
            now = 0.55 + 0.45 * ((n + 1) / CHARGE) ** 2
            # Numărul vechi tremură tot mai tare, până cedează.
            number(before, size * (0.72 + 0.06 * math.sin(n * 2.4) * n / CHARGE), mix(scene["text"], scene["sky"][0], 0.35))
        else:
            t = boom / (LEVEL_FRAMES - CHARGE - 1)
            now = progress * (1 - (1 - min(1.0, boom / 12)) ** 3)
            fade = max(0.0, 1 - boom / 9)
            layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            ld = ImageDraw.Draw(layer)
            for k in range(14):
                a = k * math.pi / 7 + t * 0.9
                ld.polygon([(nx, ny), (nx + math.cos(a) * 300, ny + math.sin(a) * 300), (nx + math.cos(a + 0.16) * 300, ny + math.sin(a + 0.16) * 300)], fill=end + (int(34 + 70 * fade),))
            hole = Image.new("L", (W, H), 0)
            ImageDraw.Draw(hole).ellipse((nx - 170, ny - 170, nx + 170, ny + 170), fill=255)
            layer.putalpha(ImageChops.multiply(layer.getchannel("A"), hole.filter(ImageFilter.GaussianBlur(40))))
            frame = Image.alpha_composite(frame, layer)
            if fade > 0:
                frame = glow_disc(frame, nx, ny, int(60 + 90 * (1 - fade)), (255, 255, 255), 30, int(235 * fade))
                wave = 60 + boom * 34
                shock = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                ImageDraw.Draw(shock).ellipse((nx - wave, ny - wave, nx + wave, ny + wave), outline=end + (int(255 * fade),), width=6)
                frame = Image.alpha_composite(frame, shock)
            burst = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            bd = ImageDraw.Draw(burst)
            flight = min(1.0, boom / 14)
            for a, far, r, color in bits:
                out = far * (1 - (1 - flight) ** 2)
                px, py = nx + math.cos(a) * out, ny + math.sin(a) * out * 0.8 + 90 * flight * flight
                if flight < 1:
                    bd.rectangle((px - r, py - r * 0.6, px + r, py + r * 0.6), fill=color + (int(255 * (1 - flight ** 3)),))
            frame = Image.alpha_composite(frame, burst)
            pop = 1 + 0.45 * math.exp(-boom / 2.2) * math.cos(boom * 0.9)
            number(level, size * pop, (255, 255, 255))
        width = int(fill.width * now)
        shown = fill
        if boom >= 12:
            shown = shine(fill, max(fill.height, width), (boom - 12) / (LEVEL_FRAMES - CHARGE - 12))
        if now > 0:
            tip = bx0 + max(fill.height, width) - 14
            frame = glow_disc(frame, tip, (by0 + by1) // 2, 26, end, 16, 220)
            frame.paste(shown, (bx0, by0), bar_mask(fill.width, fill.height, width))
        ring(frame, cx, cy, radius, start, end, now)
        fd = ImageDraw.Draw(frame)
        fd.text((bx0 + 4, 368), f"Nivelul {before}" if boom < 0 else label(data.get("xp_text")), font=base.font(SANS, 21), fill=(255, 255, 255), anchor="lm")
        fd.text((bx1 - 4, 368), f"{int(round(now * 100))}%", font=base.font(SANS, 21), fill=mix(end, (255, 255, 255), 0.3), anchor="rm")
        frames.append(frame.convert("RGB"))
    return one_palette(frames, (2, CHARGE + 1, CHARGE + 5, LEVEL_FRAMES - 3), [(bx0 - 6, by0 - 6, bx1 + 6, by1 + 6)] * 6, source=(CHARGE - 1, LEVEL_FRAMES - 3))


# Unde stă numărul în filmul de nivel (scripts/sali/9-nivel.js) și de la ce cadru pornește bucla.
MIDDLE, SOIL, STEPS, START = 771, 378, 72, 50
ERUPT, SWAP = 0.272, 0.95


def level_up_3d(data):
    """Omulețul cu poza membrului stă pe numărul vechi, de piatră; numărul nou, de aur, iese din pământ și îl aruncă în sus."""
    key = data.get("scene") if data.get("scene") in SCENES else "cenusa"
    scene = SCENES[key]
    base.H = H
    start, end = scene["bar"]
    name = label(data.get("name"), "Un membru")
    level, before = int(data.get("level") or 0), int(data.get("from") or 0)
    progress = max(0.0, min(1.0, float(data.get("progress") or 0)))
    ground = panel(landscape(key, scene), scene)
    x0, x1, by0, by1 = 60, 552, 292, 326
    still = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(still)
    d.text((x0, 76), "Nivel nou", font=base.font(SANS, 24), fill=mix(end, (255, 255, 255), 0.2), anchor="lm")
    face_of = hall.TITLE if set(name) <= hall.KNOWN else SERIF
    title, big = base.fitted(d, name, face_of, 74, 28, x1 - x0)
    d.text((x0 + 2, 137), title, font=big, fill=(0, 0, 0, 170), anchor="lm")
    d.text((x0, 133), title, font=big, fill=scene["text"], anchor="lm")
    line, small = base.fitted(d, f"a urcat de la nivelul {before} la {level}", SANS, 27, 16, x1 - x0)
    d.text((x0, 196), line, font=small, fill=(255, 255, 255), anchor="lm")
    d.text((x0, 238), f"{label(data.get('total'), '0')} XP în total", font=base.font(SANS, 21), fill=mix(scene["text"], scene["sky"][0], 0.15), anchor="lm")
    trough(still, x0, x1, by0, by1, scene)
    fill, drift = bar_fill(start, end, x1 - x0, by1 - by0), particles(scene)
    shot, steps, close = people.cutout("nivel", [people.portrait(data.get("avatar"), name, end)])
    fresh, (dull, cover) = people.number_3d(level), people.number_3d(before, True)
    old = dull.point(lambda v: int(v * 0.8)), cover
    # Razele din spatele numărului, în culoarea temei.
    rays = Image.new("L", (640, 640), 0)
    rd = ImageDraw.Draw(rays)
    for k in range(14):
        a = k * math.pi / 7
        rd.polygon([(320, 320), (320 + math.cos(a) * 420, 320 + math.sin(a) * 420), (320 + math.cos(a + 0.19) * 420, 320 + math.sin(a + 0.19) * 420)], fill=255)
    hole = Image.new("L", rays.size, 0)
    ImageDraw.Draw(hole).ellipse((90, 90, 550, 550), fill=255)
    rays = ImageChops.multiply(rays.filter(ImageFilter.GaussianBlur(3)), hole.filter(ImageFilter.GaussianBlur(70)))
    round_glow = Image.new("L", rays.size, 0)
    ImageDraw.Draw(round_glow).ellipse((190, 190, 450, 450), fill=255)
    round_glow = round_glow.filter(ImageFilter.GaussianBlur(60))
    # Unde se termină pământul, numărul se topește ușor, nu se taie drept.
    soil = Image.new("L", (1, H), 255)
    for y in range(SOIL - 9, H):
        soil.putpixel((0, y), max(0, int(255 * (SOIL - y) / 9)))

    def stand(frame, art, dx, dy, squash=0.0):
        front, mask = art
        if squash:
            flat = (front.width, round(front.height * (1 - 0.05 * squash)))
            front, mask, dy = front.resize(flat, Image.Resampling.BILINEAR), mask.resize(flat, Image.Resampling.BILINEAR), dy + front.height - flat[1] - 8 * squash
        x, y = round(MIDDLE - front.width / 2 + dx), round(184 + dy)
        tall = min(front.height, H - y)
        if tall <= 0:
            return
        fade = soil.crop((0, y, 1, y + tall)).resize((front.width, tall))
        front = ImageChops.multiply(front.crop((0, 0, front.width, tall)), Image.merge("RGB", (fade,) * 3))
        at = (x, y, x + front.width, y + tall)
        frame.paste(people.over(frame.crop(at), front, ImageChops.multiply(mask.crop((0, 0, front.width, tall)), fade)), at)

    dots = hall.grain(H)

    def frame_at(n):
        t, step = ((n + START) % STEPS) / STEPS, steps[n]
        frame = Image.alpha_composite(ground, drift(n / STEPS)).convert("RGB")
        up = max(0.0, 1 - step["n"][1] / 160)
        if up > 0.02:
            power = min(1.0, 0.24 + step["b"] * 0.6 + step["l"] * 0.35) * up
            spin = rays.rotate(-t * 360 / 7 * 2, resample=Image.Resampling.BILINEAR)
            light = ImageChops.add(spin.point(lambda v: int(v * power * 0.62)), round_glow.point(lambda v: int(v * min(1.0, power * 0.95))))
            frame.paste(Image.new("RGB", light.size, mix(end, (255, 255, 255), 0.12)), (MIDDLE - 320, 250 - 320), light)
        if step["o"][1] < 159:
            stand(frame, old, *step["o"])
        if step["n"][1] < 159:
            stand(frame, fresh, step["n"][0], step["n"][1], step["n"][2])
        front, mask = shot(n)
        frame = people.over(frame, front, mask).convert("RGBA")
        frame.alpha_composite(still)
        # Bara veche se umple, plesnește odată cu numărul, apoi pornește cea nouă.
        now = 0.55 + 0.45 * min(1.0, t / 0.2) ** 2 if t < ERUPT else progress * (1 - (1 - min(1.0, (t - ERUPT) / 0.17)) ** 3) if t < SWAP else progress + (0.55 - progress) * (t - SWAP) / (1 - SWAP)
        width = int(fill.width * now)
        if now > 0:
            tip = x0 + max(fill.height, width) - 14
            frame = glow_disc(frame, tip, (by0 + by1) // 2, 24, end, 15, 200 if t < ERUPT or t > 0.45 else 235)
            shown = shine(fill, max(fill.height, width), (t - 0.5) / 0.4) if 0.5 < t < 0.9 else fill
            frame.paste(shown, (x0, by0), bar_mask(fill.width, fill.height, width))
        fd = ImageDraw.Draw(frame)
        fd.text((x0 + 4, 352), f"Nivelul {before}" if t < ERUPT or t >= SWAP else label(data.get("xp_text")), font=base.font(SANS, 20), fill=(255, 255, 255), anchor="lm")
        fd.text((x1 - 4, 352), f"{int(round(now * 100))}%", font=base.font(SANS, 20), fill=mix(end, (255, 255, 255), 0.3), anchor="rm")
        return ImageChops.add(frame.convert("RGB"), dots, 1, -3)

    # Întâi paleta, din câteva cadre; bara plină (cadrul 38) intră de mai multe ori, ca trecerea ei de culoare să fie lină.
    picks = [0, 10, 21, 27, 38, 45, 51, 60]
    sheet, strip = Image.new("RGB", (W // 2, H // 2 * len(picks) + 200)), []
    for i, k in enumerate(picks):
        view = frame_at(k)
        sheet.paste(view.resize((W // 2, H // 2)), (0, H // 2 * i))
        strip += [view.crop(box).resize((64, 64)) for box in close(k)]
        for j in range(5 if k == 38 else 0):
            sheet.paste(view.crop((x0 - 6, by0, x1 + 6, by1)), (8, H // 2 * len(picks) + 40 * j))
    focus = Image.new("RGB", (64, 64 * max(1, len(strip))))
    for i, piece in enumerate(strip):
        focus.paste(piece, (0, 64 * i))
    palette = hall.colors_of(sheet, focus)
    return [frame_at(n).quantize(palette=palette, dither=Image.Dither.NONE) for n in range(STEPS)]


MEDALS = ((255, 208, 96), (208, 216, 230), (222, 146, 92))


def top(data):
    """Podiumul crește din pământ, iar locurile 4-10 au fiecare bara în culorile temei lui."""
    key = data.get("scene") if data.get("scene") in SCENES else "cenusa"
    scene = SCENES[key]
    rows = [row for row in data.get("rows") or [] if isinstance(row, dict)][:10]
    rest = rows[3:]
    floor, line = 548, 66
    tall = floor + (28 + line * len(rest) + 14 if rest else 24)
    base.H = tall
    sky = landscape(key, scene).resize((int(W * floor / H), floor), Image.Resampling.LANCZOS)
    dark = mix(scene["hills"][1], (0, 0, 0), 0.42)
    ground = Image.new("RGBA", (W, tall), dark + (255,))
    ground.paste(sky, (-(sky.width - W) // 2, 0))
    veil = Image.new("L", (1, tall), 0)
    for y in range(tall):
        veil.putpixel((0, y), min(255, int(120 * max(0.0, 1 - y / 190) + 255 * max(0.0, (y - floor + 150) / 150))))
    ground = Image.composite(Image.new("RGBA", (W, tall), dark + (255,)), ground, veil.resize((W, tall)))
    d = ImageDraw.Draw(ground)
    title, big = base.fitted(d, label(data.get("title"), "Topul lunii"), SERIF, 50, 30, W - 160)
    d.text((W / 2 + 2, 59), title, font=big, fill=(0, 0, 0), anchor="mm")
    d.text((W / 2, 56), title, font=big, fill=scene["text"], anchor="mm")
    d.text((W / 2, 100), label(data.get("note")), font=base.font(SANS, 21), fill=(255, 255, 255), anchor="mm")

    # Fiecare treaptă e o bucată gata desenată, care doar urcă.
    steps = []
    for place, cx, height, radius in ((2, 844, 104, 58), (1, 196, 134, 62), (0, 520, 172, 78)):
        if place >= len(rows):
            continue
        row, medal, half = rows[place], MEDALS[place], 150
        box_h = height + radius * 2 + 66
        sprite = Image.new("RGBA", (half * 2 + 60, box_h), (0, 0, 0, 0))
        mid, step_y = half + 30, box_h - height
        cy = step_y - radius - 16
        sprite = glow_disc(sprite, mid, cy, radius + 10, medal, 16, 130 if place else 210)
        d = ImageDraw.Draw(sprite)
        body = mix(scene["hills"][1], medal, 0.14)
        for y in range(step_y, box_h):
            d.line((mid - half, y, mid + half, y), fill=mix(mix(body, (255, 255, 255), 0.07), mix(body, (0, 0, 0), 0.5), (y - step_y) / height) + (255,))
        d.rectangle((mid - half - 7, step_y, mid + half + 7, step_y + 9), fill=medal + (255,))
        face(sprite, mid, cy, radius, row.get("avatar"), label(row.get("name"), "?"), SCENES.get(row.get("scene"), scene), 7)
        ring(sprite, mid, cy, radius - 4, medal, medal, 1)
        if place == 0:
            crown(sprite, mid, cy - radius - 6, 70, medal)
        badge = (mid + int(radius * 0.76), cy + int(radius * 0.76))
        base.disc(sprite, *badge, 21, medal + (255,))
        d = ImageDraw.Draw(sprite)
        d.text(badge, str(place + 1), font=base.font(SERIF, 26), fill=(30, 20, 12), anchor="mm")
        name, fnt = base.fitted(d, label(row.get("name"), "Un membru"), SERIF, 34 if place == 0 else 29, 19, half * 2 - 24)
        d.text((mid, step_y + 39), name, font=fnt, fill=medal, anchor="mm")
        d.text((mid, step_y + (77 if place == 0 else 73)), f"{label(row.get('xp'))} XP", font=base.font(SANS, 24 if place == 0 else 22), fill=(255, 255, 255), anchor="mm")
        if height > 110:
            d.text((mid, step_y + 109), f"Nivel {int(row.get('level') or 0)}", font=base.font(SANS, 19), fill=mix(medal, (255, 255, 255), 0.35), anchor="mm")
        steps.append((cx - mid, box_h, step_y + 58, sprite, len(steps) * 3))

    bx0, bw, bh = 494, 316, 22
    d = ImageDraw.Draw(ground)
    bars = []
    for k, row in enumerate(rest):
        y = floor + 28 + line * k + line // 2
        own = SCENES.get(row.get("scene"), scene)
        if row.get("me"):
            box = Image.new("RGBA", (W, tall), (0, 0, 0, 0))
            ImageDraw.Draw(box).rounded_rectangle((28, y - 29, W - 28, y + 29), radius=16, fill=own["bar"][1] + (34,), outline=own["bar"][1] + (190,), width=2)
            ground = Image.alpha_composite(ground, box)
        d = ImageDraw.Draw(ground)
        d.text((68, y), str(k + 4), font=base.font(SERIF, 32), fill=mix(scene["text"], dark, 0.15), anchor="mm")
        face(ground, 128, y, 23, row.get("avatar"), label(row.get("name"), "?"), own, 3)
        d = ImageDraw.Draw(ground)
        name, fnt = base.fitted(d, label(row.get("name"), "Un membru"), SANS, 27, 19, 222)
        d.text((166, y), name, font=fnt, fill=(255, 255, 255), anchor="lm")
        d.text((474, y), f"Nv. {int(row.get('level') or 0)}", font=base.font(SANS, 20), fill=mix(own["bar"][1], (255, 255, 255), 0.25), anchor="rm")
        d.text((W - 48, y), f"{label(row.get('xp'))} XP", font=base.font(SANS, 24), fill=(255, 255, 255), anchor="rm")
        trough(ground, bx0, bx0 + bw, y - bh // 2, y + bh // 2, own, 3)
        bars.append((y, bar_fill(*own["bar"], bw, bh), max(0.0, min(1.0, float(row.get("share") or 0))), 8 + k))

    drift = particles(scene)
    frames = []
    for n in range(TOP_FRAMES):
        frame = ground.copy()
        dust = drift(n / TOP_FRAMES).resize((W, floor))
        frame.alpha_composite(dust)
        for x, box_h, seen, sprite, late in steps:
            t = max(0.0, min(1.0, (n - late) / 7))
            # Pornește cu fața și numele la vedere, ca topul să se înțeleagă și cu animațiile oprite.
            low = seen + (box_h - seen) * (1 - (1 - t) ** 3)
            shown = min(box_h, int(low))
            frame.alpha_composite(sprite.crop((0, 0, sprite.width, shown)), (x, floor - shown))
        for y, fill, share, late in bars:
            grow = max(0.0, min(1.0, (n - late) / 9))
            width = int(bw * share * (1 - (1 - grow) ** 3))
            if width > 0:
                frame.paste(fill, (bx0, y - bh // 2), bar_mask(bw, bh, width))
        frames.append(frame.convert("RGB"))
    boxes = [(bx0, y - bh // 2, bx0 + bw, y + bh // 2) for y, *_ in bars] * 12 + [(40, 200, W - 40, floor)] * 2
    return one_palette(frames, (0, TOP_FRAMES - 1), boxes)


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    # Cadrele de încărcare merg mai repede; ultimul stă, apoi se reia.
    if data.get("kind") == "level" and not data.get("simple"):
        os.nice(10)
        out, durations = level_up_3d(data), [70] * STEPS
    elif data.get("kind") == "level":
        out, durations = level_up(data), [70] * CHARGE + [60] * 14 + [90] * (LEVEL_FRAMES - CHARGE - 15) + [2500]
    elif data.get("kind") == "top":
        out, durations = top(data), [60] * 26 + [100] * (TOP_FRAMES - 27) + [3000]
    else:
        out, durations = rank(data), [60] * FILL + [90] * (HOLD - 1) + [900]
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=durations, loop=0, disposal=1)


if __name__ == "__main__":
    main()
