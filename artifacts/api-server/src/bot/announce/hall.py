"""Bannerul panourilor de tichete: sala regatului, cu altă scenă pentru fiecare fel de tichet.

Filmul (48 de cadre) e desenat dinainte, în 3D; aici se pun
titlul cu literele de aur peste care trece lumina și rândul de sub el, pe
partea întunecată din stânga.
"""
from colorsys import hsv_to_rgb, rgb_to_hsv
from pathlib import Path

import render as base
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from theme import REALM, blend, rgb

W, H, FILM, PACE = 1040, 360, 48, 70
TITLE, SERIF, SANS = "tichete-font.ttf", "announce-font-serif.ttf", "announce-font-sans.ttf"
LEFT, ROOM = 52, 446
SHINE = (28, 46)
TONES = {"staff": (255, 196, 92), "partnership": (128, 188, 255), "help_report": (116, 232, 170), "appeal": (198, 160, 255), "general": (255, 160, 100)}
STILL = [0] * 5 + [255] * 251
BAYER = (0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5)
# Literele pe care le are fontul titlului; un nume cu altele folosește fontul obișnuit.
KNOWN = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ăâîșțşţĂÂÎȘȚŞŢ .,:;!?-–—'\"&()/+%#„”“’…")


def film(kind):
    """Cadrul cerut din filmul scenei; se citesc pe rând, ca să nu stea tot filmul în memorie."""
    here = Path(__file__).parent
    reel = Image.open(next(path for path in (here / "tichete" / f"{kind}.webp", here.parents[2] / "assets" / "tichete" / f"{kind}.webp") if path.exists()))

    def shot(k):
        reel.seek(k)
        return reel.convert("RGB")
    return shot


def lines_of(draw, text, name, sizes, most):
    """Cea mai mare literă la care textul încape pe cel mult `most` rânduri."""
    for size in sizes:
        fnt = base.font(name, size)
        rows = base.wrap(draw, text, fnt, ROOM)
        if len(rows) <= most and all(draw.textlength(row, font=fnt) <= ROOM for row in rows):
            # Rânduri cam la fel de lungi, ca ultimul cuvânt să nu rămână singur.
            for width in range(ROOM // len(rows), ROOM, 12) if len(rows) > 1 else ():
                even = base.wrap(draw, text, fnt, width)
                if len(even) == len(rows) and all(draw.textlength(row, font=fnt) <= width for row in even):
                    return even, fnt, size
            return rows, fnt, size
    rows = [*rows[:most - 1], " ".join(rows[most - 1:])]
    return [base.fitted(draw, row, name, size, size, ROOM)[0] for row in rows], fnt, size


def words(title, note, tone):
    """Stratul cu text, plus forma literelor din titlu, peste care trece lumina."""
    layer, glyphs = Image.new("RGBA", (W, H)), Image.new("L", (W, H), 0)
    d, g = ImageDraw.Draw(layer), ImageDraw.Draw(glyphs)
    face = TITLE if set(title) <= KNOWN else SERIF
    head, big, tall = lines_of(d, title, face, (68, 62, 56, 50, 44, 38, 32), 2)
    under, small, low = lines_of(d, note, SANS, (25, 23, 21, 19), 3) if note else ([], None, 0)
    step, drop = int(tall * 1.14), int(low * 1.42)
    top = y = (H - step * len(head) - (36 if under else 0) - drop * len(under)) / 2
    for row in head:
        g.text((LEFT, y + step / 2), row, font=big, fill=255, anchor="lm")
        y += step
    bottom, rule = y, y + 16
    # Umbră sub tot textul, apoi o strălucire în culoarea scenei: se citește și peste cărămizi.
    dark = Image.new("L", (W, H), 0)
    dd = ImageDraw.Draw(dark)
    dd.bitmap((0, 0), glyphs, fill=255)
    y += 36
    for i, row in enumerate(under):
        dd.text((LEFT, y + drop * (i + 0.5)), row, font=small, fill=255, anchor="lm", stroke_width=3)
    layer.paste((0, 0, 0, 255), (0, 0), dark.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(9)))
    halo = glyphs.filter(ImageFilter.GaussianBlur(11)).point(lambda p: int(p * 0.5))
    layer.alpha_composite(Image.merge("RGBA", (*[Image.new("L", (W, H), c) for c in tone], halo)))
    # Litere de metal: deschise sus, în culoarea scenei jos, cu muchie închisă.
    layer.paste((26, 12, 8, 255), (0, 3), glyphs)
    ramp = Image.new("RGB", (1, H))
    for row in range(H):
        k = max(0.0, min(1.0, (row - top) / max(1, bottom - top)))
        wave = (row - top) % step / step
        ramp.putpixel((0, row), blend(blend((255, 246, 222), tone, 0.7), blend((120, 58, 26), tone, 0.22), 1 - min(1, 0.12 * k + 0.88 * wave ** 1.25)))
    layer.paste(ramp.resize((W, H)), (0, 0), glyphs)
    layer.putalpha(ImageChops.lighter(layer.getchannel("A"), glyphs))
    d = ImageDraw.Draw(layer)
    if under:
        d.line((LEFT, rule, LEFT + 150, rule), fill=tone + (255,), width=3)
        d.polygon([(LEFT + 167, rule - 7), (LEFT + 175, rule), (LEFT + 167, rule + 7), (LEFT + 159, rule)], fill=tone + (255,))
        d.line((LEFT + 184, rule, LEFT + 250, rule), fill=tone + (110,), width=2)
    for i, row in enumerate(under):
        d.text((LEFT, y + drop * (i + 0.5)), row, font=small, fill=(240, 226, 208, 255), anchor="lm")
    return layer, glyphs, (int(top), int(bottom))


def grain():
    """Același model de puncte pe fiecare cadru: umbrele rămân line, fără benzi și fără tremur."""
    tile = Image.new("L", (4, 4))
    tile.putdata([n // 2 for n in BAYER])
    row = Image.new("L", (W, 4))
    for x in range(0, W, 4):
        row.paste(tile, (x, 0))
    out = Image.new("L", (W, H))
    for y in range(0, H, 4):
        out.paste(row, (0, y))
    return Image.merge("RGB", (out,) * 3)


def relight(glow):
    """Altă temă pe server: focul, zidurile și steagurile iau culoarea ei; violetul, albastrul și verdele scenelor rămân."""
    hue, depth, _ = rgb_to_hsv(*(c / 255 for c in glow))
    around = [(h + 128) % 256 - 128 for h in range(256)]
    hues = [int(hue * 256 + (a - 10) * 0.3) % 256 if -24 <= a <= 46 else h for h, a in enumerate(around)]
    return hues, [int(s * min(0.88, 0.1 + depth)) for s in range(256)], tuple(int(c * 255) for c in hsv_to_rgb(hue, min(0.5, depth), 1))


def ticket_panel(data):
    from cards import label
    kind = data.get("type") if data.get("type") in TONES else "general"
    theme, tone = data.get("theme") or REALM, TONES[kind]
    shot_at = film(kind)
    if any(theme.get(key) != REALM[key] for key in REALM):
        hues, depths, lit = relight(rgb(theme["glow"]))
        tone, raw = lit if kind in ("general", "staff") else tone, shot_at

        def shot_at(k):
            h, s, v = raw(k).convert("HSV").split()
            return Image.merge("HSV", (h.point(hues), s.point(depths), v)).convert("RGB")
    text, glyphs, (top, bottom) = words(label(data.get("title"), "Tichete"), label(data.get("note")), tone)
    spot = (LEFT - 8, max(0, top - 10), LEFT + ROOM + 8, min(H, bottom + 14))
    letters = glyphs.crop(spot)
    dots = grain()
    # Dunga de lumină, înclinată, care trece o dată peste titlu.
    band = Image.new("L", (190, H), 0)
    bd = ImageDraw.Draw(band)
    for x in range(80):
        bd.line((x + 70, 0, x, H), fill=int(255 * (1 - abs(x - 40) / 40) ** 1.5), width=2)

    def finish(shot, k):
        frame = ImageChops.add(shot, dots, 1, -3)
        frame.paste(text, (0, 0), text)
        if SHINE[0] <= k < SHINE[1]:
            sweep = Image.new("L", letters.size, 0)
            sweep.paste(band, (int((k - SHINE[0]) / (SHINE[1] - SHINE[0]) * (ROOM + 200)) - 170, 0))
            frame.paste((255, 255, 250), spot[:2], ImageChops.multiply(sweep, letters))
        return frame

    # O singură paletă pentru tot filmul, din cadre alese, ca nimic să nu pâlpâie.
    picks = (0, 5, 11, 17, 20, 26, 32, 40)
    sheet = Image.new("RGB", (W // 3, H // 3 * len(picks)))
    for i, k in enumerate(picks):
        sheet.paste(finish(shot_at(k), k).resize((W // 3, H // 3)), (0, H // 3 * i))
    palette = sheet.quantize(240, method=Image.Quantize.MEDIANCUT)
    frames, last = [], None
    for k in range(FILM):
        shot = shot_at(k)
        # Ce abia se mișcă rămâne pe loc: fișier mai mic și zid liniștit.
        if last is not None:
            moved = ImageChops.difference(shot, last).convert("L").reduce(2).point(STILL).filter(ImageFilter.MaxFilter(3))
            shot = Image.composite(shot, last, moved.resize((W, H), Image.Resampling.NEAREST))
        last = shot
        frames.append(finish(shot, k).quantize(palette=palette, dither=Image.Dither.NONE))
    return frames, PACE
