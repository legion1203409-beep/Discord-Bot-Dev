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

from PIL import Image, ImageDraw, ImageFilter, ImageFont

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
    (100, "legendar", ((230, 190, 90), (255, 235, 160)), ((255, 250, 235), (255, 255, 255)), (255, 215, 90), (70, 60, 40), (255, 240, 200), (255, 240, 200), (255, 240, 200), (50, 44, 34)),
    (50, "smarald", ((20, 160, 100), (40, 210, 130)), ((130, 240, 190), (220, 255, 235)), (170, 255, 210), (10, 60, 38), (60, 220, 150), (110, 230, 170), (40, 200, 130), (10, 44, 30)),
    (30, "violet", ((130, 50, 220), (175, 90, 255)), ((210, 160, 255), (245, 225, 255)), (225, 190, 255), (50, 20, 90), (180, 120, 255), (200, 160, 255), (150, 80, 255), (36, 16, 60)),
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
            small_flames.append(((x + sq / 2) * S, (sy + sq / 2 + 1) * S))
        else:
            rounded(d, (x, sy, x + sq, sy + sq), 5, fill=(255, 255, 255, 14), outline=(255, 255, 255, 26), width=S)
    st = data.get("streak_text", "")
    d.text(((left + slots * (sq + gap) + 8) * S, (sy + 2) * S), st, font=mid, fill=fire["text"])

    return img, (ix, iy, isz), small_flames, fire


FRAMES = 14
BG = (43, 45, 49)  # fundalul embed-ului Discord, pentru colțurile rotunjite


def mix(a, b, t):
    return tuple(int(a[k] + (b[k] - a[k]) * t) for k in range(len(a)))


def animate(data):
    base, (ix, iy, isz), small, fire = render(data)
    f = max(0.0, min(1.0, float(data.get("intensity", 0.5))))
    random = __import__("random").Random(7)
    # scântei care urcă din flacără: mai multe când streak-ul e mare
    sparks = [(random.uniform(-0.32, 0.32), random.uniform(0, 1), random.uniform(1.2, 2.6), random.uniform(0.6, 1.4)) for _ in range(int(3 + 14 * f))]
    cx, cy = (ix + isz / 2) * S, (iy + isz / 2 + 10) * S
    outer = mix(fire["outer"][0], fire["outer"][1], f)
    inner = mix(fire["inner"][0], fire["inner"][1], f)
    box = (ix * S, iy * S, (ix + isz) * S, (iy + isz) * S)
    clip = Image.new("L", base.size, 0)
    rounded(ImageDraw.Draw(clip), (ix + 1, iy + 1, ix + isz - 1, iy + isz - 1), 17, fill=255)
    clip = clip.crop(box)
    frames = []
    for n in range(FRAMES):
        t = n / FRAMES * 2 * math.pi
        frame = base.copy()
        layer = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
        ld = ImageDraw.Draw(layer)
        lx = cx - box[0]
        base_y = (isz - 12) * S  # toate flăcările stau pe aceeași bază, nu ies din chenar
        h = (32 + 40 * f) * S * (1 + 0.06 * math.sin(t) + 0.04 * math.sin(3 * t + 1))
        ly = base_y - 0.45 * h
        glow_r = (22 + 26 * f) * S * (1 + 0.08 * math.sin(t + 0.7))
        ld.ellipse([lx - glow_r, ly - glow_r * 0.9, lx + glow_r, ly + glow_r * 1.1], fill=outer + (int(90 + 90 * f),))
        layer = layer.filter(ImageFilter.GaussianBlur(12 * S))
        ld = ImageDraw.Draw(layer)
        sway = 0.06 * h * math.sin(t * 2)
        if f > 0.45:  # flăcări laterale când focul e mare, în spatele celei mari
            side = h * (0.42 + 0.2 * f)
            for k, dx in ((1, -0.27), (2, 0.29)):
                sh = side * (1 + 0.1 * math.sin(t * 2 + k))
                flame(ld, lx + h * dx + sway * 0.2, base_y - 0.655 * sh, sh, outer + (235,), mix(outer, inner, 0.6) + (235,))
        flame(ld, lx + sway * 0.4, base_y - 0.655 * h, h, outer + (255,), inner + (255,))
        for sx, phase, size, speed in sparks:
            p = (phase + n / FRAMES * speed) % 1
            x = lx + sx * isz * S + math.sin(p * 6 + sx * 9) * 4 * S
            y = base_y - h * 0.5 - p * (isz * 0.55) * S
            r = size * S * (1 - p * 0.6)
            ld.ellipse([x - r, y - r, x + r, y + r], fill=fire["spark"] + (int(255 * (1 - p)),))
        frame.paste(Image.alpha_composite(frame.crop(box), Image.composite(layer, Image.new("RGBA", layer.size, (0, 0, 0, 0)), clip)), box[:2])
        d = ImageDraw.Draw(frame)
        for k, (fx, fy) in enumerate(small):
            hh = 15 * S * (1 + 0.1 * math.sin(t * 2 + k))
            flame(d, fx + 0.6 * S * math.sin(t * 2 + k * 1.3), fy, hh, fire["outer"][1] + (255,), fire["inner"][0] + (255,))
        flat = Image.new("RGB", frame.size, BG)
        flat.paste(frame, (0, 0), frame)
        frames.append(flat.resize((W * 2, H * 2), Image.LANCZOS) if S != 2 else flat)
    pal = frames[0].quantize(colors=200, method=Image.Quantize.MEDIANCUT)
    out = [fr.quantize(palette=pal, dither=Image.Dither.NONE) for fr in frames]
    return out


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    out = animate(data)
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=85, loop=0, optimize=False, disposal=1)


if __name__ == "__main__":
    main()
