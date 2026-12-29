"""Sala regatului: bannerul panourilor de tichete, al verificării, al regulamentului, al invitațiilor și al sugestiilor.

Filmele (sala și obiectul ei) sunt desenate dinainte, în 3D (scripts/sali); aici
se pune doar titlul cu litere de aur peste care trece lumina, pe partea
întunecată din stânga. Capitolele regulamentului au sala mai joasă și sigiliul
cu numărul lor.
"""
import math
import random
from colorsys import hsv_to_rgb, rgb_to_hsv
from pathlib import Path

import render as base
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from theme import REALM, blend, luminance, rgb, shade

W, LEFT, RIGHT = 1040, 52, 498
TITLE, SERIF = "sali-font.ttf", "announce-font-serif.ttf"
# Culoarea titlului în fiecare sală.
TONES = {
    "general": (255, 160, 100), "staff": (255, 196, 92), "partnership": (128, 188, 255), "help_report": (116, 232, 170), "appeal": (198, 160, 255),
    "verify": (255, 178, 116), "rules": (255, 184, 104), "penalty": (255, 120, 92), "invite": (132, 228, 238), "idea": (255, 214, 104),
    "respect": (255, 176, 120), "chat": (134, 192, 255), "voice": (202, 164, 255), "ads": (255, 200, 98), "safety": (122, 236, 178), "crown": (255, 208, 100),
    "ticket": (255, 160, 100), "partner": (128, 188, 255), "profile": (255, 152, 188), "eye": (255, 140, 96), "dice": (186, 240, 126),
    "scroll": (255, 188, 120), "hourglass": (246, 210, 116), "lantern": (116, 232, 170),
}
# Sălile cu lumină caldă; pe un server cu altă temă iau culoarea ei. Aceeași listă e în card-theme.ts.
WARM = {"general", "staff", "verify", "rules", "respect", "ads", "crown", "ticket", "profile", "eye", "scroll", "hourglass"}
# Sălile în care se schimbă lumina: între cele două momente filmul are altă paletă, că 256 de culori nu ajung pentru amândouă.
SHIFTS = {"idea": (0.52, 0.955)}
STILL = [0] * 5 + [255] * 251
BAYER = (0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5)
# Literele pe care le are fontul titlului; un nume cu altele folosește fontul obișnuit.
KNOWN = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ăâîșțşţĂÂÎȘȚŞŢ .,:;!?-–—'\"&()/+%#„”“’…")


def film(scene):
    here = Path(__file__).parent
    return Image.open(next(path for path in (here / "sali" / f"{scene}.webp", here.parents[2] / "assets" / "sali" / f"{scene}.webp") if path.exists()))


def lines_of(draw, text, name, sizes, most, room):
    """Cea mai mare literă la care textul încape pe cel mult `most` rânduri."""
    for size in sizes:
        fnt = base.font(name, size)
        rows = base.wrap(draw, text, fnt, room)
        if len(rows) <= most and all(draw.textlength(row, font=fnt) <= room for row in rows):
            # Rânduri cam la fel de lungi, ca ultimul cuvânt să nu rămână singur.
            for width in range(room // len(rows), room, 12) if len(rows) > 1 else ():
                even = base.wrap(draw, text, fnt, width)
                if len(even) == len(rows) and all(draw.textlength(row, font=fnt) <= width for row in even):
                    return even, fnt, size
            return rows, fnt, size
    rows = [*rows[:most - 1], " ".join(rows[most - 1:])]
    return [base.fitted(draw, row, name, size, size, room)[0] for row in rows], fnt, size


def words(title, tone, height, seal):
    """Stratul cu titlul, plus forma literelor, peste care trece lumina."""
    layer, glyphs = Image.new("RGBA", (W, height)), Image.new("L", (W, height), 0)
    d, g = ImageDraw.Draw(layer), ImageDraw.Draw(glyphs)
    face = TITLE if set(title) <= KNOWN else SERIF
    left, sizes, most = (LEFT + 128, (62, 56, 50, 45, 40, 36, 32, 28, 25), 3) if seal else (LEFT, (84, 76, 68, 62, 56, 50, 44, 38, 32), 2)
    head, big, tall = lines_of(d, title, face, sizes, most, RIGHT - left)
    step, gap = int(tall * 1.14), 15 if seal else 24
    top = y = (height - step * len(head) - gap - 6) / 2
    for row in head:
        g.text((left, y + step / 2), row, font=big, fill=255, anchor="lm")
        y += step
    bottom, rule = y, y + gap
    # Umbră sub text, apoi o strălucire în culoarea sălii: se citește și peste cărămizi.
    layer.paste((0, 0, 0, 255), (0, 0), glyphs.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(9)))
    halo = glyphs.filter(ImageFilter.GaussianBlur(11)).point(lambda p: int(p * 0.5))
    layer.alpha_composite(Image.merge("RGBA", (*[Image.new("L", (W, height), c) for c in tone], halo)))
    # Litere de metal: deschise sus, în culoarea sălii jos, cu muchie închisă.
    layer.paste((26, 12, 8, 255), (0, 3), glyphs)
    ramp = Image.new("RGB", (1, height))
    for row in range(height):
        k = max(0.0, min(1.0, (row - top) / max(1, bottom - top)))
        wave = (row - top) % step / step
        ramp.putpixel((0, row), blend(blend((255, 246, 222), tone, 0.7), blend((120, 58, 26), tone, 0.22), 1 - min(1, 0.12 * k + 0.88 * wave ** 1.25)))
    layer.paste(ramp.resize((W, height)), (0, 0), glyphs)
    layer.putalpha(ImageChops.lighter(layer.getchannel("A"), glyphs))
    d = ImageDraw.Draw(layer)
    wide = 110 if seal else 150
    d.line((left, rule, left + wide, rule), fill=tone + (255,), width=3)
    d.polygon([(left + wide + 17, rule - 7), (left + wide + 25, rule), (left + wide + 17, rule + 7), (left + wide + 9, rule)], fill=tone + (255,))
    d.line((left + wide + 34, rule, left + wide + 100, rule), fill=tone + (110,), width=2)
    return layer, glyphs, (left - 8, max(0, int(top) - 10), RIGHT + 8, min(height, int(bottom) + 14))


def wax_seal(layer, cx, cy, radius, text, wax):
    """Sigiliu de ceară cu numărul capitolului; margine neregulată și luciu."""
    rnd = random.Random(3)
    s, size = 3, radius * 2 + 28
    big = Image.new("RGBA", (size * s, size * s))
    d, c = ImageDraw.Draw(big), size * s / 2
    d.polygon([(c + math.cos(k * math.pi / 20) * r, c + math.sin(k * math.pi / 20) * r) for k in range(40) for r in [(radius + 5 + rnd.uniform(-4, 5)) * s]], fill=shade(wax, 0.8) + (255,))
    r = (radius - 3) * s
    d.ellipse((c - r, c - r, c + r, c + r), fill=wax + (255,), outline=shade(wax, 0.58), width=3 * s)
    r = (radius - 11) * s
    d.arc((c - r, c - r, c + r, c + r), 190, 290, fill=shade(wax, 1.5), width=2 * s)
    shadow = Image.new("RGBA", layer.size)
    ImageDraw.Draw(shadow).ellipse((cx - radius - 6, cy - radius, cx + radius + 8, cy + radius + 16), fill=(0, 0, 0, 210))
    layer.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(9)))
    layer.alpha_composite(big.resize((size, size), Image.Resampling.LANCZOS), (cx - size // 2, cy - size // 2))
    d = ImageDraw.Draw(layer)
    text, fnt = base.fitted(d, text, SERIF, int(radius * 0.95), 18, radius * 1.45)
    d.text((cx + 1, cy + 2), text, font=fnt, fill=shade(wax, 0.45), anchor="mm")
    d.text((cx, cy), text, font=fnt, fill=(255, 226, 190) if luminance(wax) < 0.3 else (40, 24, 16), anchor="mm")


def hue_of(color):
    return rgb_to_hsv(*(c / 255 for c in color))


def relight(glow, own):
    """Altă temă pe server: focul, zidurile și steagurile iau culoarea ei; `own` = nuanța unei săli care și-o păstrează."""
    hue, depth, _ = hue_of(glow)

    def around(h):
        return (h + 128) % 256 - 128
    near = around(int(hue * 256))
    if -24 <= near <= 46:
        # Temă caldă, vecină cu a regatului: se mută doar roșul. Aurul, hainele și luminile rămân cum sunt.
        move = near - around(int(hue_of(rgb(REALM["glow"]))[0] * 256))
        moved = [round(h + move * max(0, 1 - abs(h) / 25)) % 256 for h in map(around, range(256))]
        return moved, [int(s * min(1, 0.1 + depth)) for s in range(256)], None

    def turn(h):
        warm = around(h)
        if -24 <= warm <= 46:
            return int(hue * 256 + (warm - 10) * 0.3) % 256
        # Unde se amesteca focul cu lumina sălii rămâne doar lumina sălii.
        return own if own and (46 < h < own < 128 or 128 < own < h) else h
    return [turn(h) for h in range(256)], [int(s * min(0.88, 0.1 + depth)) for s in range(256)], tuple(int(c * 255) for c in hsv_to_rgb(hue, min(0.5, depth), 1))


def grain(height):
    """Același model de puncte pe fiecare cadru: umbrele rămân line, fără benzi și fără tremur."""
    tile = Image.new("L", (4, 4))
    tile.putdata([n // 2 for n in BAYER])
    row = Image.new("L", (W, 4))
    for x in range(0, W, 4):
        row.paste(tile, (x, 0))
    out = Image.new("L", (W, height))
    for y in range(0, height, 4):
        out.paste(row, (0, y))
    return Image.merge("RGB", (out,) * 3)


def colors_of(sheet):
    """192 de culori pentru ce e mult și încă 56 pentru ce ar ieși greșit: lucrurile mici își țin culoarea."""
    common = sheet.quantize(192, method=Image.Quantize.MEDIANCUT)
    red, green, blue = ImageChops.difference(sheet, common.convert("RGB")).split()
    wrong = ImageChops.lighter(ImageChops.lighter(red, green), blue).point([0] * 25 + [255] * 231)
    rare = Image.composite(sheet, Image.new("RGB", sheet.size), wrong).quantize(56, method=Image.Quantize.MEDIANCUT)
    palette = Image.new("P", (1, 1))
    palette.putpalette((common.getpalette() + [0] * 576)[:576] + (rare.getpalette() + [0] * 168)[:168])
    return palette


def crest(layer, cx, cy, radius, icon, tone):
    """Iconița serverului partener, în inel de aur, cu lumina sălii în jur."""
    halo = Image.new("RGBA", layer.size)
    ImageDraw.Draw(halo).ellipse((cx - radius - 12, cy - radius - 12, cx + radius + 12, cy + radius + 12), fill=tone + (190,))
    layer.alpha_composite(halo.filter(ImageFilter.GaussianBlur(16)))
    for grow, color in ((9, (92, 54, 22)), (7, (246, 206, 118)), (3, (38, 20, 14))):
        base.disc(layer, cx, cy, radius + grow, color + (255,))
    layer.alpha_composite(icon, (cx - radius, cy - radius))


def draw(scene, title, number, theme, icon=None):
    reel, tone = film(scene), TONES[scene]
    height, count = reel.height, reel.n_frames

    def shot_at(k):
        """Cadrele se citesc pe rând, ca să nu stea tot filmul în memorie."""
        reel.seek(k)
        return reel.convert("RGB")
    # Pedepsele rămân roșii în orice temă.
    if scene != "penalty" and theme["glow"] != REALM["glow"]:
        warm, raw = scene in WARM, shot_at
        hues, depths, lit = relight(rgb(theme["glow"]), None if warm else int(hue_of(tone)[0] * 256))
        tone = lit if warm and lit else tone

        def shot_at(k):
            h, s, v = raw(k).convert("HSV").split()
            return Image.merge("HSV", (h.point(hues), s.point(depths), v)).convert("RGB")
    text, glyphs, spot = words(title, tone, height, number or icon)
    if number:
        wax_seal(text, LEFT + 50, height // 2, 48, number, rgb(theme["seal"]))
    elif icon:
        crest(text, LEFT + 52, height // 2, icon.width // 2, icon, tone)
    letters, dots = glyphs.crop(spot), grain(height)
    # Dunga de lumină, înclinată, care trece o dată peste titlu.
    band = Image.new("L", (190, height), 0)
    bd = ImageDraw.Draw(band)
    for x in range(80):
        bd.line((x + 70, 0, x, height), fill=int(255 * (1 - abs(x - 40) / 40) ** 1.5), width=2)
    start, end = round(count * 0.58), round(count * 0.96)

    def finish(shot, k):
        frame = ImageChops.add(shot, dots, 1, -3)
        frame.paste(text, (0, 0), text)
        if start <= k < end:
            sweep = Image.new("L", letters.size, 0)
            sweep.paste(band, (int((k - start) / (end - start) * (letters.width + 190)) - 180, 0))
            frame.paste((255, 255, 250), spot[:2], ImageChops.multiply(sweep, letters))
        return frame

    # O singură paletă pentru fiecare lumină a sălii, din cadre alese, ca nimic să nu pâlpâie.
    dawn, dusk = (round(count * share) for share in SHIFTS.get(scene, (1, 1)))
    palettes = {}
    for lit in (False, True):
        part = [k for k in range(count) if (dawn <= k < dusk) == lit]
        shares = [i / 10 for i in range(10)] if scene in SHIFTS else [0, 0.1, 0.23, 0.35, 0.42, 0.54, 0.67, 0.83]
        picks = [part[round(len(part) * share)] for share in shares] if part else []
        sheet = Image.new("RGB", (W // 3, height // 3 * max(1, len(picks))))
        for i, k in enumerate(picks):
            sheet.paste(finish(shot_at(k), k).resize((W // 3, height // 3)), (0, height // 3 * i))
        palettes[lit] = colors_of(sheet) if part else None
    frames, last = [], None
    for k in range(count):
        shot = shot_at(k)
        # Ce abia se mișcă rămâne pe loc: fișier mai mic și zid liniștit.
        if last is not None:
            moved = ImageChops.difference(shot, last).convert("L").reduce(2).point(STILL).filter(ImageFilter.MaxFilter(3))
            shot = Image.composite(shot, last, moved.resize((W, height), Image.Resampling.NEAREST))
        last = shot
        frames.append(finish(shot, k).quantize(palette=palettes[dawn <= k < dusk], dither=Image.Dither.NONE))
    return frames, 70 if height == 360 else 80


def panel(data):
    """Un banner cu titlu: {scene, title, number, theme, avatar}."""
    from cards import label
    scene = data.get("scene") if data.get("scene") in TONES else "general"
    # Din numele cu litere pe care fontul nu le are rămân uneori doar despărțitorii.
    title = label(data.get("title")).strip(" |·•~") or ("Alianță nouă" if scene == "partnership" else "Regat")
    return draw(scene, title, label(data.get("number")), data.get("theme") or REALM, base.picture(data.get("avatar"), 104))
