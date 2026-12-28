"""Poarta Regatului se deschide pentru cei care dau boost.

Filmul porții e desenat dinainte (30 de cadre unul sub altul, pe anotimp), iar
aici se adaugă pozele, numele și scânteile.
  boost     {name, avatar, count, tier, next, look}   cine tocmai a dat boost
  boosters  {people: [{name, avatar}], more, look}    toți cei care dau boost acum
"""
import math
import random
from pathlib import Path

import render as base
from PIL import Image, ImageChops, ImageDraw, ImageFilter

W, H, FILM, SHOW = 600, 338, 30, 28
SERIF, SANS = "announce-font-serif.ttf", "announce-font-sans.ttf"
TONES = [(200, 74, 40), (74, 140, 210), (110, 80, 210), (60, 150, 84), (200, 60, 150), (26, 150, 168), (214, 160, 50), (180, 40, 60)]
FLASH, GOLD, DARK = (255, 232, 184), (255, 214, 132), (34, 16, 24)


def film(look):
    name = f"boost-gate-{look if look in ('craciun', 'iarna', 'vara') else 'vara'}.jpg"
    here = Path(__file__).parent
    strip = Image.open(next(path for path in (here / name, here.parents[2] / "assets" / name) if path.exists())).convert("RGB")
    return [strip.crop((0, H * k, W, H * (k + 1))) for k in range(FILM)]


def pop(t):
    """Crește cu un mic salt, apoi stă."""
    return 0 if t <= 0 else 1 if t >= 1 else 1 - (1 - t) ** 3 * math.cos(t * 7)


def medal(person, size, tone):
    """Poza rotundă, în inel de aur cu strălucire, desenată o singură dată la mărime dublă."""
    from cards import label
    s = size * 2
    side = s + 96
    art = Image.new("RGBA", (side, side))
    d = ImageDraw.Draw(art)
    c, r = side / 2, s / 2
    d.ellipse((c - r - 12, c - r - 12, c + r + 12, c + r + 12), fill=(255, 190, 90, 190))
    art = art.filter(ImageFilter.GaussianBlur(13))
    d = ImageDraw.Draw(art)
    d.ellipse((c - r - 9, c - r - 9, c + r + 9, c + r + 9), fill=(255, 206, 112, 255))
    name = label(person.get("name"), "?")
    avatar = base.picture(person.get("avatar"), s)
    if avatar:
        art.alpha_composite(avatar, (int(c - r), int(c - r)))
    else:
        d.ellipse((c - r, c - r, c + r, c + r), fill=tone + (255,))
        d.text((c, c), name[:1].upper(), font=base.font(SERIF, int(s * 0.56)), fill=(255, 244, 226), anchor="mm")
    return art


def rays(o, cx, cy, r, t):
    d = ImageDraw.Draw(o)
    for i in range(16):
        a = i / 16 * math.tau + t * 0.9
        end = r + 14 + 5 * math.sin(t * 5 + i * 2)
        d.line((cx + math.cos(a) * (r + 8), cy + math.sin(a) * (r + 8), cx + math.cos(a) * end, cy + math.sin(a) * end), fill=(255, 196, 96), width=2)


def words(lines):
    layer = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(layer)
    for text, y, kind, size, room, ink, edge in lines:
        text, fnt = base.fitted(d, text, kind, size, 11, room)
        d.text((W / 2, y), text, font=fnt, fill=ink, anchor="mm", stroke_width=edge, stroke_fill=DARK)
    return layer


def scene(data, spots, lines, names):
    shots = film(data.get("look"))
    back = ImageChops.multiply(shots[12].filter(ImageFilter.GaussianBlur(1.6)), Image.new("RGB", (W, H), (96, 82, 104)))
    veil = Image.new("L", (W, H), 0)
    ImageDraw.Draw(veil).ellipse((60, -40, W - 60, H + 30), fill=150)
    back = Image.composite(back.point(lambda p: int(p * 0.62)), back, veil.filter(ImageFilter.GaussianBlur(60)))
    light = Image.new("RGB", (W, H), FLASH)
    rnd = random.Random(4)
    sparks = [(rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(0.5, 1.4), rnd.uniform(0, 6)) for _ in range(46)]
    text = words(lines)
    frames = [*shots, Image.blend(shots[-1], light, 0.5), light]
    for k in range(SHOW):
        t = k * 0.09
        o = back.copy()
        d = ImageDraw.Draw(o)
        for x, y, speed, phase in sparks:
            yy, xx, r = (y - t * speed * 42) % H, x + math.sin(t * 2 + phase) * 6, speed * 1.4
            d.ellipse((xx - r, yy - r, xx + r, yy + r), fill=(214, 138, 66))
        for i, (art, size, x, y) in enumerate(spots):
            z = pop((t - i * min(0.1, 0.9 / len(spots))) / 0.6)
            if z <= 0.03:
                continue
            rays(o, x, y, size / 2 * z, t + i)
            small = art.resize((max(1, int(art.width * z / 2)),) * 2, Image.BILINEAR)
            o.paste(small, (int(x - small.width / 2), int(y - small.height / 2)), small)
        for layer, start in ((names, 0.7), (text, 0.45)):
            a = min(1, max(0, (t - start) / 0.4))
            if layer and a > 0:
                o.paste(layer, (0, int((1 - a) * 12)), layer.getchannel("A").point(lambda p, a=a: int(p * a)))
        frames.append(Image.blend(light, o, (k + 1) / 5) if k < 4 else o)
    # O singură paletă pentru tot filmul: fișier mai mic și culori care nu sar.
    picks = [frames[i] for i in (0, 8, 14, 20, 26, 29, 33, len(frames) - 6, len(frames) - 1)]
    sheet = Image.new("RGB", (W, H * len(picks)))
    for i, pick in enumerate(picks):
        sheet.paste(pick, (0, H * i))
    palette = sheet.resize((W // 2, sheet.height // 2)).quantize(176, method=Image.Quantize.MEDIANCUT)
    # Fundalul de la final rămâne curat, fără puncte care tremură de la un cadru la altul.
    out = [frame.quantize(palette=palette, dither=Image.Dither.FLOYDSTEINBERG if i < FILM else Image.Dither.NONE) for i, frame in enumerate(frames)]
    return out, [90] * (len(out) - 1) + [2600]


def boosts(count):
    return "1 boost" if count == 1 else f"{count} {'de ' if count and (count % 100 >= 20 or count % 100 == 0) else ''}boosturi"


def boost(data):
    from cards import label
    name, count, goal = label(data.get("name"), "Un membru"), max(0, int(data.get("count") or 0)), int(data.get("next") or 0)
    left, tier = goal - count, int(data.get("tier") or 0)
    note = f"Avem {boosts(count)}. " + (f"Încă {left} până la nivelul {tier + 1}!" if goal and left > 0 else f"Nivelul {tier or 3} e atins!")
    return scene(data, [(medal(data, 116, TONES[0]), 116, W / 2, 112)], [(f"{name} a dat boost!", 224, SERIF, 40, W - 50, GOLD, 2), (note, 270, SANS, 19, W - 50, (255, 240, 220), 1)], None)


def boosters(data):
    from cards import label
    people, more = (data.get("people") or [])[:24], max(0, int(data.get("more") or 0))
    n = max(1, len(people))
    rows = 1 if n <= 5 else 2 if n <= 12 else 3
    per = math.ceil(n / rows)
    size, step = [(84, 0), (62, 100), (42, 72)][rows - 1]
    gap = min(116, (W - 40) / per)
    first = [112, 62, 42][rows - 1]
    names = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(names)
    spots = []
    for i, person in enumerate(people):
        row = i // per
        width = min(per, n - row * per)
        x, y = W / 2 + (i % per - (width - 1) / 2) * gap, first + row * step
        spots.append((medal(person, size, TONES[i % len(TONES)]), size, x, y))
        text, fnt = base.fitted(d, label(person.get("name"), "?"), SANS, 14 if rows < 3 else 12, 9, gap - 8)
        d.text((x, y + size / 2 + (17 if rows < 3 else 12)), text, font=fnt, fill=(255, 236, 208), anchor="mm", stroke_width=1, stroke_fill=DARK)
    note = f"Mulțumim lor și încă {more} care dau boost!" if more else "Mulțumim tuturor celor care dau boost!"
    return scene(data, spots, [("Ei țin regatul aprins", 268, SERIF, 32, W - 50, GOLD, 2), (note, 308, SANS, 18, W - 50, (255, 240, 220), 1)], names)
