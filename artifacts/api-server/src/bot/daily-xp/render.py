"""Cardul Daily XP: o imagine compactă în stilul botului (întuneric, aur, jar).

Primește JSON pe stdin și scrie un PNG pe stdout:
  reward (int), badge {"kind": "ready"|"claimed"|"wait"|"off", "text": str},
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
    img = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))

    # fundal cu strălucire de jar în colțul iconiței
    bg = Image.new("RGBA", img.size, (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    rounded(bd, (0, 0, W - 1, H - 1), 16, fill=(20, 16, 14, 255))
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([(-40) * S, (-30) * S, 200 * S, 190 * S], fill=(255, 107, 61, 70))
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
    rounded(td, (ix, iy, ix + isz, iy + isz), 18, fill=(58, 30, 14, 255), outline=(226, 180, 103, 140), width=S)
    halo = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(halo).ellipse([(ix + 22) * S, (iy + 26) * S, (ix + isz - 22) * S, (iy + isz - 6) * S], fill=(255, 140, 60, 150))
    halo = halo.filter(ImageFilter.GaussianBlur(14 * S))
    tile.alpha_composite(halo)
    fd = ImageDraw.Draw(tile)
    flame(fd, (ix + isz / 2) * S, (iy + isz / 2 + 4) * S, 70 * S, (255, 107, 61, 255), (255, 208, 120, 255))
    for sx, sy, r in ((ix + 30, iy + 30, 2.2), (ix + 86, iy + 24, 1.6), (ix + 92, iy + 56, 2), (ix + 24, iy + 70, 1.4)):
        fd.ellipse([(sx - r) * S, (sy - r) * S, (sx + r) * S, (sy + r) * S], fill=(255, 220, 150, 230))
    img.alpha_composite(tile)
    d = ImageDraw.Draw(img)

    left = ix + isz + 20
    right = W - 18

    # +XP
    big = font(30)
    d.text((left * S, 20 * S), f"+{data['reward']:,} XP".replace(",", "."), font=big, fill=GOLD, stroke_width=S, stroke_fill=GOLD)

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
    slots = max(1, min(10, int(data.get("slots", 7))))
    lit = max(0, min(slots, int(data.get("streak", 0))))
    for i in range(slots):
        x = left + i * (sq + gap)
        if i < lit:
            rounded(d, (x, sy, x + sq, sy + sq), 5, fill=(110, 40, 16, 255), outline=(255, 140, 60, 220), width=S)
            flame(d, (x + sq / 2) * S, (sy + sq / 2 + 1) * S, 15 * S, (255, 107, 61, 255), (255, 210, 120, 255))
        else:
            rounded(d, (x, sy, x + sq, sy + sq), 5, fill=(255, 255, 255, 14), outline=(255, 255, 255, 26), width=S)
    st = data.get("streak_text", "")
    d.text(((left + slots * (sq + gap) + 8) * S, (sy + 2) * S), st, font=mid, fill=EMBER_HI)

    return img.resize((W * 2, H * 2), Image.LANCZOS) if S != 2 else img


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    out = render(data)
    out.save(sys.stdout.buffer, format="PNG")


if __name__ == "__main__":
    main()
