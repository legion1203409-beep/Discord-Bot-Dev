"""Cardul Daily XP: o imagine compactă în stilul botului (întuneric, aur, jar).

Focul e animat (GIF), crește cu streak-ul (`intensity` 0..1) și își schimbă
culoarea după zilele la rând (`days`): portocaliu, auriu, albastru, violet, smarald, legendar.
Primește JSON pe stdin și scrie un GIF pe stdout:
  reward (int) sau headline (str), badge {"kind": "ready"|"claimed"|"wait"|"off", "text": str},
  level (int|null), progress (0..1), xp_text (str), subtitle (str, dacă nu e nivel),
  streak (int), slots (int), streak_text (str)
"""
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

S = 2  # desenăm la dublu, apoi micșorăm: margini netede
W, H = 520, 150
GOLD = (245, 196, 81)
GOLD_SOFT = (226, 180, 103)
EMBER = (255, 107, 61)
EMBER_HI = (255, 180, 94)
TEXT = (242, 236, 226)

# Culoarea focului după zilele la rând (streak): un „rang” al focului.
FIRE_TIERS = [
    # de la zi, nume, flacără exterior (mic→mare), interior (mic→mare), scântei, pătrățel, contur, text, strălucire, piatră
    (35, "legendar", ((230, 190, 90), (255, 235, 160)), ((255, 250, 235), (255, 255, 255)), (255, 215, 90), (70, 60, 40), (255, 240, 200), (255, 240, 200), (255, 240, 200), (50, 44, 34)),
    (28, "smarald", ((20, 160, 100), (40, 210, 130)), ((130, 240, 190), (220, 255, 235)), (170, 255, 210), (10, 60, 38), (60, 220, 150), (110, 230, 170), (40, 200, 130), (10, 44, 30)),
    (21, "violet", ((130, 50, 220), (175, 90, 255)), ((210, 160, 255), (245, 225, 255)), (225, 190, 255), (50, 20, 90), (180, 120, 255), (200, 160, 255), (150, 80, 255), (36, 16, 60)),
    (14, "albastru", ((40, 110, 230), (70, 160, 255)), ((140, 200, 255), (220, 245, 255)), (180, 225, 255), (14, 40, 90), (90, 170, 255), (130, 190, 255), (60, 140, 255), (14, 28, 58)),
    (7, "auriu", ((220, 150, 30), (255, 200, 60)), ((255, 220, 120), (255, 250, 210)), (255, 240, 170), (100, 70, 10), (255, 205, 80), (255, 214, 102), (255, 190, 60), (60, 42, 12)),
    (0, "portocaliu", ((200, 60, 30), (255, 120, 50)), ((255, 160, 80), (255, 236, 170)), (255, 220, 150), (110, 40, 16), (255, 140, 60), (255, 180, 94), (255, 107, 61), (58, 30, 14)),
]


def fire_tier(days):
    for tier in FIRE_TIERS:
        if days >= tier[0]:
            keys = ("from", "name", "outer", "inner", "spark", "sq", "sq_line", "text", "glow", "stone")
            return dict(zip(keys, tier))
    return None


MUTED = (170, 160, 148)


def font(size):
    here = Path(__file__).parent
    for candidate in (here / "card-font.ttf", here.parents[2] / "assets" / "activity-rank-font.ttf"):
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size * S)
    return ImageFont.load_default()


def flame(draw, cx, cy, h, fill, inner=None):
    """O limbă de foc: picătură cu vârful sus, puțin aplecată."""
    pts = []
    for i in range(41):
        t = i / 40 * 2 * math.pi
        # picătură: lată jos, ascuțită sus
        x = math.sin(t) * (0.5 - 0.22 * math.cos(t)) * 0.62
        y = -math.cos(t) * 0.5
        y = y - 0.18 * (1 - math.cos(t)) * 0  # păstrează forma simplă
        tip = max(0.0, -y) ** 1.6
        x *= 1 - 0.75 * tip
        x += 0.08 * tip
        pts.append((cx + x * h, cy + (y * 1.15 + 0.08) * h))
    draw.polygon(pts, fill=fill)
    if inner:
        flame(draw, cx + 0.03 * h, cy + 0.16 * h, h * 0.55, inner)


def rounded(draw, box, r, **kw):
    draw.rounded_rectangle([v * S for v in box], radius=r * S, **kw)


def render(data):
    fire = fire_tier(int(data.get("days", data.get("streak", 0)) or 0))
    img = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))

    # fundal cu strălucire de jar în colțul iconiței
    bg = Image.new("RGBA", img.size, (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    rounded(bd, (0, 0, W - 1, H - 1), 16, fill=(20, 16, 14, 255))
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([(-40) * S, (-30) * S, 200 * S, 190 * S], fill=fire["glow"] + (70,))
    glow = glow.filter(ImageFilter.GaussianBlur(40 * S))
    bg.alpha_composite(glow)
    mask = Image.new("L", img.size, 0)
    rounded(ImageDraw.Draw(mask), (0, 0, W - 1, H - 1), 16, fill=255)
    img.paste(bg, (0, 0), mask)
    d = ImageDraw.Draw(img)
    rounded(d, (0.5, 0.5, W - 1.5, H - 1.5), 16, outline=(226, 180, 103, 90), width=S)

    # iconița: piatră de jar cu flacără
    ix, iy, isz = 18, 18, 114
    tile = Image.new("RGBA", img.size, (0, 0, 0, 0))
    td = ImageDraw.Draw(tile)
    rounded(td, (ix, iy, ix + isz, iy + isz), 18, fill=fire["stone"] + (255,), outline=(226, 180, 103, 140), width=S)
    img.alpha_composite(tile)
    d = ImageDraw.Draw(img)

    left = ix + isz + 20
    right = W - 18

    # +XP
    # titlul: „+50 XP” sau, pentru /profil și anunțuri, un nume (micșorat ca să încapă lângă insignă)
    headline = data.get("headline") or f"+{data.get('reward', 0):,} XP".replace(",", ".")
    room = (right - left - 170) * S
    size = 30
    big = font(size)
    while size > 16 and d.textlength(headline, font=big) > room:
        size -= 2
        big = font(size)
    while len(headline) > 1 and d.textlength(headline, font=big) > room:
        headline = headline[:-2] + "…"
    d.text((left * S, (20 + (30 - size) / 2) * S), headline, font=big, fill=GOLD, stroke_width=S, stroke_fill=GOLD)

    # insigna de status
    badge = data.get("badge") or {}
    kind = badge.get("kind", "ready")
    colors = {
        "ready": ((61, 220, 132, 38), (61, 220, 132, 120), (126, 226, 164)),
        "claimed": ((226, 180, 103, 38), (226, 180, 103, 130), (243, 208, 142)),
        "wait": ((255, 255, 255, 18), (255, 255, 255, 60), (200, 194, 186)),
        "off": ((255, 255, 255, 12), (255, 255, 255, 40), MUTED),
    }[kind]
    small = font(12)
    label = badge.get("text", "")
    tw = d.textlength(label, font=small) / S
    bw = tw + 26
    bx = right - bw
    rounded(d, (bx, 24, right, 48), 12, fill=colors[0], outline=colors[1], width=S)
    dot = (bx + 12, 36)
    d.ellipse([(dot[0] - 3.5) * S, (dot[1] - 3.5) * S, (dot[0] + 3.5) * S, (dot[1] + 3.5) * S], fill=colors[2])
    geo = {"dot": (dot[0] * S, dot[1] * S), "dot_color": colors[2], "kind": kind, "bar": None, "card_mask": mask}
    d.text(((bx + 20) * S, 29 * S), label, font=small, fill=colors[2])

    # nivel + bară, sau un subtitlu (pe panoul comun)
    mid = font(13)
    row = 72
    if data.get("level") is not None:
        lvl = f"Nivel {data['level']}"
        d.text((left * S, (row - 1) * S), lvl, font=mid, fill=TEXT)
        xp = data.get("xp_text", "")
        xw = d.textlength(xp, font=mid) / S
        d.text(((right - xw) * S, (row - 1) * S), xp, font=mid, fill=MUTED)
        bx0 = left + d.textlength(lvl, font=mid) / S + 12
        bx1 = right - xw - 12
        rounded(d, (bx0, row + 3, bx1, row + 13), 5, fill=(255, 255, 255, 22))
        p = max(0.0, min(1.0, float(data.get("progress", 0))))
        if p > 0:
            bar = Image.new("RGBA", img.size, (0, 0, 0, 0))
            bdraw = ImageDraw.Draw(bar)
            x1 = bx0 + max(10, (bx1 - bx0) * p)
            for i in range(int((x1 - bx0) * S)):
                t = i / max(1, (bx1 - bx0) * S)
                c = tuple(int(EMBER[k] + (EMBER_HI[k] - EMBER[k]) * t) for k in range(3)) + (255,)
                bdraw.line([(bx0 * S + i, (row + 3) * S), (bx0 * S + i, (row + 13) * S)], fill=c)
            bmask = Image.new("L", img.size, 0)
            rounded(ImageDraw.Draw(bmask), (bx0, row + 3, x1, row + 13), 5, fill=255)
            shine = bar.copy().filter(ImageFilter.GaussianBlur(5 * S))
            img.alpha_composite(shine)
            img.paste(bar, (0, 0), bmask)
            d = ImageDraw.Draw(img)
            geo["bar"] = (bx0 * S, (row + 3) * S, x1 * S, (row + 13) * S, bmask)
    else:
        d.text((left * S, (row - 1) * S), data.get("subtitle", ""), font=mid, fill=MUTED)

    # streak: pătrățele cu foc
    sq, gap, sy = 20, 5, 104
    small_flames = []
    slots = max(1, min(10, int(data.get("slots", 7))))
    lit = max(0, min(slots, int(data.get("streak", 0))))
    for i in range(slots):
        x = left + i * (sq + gap)
        if i < lit:
            rounded(d, (x, sy, x + sq, sy + sq), 5, fill=fire["sq"] + (255,), outline=fire["sq_line"] + (220,), width=S)
            small_flames.append(((x + sq / 2) * S, (sy + sq / 2 + 1) * S, x * S, sy * S, sq * S))
        else:
            rounded(d, (x, sy, x + sq, sy + sq), 5, fill=(255, 255, 255, 14), outline=(255, 255, 255, 26), width=S)
    st = data.get("streak_text", "")
    d.text(((left + slots * (sq + gap) + 8) * S, (sy + 2) * S), st, font=mid, fill=fire["text"])

    geo["tile"] = (ix, iy, isz)
    geo["small"] = small_flames
    return img, geo, fire


FRAMES = 24
FRAME_MS = 60
BG = (43, 45, 49)  # fundalul embed-ului Discord, pentru colțurile rotunjite
TAU = 2 * math.pi


def mix(a, b, t):
    return tuple(int(a[k] + (b[k] - a[k]) * t) for k in range(len(a)))


def star(draw, x, y, r, fill):
    """O stea cu patru colțuri (sclipire)."""
    k = r * 0.28
    draw.polygon([(x, y - r), (x + k, y - k), (x + r, y), (x + k, y + k), (x, y + r), (x - k, y + k), (x - r, y), (x - k, y - k)], fill=fill)


def tier_aura(ld, fire, lx, ly, size, t, f):
    """Efectul special al fiecărei culori de foc, desenat în spatele flăcării. `t` 0..1, bucla e fără cusătură."""
    name = fire["name"]
    w = t * TAU
    c = fire["spark"]
    if name == "legendar":  # raze de lumină care se rotesc
        rays, reach = 12, size * 0.75
        for i in range(rays):
            a = i / rays * TAU + t * TAU / rays
            a1, a2 = a - 0.07, a + 0.07
            ld.polygon(
                [
                    (lx, ly),
                    (lx + math.cos(a1) * reach, ly + math.sin(a1) * reach),
                    (lx + math.cos(a2) * reach, ly + math.sin(a2) * reach),
                ],
                fill=(255, 235, 170, 70),
            )
        for i in range(6):
            a = i / 6 * TAU + 0.4
            tw = 0.5 + 0.5 * math.sin(w * 2 + i * 1.7)
            star(ld, lx + math.cos(a) * size * 0.36, ly - size * 0.05 + math.sin(a) * size * 0.3, (2 + 3 * tw) * S, (255, 250, 220, int(120 + 135 * tw)))
    elif name == "smarald":  # fuioare care urcă în spirală
        for i in range(10):
            p = (i / 10 + t) % 1
            a = p * TAU * 1.5 + i
            x = lx + math.cos(a) * size * (0.32 - 0.14 * p)
            y = ly + size * 0.32 - p * size * 0.7
            r = (2.6 - 1.4 * p) * S
            ld.ellipse([x - r, y - r, x + r, y + r], fill=c + (int(230 * math.sin(p * math.pi)),))
    elif name == "violet":  # rune care se rotesc în jurul focului
        n, rad = 8, size * 0.4
        for i in range(n):
            a = i / n * TAU + t * TAU / n
            x, y = lx + math.cos(a) * rad, ly + math.sin(a) * rad * 0.82
            r = 2.4 * S
            ld.ellipse([x - r, y - r, x + r, y + r], fill=c + (220,))
            ld.line([(x - r * 1.6, y), (x + r * 1.6, y)], fill=c + (110,), width=S)
        ld.ellipse([lx - rad, ly - rad * 0.82, lx + rad, ly + rad * 0.82], outline=c + (70,), width=S)
    elif name == "albastru":  # inele de energie care pulsează
        for k in range(2):
            p = (t + k / 2) % 1
            rad = size * (0.18 + 0.32 * p)
            ld.ellipse([lx - rad, ly - rad * 0.85, lx + rad, ly + rad * 0.85], outline=c + (int(200 * (1 - p)),), width=2 * S)
    elif name == "auriu":  # stele care sclipesc
        for i, (dx, dy) in enumerate(((-0.36, -0.3), (0.34, -0.36), (0.4, 0.05), (-0.4, 0.08), (0.05, -0.44))):
            tw = max(0.0, math.sin(w * 2 + i * 1.3))
            star(ld, lx + dx * size, ly + dy * size, (1.5 + 4 * tw) * S, (255, 245, 200, int(255 * tw)))


def tongue(ld, x, base_y, h, outer, inner, alpha=255):
    flame(ld, x, base_y - 0.655 * h, h, outer + (alpha,), inner + (alpha,))


def animate(data):
    base, geo, fire = render(data)
    ix, iy, isz = geo["tile"]
    f = max(0.0, min(1.0, float(data.get("intensity", 0.5))))
    rnd = __import__("random").Random(7)
    # scântei: viteză întreagă (1 sau 2 urcări pe buclă), ca bucla să nu sară
    sparks = [(rnd.uniform(-0.3, 0.3), rnd.uniform(0, 1), rnd.uniform(1.2, 2.6), rnd.choice((1, 1, 2)), rnd.uniform(0, TAU)) for _ in range(int(5 + 16 * f))]
    outer = mix(fire["outer"][0], fire["outer"][1], f)
    inner = mix(fire["inner"][0], fire["inner"][1], f)
    box = (ix * S, iy * S, (ix + isz) * S, (iy + isz) * S)
    bw, bh = box[2] - box[0], box[3] - box[1]
    clip = Image.new("L", base.size, 0)
    rounded(ImageDraw.Draw(clip), (ix + 1, iy + 1, ix + isz - 1, iy + isz - 1), 17, fill=255)
    clip = clip.crop(box)
    empty = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))

    # strălucirea care respiră în spatele iconiței: două variante ale fundalului, amestecate pe cadru
    glow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([(ix - 30) * S, (iy - 20) * S, (ix + isz + 60) * S, (iy + isz + 20) * S], fill=fire["glow"] + (60,))
    glow = glow.filter(ImageFilter.GaussianBlur(30 * S))
    glow_mask = Image.new("RGBA", base.size, (0, 0, 0, 0))
    glow_mask.paste(glow, (0, 0), geo["card_mask"])
    base_hot = Image.alpha_composite(base, glow_mask)

    # raza de lumină care trece peste card (doar când e ceva de sărbătorit)
    sweep = geo["kind"] in ("ready", "claimed")
    band = Image.new("L", (60 * S, base.size[1] * 2), 0)
    ImageDraw.Draw(band).rectangle((24 * S, 0, 36 * S, band.size[1]), fill=40)
    band = band.filter(ImageFilter.GaussianBlur(8 * S)).rotate(-18, expand=True)

    lx, base_y = bw / 2, (isz - 12) * S
    frames = []
    for n in range(FRAMES):
        t = n / FRAMES
        w = t * TAU
        frame = Image.blend(base, base_hot, 0.5 + 0.5 * math.sin(w))

        # --- iconița: aura culorii, strălucire, limbi de foc, scântei
        h = (32 + 40 * f) * S * (1 + 0.07 * math.sin(w) + 0.04 * math.sin(3 * w + 1))
        ly = base_y - 0.45 * h
        halo = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        hd = ImageDraw.Draw(halo)
        gr = (24 + 26 * f) * S * (1 + 0.1 * math.sin(w + 0.7))
        hd.ellipse([lx - gr, ly - gr * 0.9, lx + gr, ly + gr * 1.15], fill=outer + (int(100 + 90 * f),))
        halo = halo.filter(ImageFilter.GaussianBlur(13 * S))
        aura = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        tier_aura(ImageDraw.Draw(aura), fire, lx, ly, isz * S, t, f)
        halo = Image.alpha_composite(halo, aura)
        ld = ImageDraw.Draw(halo)
        sway = 0.07 * h * math.sin(w * 2)
        fl_layer = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        ld = ImageDraw.Draw(fl_layer)
        # limbi de foc în spate, fiecare cu ritmul ei
        for k, dx, scale in ((1, -0.3, 0.5), (2, 0.31, 0.48), (3, -0.14, 0.7), (4, 0.16, 0.66)):
            if k > 2 and f < 0.3:
                continue
            sh = h * (scale + 0.14 * f) * (1 + 0.12 * math.sin(w * k + k))
            tongue(ld, lx + h * dx + sway * 0.3 * math.sin(w + k), base_y, sh, mix(outer, (0, 0, 0), 0.12), mix(outer, inner, 0.55))
        tongue(ld, lx + sway * 0.45, base_y, h, outer, inner)
        # miezul care pâlpâie
        core = h * (0.34 + 0.04 * math.sin(w * 3 + 2))
        tongue(ld, lx + sway * 0.5, base_y - h * 0.02, core, inner, (255, 255, 250))
        halo = Image.alpha_composite(halo, fl_layer)
        # scânteile pe un strat separat: desenate direct peste flacără ar „găuri” culoarea
        sp_layer = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        ld = ImageDraw.Draw(sp_layer)
        for sx, phase, size, speed, ph in sparks:
            p = (phase + t * speed) % 1
            def at(q):
                return (lx + sx * isz * S + math.sin(q * 7 + ph) * 5 * S, base_y - h * 0.45 - q * isz * 0.62 * S)
            x, y = at(p)
            px, py = at(max(0.0, p - 0.05))
            a = int(255 * math.sin(min(1.0, p) * math.pi) ** 0.7)
            r = size * S * (1 - p * 0.55)
            ld.line([(px, py), (x, y)], fill=fire["spark"] + (a // 3,), width=max(1, int(r)))
            ld.ellipse([x - r, y - r, x + r, y + r], fill=fire["spark"] + (a,))
        halo = Image.alpha_composite(halo, sp_layer)
        tile = frame.crop(box)
        frame.paste(Image.alpha_composite(tile, Image.composite(halo, empty, clip)), box[:2])
        # de aici se desenează pe imaginea fără transparență: amestecul culorilor e corect
        flat = Image.new("RGB", frame.size, BG)
        flat.paste(frame, (0, 0), frame)
        d = ImageDraw.Draw(flat, "RGBA")

        # --- pătrățelele: foc care pâlpâie și un val de lumină care trece peste ele
        for k, (fx, fy, qx, qy, qs) in enumerate(geo["small"]):
            wave = max(0.0, math.cos(w - k * 0.7)) ** 6
            if wave > 0.05:
                d.rounded_rectangle((qx, qy, qx + qs, qy + qs), radius=5 * S, fill=fire["spark"] + (int(70 * wave),))
            hh = 15 * S * (1 + 0.12 * math.sin(w * 2 + k) + 0.15 * wave)
            flame(d, fx + 0.7 * S * math.sin(w * 2 + k * 1.3), fy, hh, fire["outer"][1] + (255,), mix(fire["inner"][0], (255, 255, 255), wave * 0.6) + (255,))

        # --- bara de XP: o sclipire care o parcurge
        if geo["bar"]:
            x0, y0, x1, y1, bmask = geo["bar"]
            pos = x0 + (x1 - x0 + 60 * S) * t - 30 * S
            streak = Image.new("L", flat.size, 0)
            ImageDraw.Draw(streak).rectangle((pos - 5 * S, y0, pos + 5 * S, y1), fill=170)
            streak = ImageChops.multiply(streak.filter(ImageFilter.GaussianBlur(4 * S)), bmask)
            flat.paste((255, 250, 235), (0, 0, flat.size[0], flat.size[1]), streak)

        # --- punctul insignei: un inel care pulsează
        if geo["kind"] in ("ready", "claimed"):
            dx, dy = geo["dot"]
            rr = (3.5 + 7 * t) * S
            d.ellipse((dx - rr, dy - rr, dx + rr, dy + rr), outline=geo["dot_color"] + (int(200 * (1 - t)),), width=S)

        # --- raza de lumină peste tot cardul, o dată pe buclă
        if sweep and t < 0.55:
            x = int(-band.size[0] + (base.size[0] + band.size[0]) * (t / 0.55))
            light = Image.new("L", base.size, 0)
            light.paste(band, (x, -band.size[1] // 4))
            light = ImageChops.multiply(light, geo["card_mask"])
            flat.paste((255, 244, 220), (0, 0, flat.size[0], flat.size[1]), light)

        frames.append(flat)

    # o paletă comună, din mai multe cadre, ca toate culorile efectelor să încapă
    picks = range(0, FRAMES, 3)
    sample = Image.new("RGB", (base.size[0], base.size[1] * len(picks)))
    for i, k in enumerate(picks):
        sample.paste(frames[k], (0, base.size[1] * i))
    pal = sample.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    return [fr.quantize(palette=pal, dither=Image.Dither.NONE) for fr in frames]


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    out = animate(data)
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=FRAME_MS, loop=0, optimize=False, disposal=1)


if __name__ == "__main__":
    main()
