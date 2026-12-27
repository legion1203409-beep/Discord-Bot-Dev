"""Imaginea de la /rank: un peisaj diferit pentru fiecare temă și bara de nivel care se încarcă.

JSON pe stdin, GIF pe stdout:
  {scene, name, level, next, progress (0..1), xp_text, total, place, avatar, booster}
"""
import json
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import render as base  # noqa: E402
from cards import SANS, SERIF, label  # noqa: E402
from PIL import Image, ImageChops, ImageDraw, ImageFilter  # noqa: E402

W, H = 1040, 400
S = 2
# Încărcarea ține primele cadre, apoi bara rămâne plină cât trebuie și sclipește.
FILL, HOLD = 16, 18
FRAMES = FILL + HOLD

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
    d = ImageDraw.Draw(img)
    base.disc(img, cx, cy, radius + 14, mix(scene["sky"][0], (0, 0, 0), 0.4) + (255,))
    avatar = base.picture(data.get("avatar"), radius * 2)
    if avatar:
        img.alpha_composite(avatar, (cx - radius, cy - radius))
    else:
        base.disc(img, cx, cy, radius, mix(start, (0, 0, 0), 0.55) + (255,))
        ImageDraw.Draw(img).text((cx, cy), name[:1].upper(), font=base.font(SERIF, 88), fill=scene["text"], anchor="mm")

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
    trough = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
    td = ImageDraw.Draw(trough)
    td.rounded_rectangle((bx0 * S - 4 * S, by0 * S - 4 * S, bx1 * S + 4 * S, by1 * S + 4 * S), radius=24 * S, fill=mix(scene["sky"][0], (0, 0, 0), 0.55) + (235,), outline=mix(start, end, 0.35) + (255,), width=2 * S)
    img.alpha_composite(trough.resize((W, H), Image.Resampling.LANCZOS))
    d = ImageDraw.Draw(img)
    d.text((bx0 + 4, 368), label(data.get("xp_text")), font=base.font(SANS, 21), fill=(255, 255, 255), anchor="lm")
    fill = Image.new("RGB", (bx1 - bx0, by1 - by0))
    fd = ImageDraw.Draw(fill)
    for k in range(fill.width):
        fd.line((k, 0, k, fill.height), fill=mix(start, end, k / fill.width))
    # Dungi oblice și lumina de sus, ca bara să nu fie plată.
    stripes = Image.new("L", fill.size, 0)
    zd = ImageDraw.Draw(stripes)
    for k in range(-60, fill.width + 60, 44):
        zd.polygon([(k, fill.height), (k + 22, fill.height), (k + 44, 0), (k + 22, 0)], fill=34)
    fill = Image.composite(Image.new("RGB", fill.size, (255, 255, 255)), fill, stripes)
    gloss = Image.new("L", fill.size, 0)
    ImageDraw.Draw(gloss).rounded_rectangle((8, 4, fill.width - 8, 15), radius=6, fill=70)
    fill = Image.composite(Image.new("RGB", fill.size, (255, 255, 255)), fill, gloss)
    percent = base.font(SANS, 21)
    drift = particles(scene)
    still = img

    def bar_mask(width):
        mask = Image.new("L", (fill.width * S, fill.height * S), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, max(fill.height, width) * S, fill.height * S - 1), radius=fill.height * S // 2, fill=255)
        return mask.resize(fill.size, Image.Resampling.LANCZOS)

    frames = []
    for n in range(FRAMES):
        t = n / FRAMES
        grow = min(1.0, n / (FILL - 1))
        done = 1 - (1 - grow) ** 3
        now = progress * done
        frame = Image.alpha_composite(Image.alpha_composite(ground, drift(t)), still)
        width = int(fill.width * now)
        if progress > 0:
            mask = bar_mask(width)
            tip = bx0 + max(fill.height, width) - 14
            strength = 230 if grow < 1 else int(120 + 60 * math.sin((n - FILL) / HOLD * 6.283))
            frame = glow_disc(frame, tip, (by0 + by1) // 2, 26, end, 16, strength)
            shown = fill
            if grow >= 1:
                # După ce s-a umplut, o sclipire trece peste bară.
                at = int(-80 + (max(fill.height, width) + 160) * (n - FILL) / HOLD)
                shine = Image.new("L", fill.size, 0)
                ImageDraw.Draw(shine).polygon([(at, fill.height), (at + 40, fill.height), (at + 66, 0), (at + 26, 0)], fill=170)
                shown = Image.composite(Image.new("RGB", fill.size, (255, 255, 255)), fill, shine.filter(ImageFilter.GaussianBlur(7)))
            frame.paste(shown, (bx0, by0), mask)
        fdraw = ImageDraw.Draw(frame)
        # Inelul din jurul pozei se umple odată cu bara.
        ring = Image.new("RGBA", (230 * S, 230 * S), (0, 0, 0, 0))
        rd = ImageDraw.Draw(ring)
        c, r = 115 * S, (radius + 11) * S
        rd.arc((c - r, c - r, c + r, c + r), 0, 360, fill=mix(start, (0, 0, 0), 0.5) + (255,), width=8 * S)
        if now > 0:
            rd.arc((c - r, c - r, c + r, c + r), -90, -90 + 360 * now, fill=end + (255,), width=8 * S)
        frame.alpha_composite(ring.resize((230, 230), Image.Resampling.LANCZOS), (cx - 115, cy - 115))
        fdraw.text((bx1 - 4, 368), f"{int(round(now * 100))}%", font=percent, fill=mix(end, (255, 255, 255), 0.3), anchor="rm")
        frames.append(frame.convert("RGB"))
    bar = frames[-4].crop((bx0 - 6, by0 - 6, bx1 + 6, by1 + 6))
    # Bara intră de mai multe ori în paletă, ca trecerea de culoare să rămână lină.
    sample = Image.new("RGB", (W, H * 3 + bar.height * 8))
    for k in range(8):
        sample.paste(bar, (0, H * 3 + bar.height * k))
    for k, n in enumerate((0, FILL, FRAMES - 4)):
        sample.paste(frames[n], (0, H * k))
    palette = sample.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    return [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]


def main():
    out = rank(json.loads(sys.stdin.buffer.read() or b"{}"))
    # Cadrele de încărcare merg mai repede; ultimul stă puțin, apoi se reia.
    durations = [60] * FILL + [90] * (HOLD - 1) + [900]
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=durations, loop=0, disposal=1)


if __name__ == "__main__":
    main()
