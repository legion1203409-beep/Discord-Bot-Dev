"""Bannerul animat al Staff Hall: o sală de piatră, două torțe care pâlpâie,
titlul auriu și câte un scut în culoarea fiecărei categorii de staff.

Primește JSON pe stdin {title, subtitle, colors: ["#RRGGBB", ...]} și scrie
un GIF pe stdout (1040x280). Se încarcă o singură dată, la publicarea panoului;
editările de status nu îl mai trimit.
"""
import json
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1040, 280
GOLD = (243, 208, 142)
GOLD_DEEP = (176, 128, 56)
FRAMES = 14


def font(name, size):
    here = Path(__file__).parent
    for candidate in (here / name, here.parents[2] / "assets" / name, here.parent / "announce" / name):
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default()


def hex_rgb(value, fallback=(226, 180, 103)):
    try:
        value = value.lstrip("#")
        return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))
    except Exception:
        return fallback


def plain(text):
    """Fără emoji: fontul bannerului nu le are."""
    return "".join(ch for ch in text if ord(ch) < 0x2190 or 0x2C00 <= ord(ch) < 0xFFF0).strip()


def hall():
    img = Image.new("RGB", (W, H), (10, 8, 8))
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    g = ImageDraw.Draw(glow)
    g.ellipse((W // 2 - 300, 40, W // 2 + 300, 420), fill=(124, 26, 16))
    g.ellipse((-160, 60, 240, 360), fill=(108, 18, 12))
    g.ellipse((W - 240, 60, W + 160, 360), fill=(108, 18, 12))
    glow = glow.filter(ImageFilter.GaussianBlur(70))
    img = Image.blend(img, glow, 0.9)
    d = ImageDraw.Draw(img, "RGBA")
    # zidul: rânduri de blocuri de piatră, abia vizibile
    for row, y in enumerate(range(0, H, 34)):
        offset = 0 if row % 2 else 46
        for x in range(-offset, W, 92):
            d.rectangle((x + 2, y + 2, x + 90, y + 32), outline=(255, 230, 190, 10))
    # arcada din spatele titlului
    cx = W // 2
    d.pieslice((cx - 230, 30, cx + 230, 330), 180, 360, fill=(0, 0, 0, 70))
    d.rectangle((cx - 230, 180, cx + 230, H), fill=(0, 0, 0, 70))
    d.arc((cx - 236, 24, cx + 236, 336), 180, 360, fill=(*GOLD_DEEP, 150), width=2)
    # coloanele de lângă torțe
    for px in (118, W - 150):
        d.rectangle((px, 70, px + 32, H), fill=(22, 17, 14, 255))
        d.rectangle((px - 6, 62, px + 38, 74), fill=(40, 30, 22, 255))
        d.line((px + 4, 74, px + 4, H), fill=(255, 220, 170, 18), width=2)
    # chenarul
    d.rectangle((12, 12, W - 13, H - 13), outline=(*GOLD_DEEP, 170), width=2)
    d.rectangle((20, 20, W - 21, H - 21), outline=(90, 66, 30, 160), width=1)
    for x, y in ((20, 20), (W - 21, 20), (20, H - 21), (W - 21, H - 21)):
        d.polygon([(x, y - 7), (x + 7, y), (x, y + 7), (x - 7, y)], fill=GOLD_DEEP)
    return img


def shield(d, x, y, color, glow):
    w, h = 34, 40
    pts = [(x, y), (x + w, y), (x + w, y + h * 0.55), (x + w / 2, y + h), (x, y + h * 0.55)]
    r, g, b = color
    d.polygon(pts, fill=(int(r * 0.35), int(g * 0.35), int(b * 0.35), 255), outline=(*color, 255))
    inner = [(x + 6, y + 6), (x + w - 6, y + 6), (x + w - 6, y + h * 0.52), (x + w / 2, y + h - 8), (x + 6, y + h * 0.52)]
    d.polygon(inner, fill=(r, g, b, int(120 + 70 * glow)))
    d.line((x + w / 2, y + 9, x + w / 2, y + h - 12), fill=(255, 250, 235, 150), width=2)
    d.line((x + 11, y + 17, x + w - 11, y + 17), fill=(255, 250, 235, 150), width=2)


def torch(frame, x, y, t, seed):
    d = ImageDraw.Draw(frame, "RGBA")
    d.rectangle((x - 4, y, x + 4, y + 46), fill=(60, 40, 24, 255))
    d.polygon([(x - 12, y - 2), (x + 12, y - 2), (x + 7, y + 8), (x - 7, y + 8)], fill=(92, 66, 34, 255))
    flame = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(flame, "RGBA")
    rnd = random.Random(seed + t * 7)
    flick = 0.75 + 0.25 * math.sin(t / FRAMES * math.tau * 2 + seed)
    for i in range(7):
        hgt = (52 + rnd.uniform(-8, 10)) * flick * (1 - i * 0.1)
        wid = 15 - i * 1.8
        sway = math.sin(t / FRAMES * math.tau + i + seed) * 3
        color = [(255, 90, 30), (255, 130, 40), (255, 170, 60), (255, 205, 100), (255, 232, 160), (255, 245, 210), (255, 255, 240)][i]
        d.polygon([(x - wid, y - 2), (x + wid, y - 2), (x + sway * 1.4, y - 2 - hgt * 0.6), (x + sway, y - 2 - hgt)], fill=(*color, 210))
    soft = flame.filter(ImageFilter.GaussianBlur(3))
    halo = flame.filter(ImageFilter.GaussianBlur(12))
    out = Image.alpha_composite(frame, halo)
    out = Image.alpha_composite(out, soft)
    return out


def render(data):
    title = plain(str(data.get("title") or "Staff Hall"))[:40] or "Staff Hall"
    subtitle = plain(str(data.get("subtitle") or ""))[:80]
    colors = [hex_rgb(c) for c in (data.get("colors") or [])][:8]
    base = hall()
    f_title = font("announce-font-serif.ttf", 70)
    f_sub = font("announce-font-sans.ttf", 22)
    while f_title.size > 36 and ImageDraw.Draw(base).textlength(title.upper(), font=f_title) > 640:
        f_title = font("announce-font-serif.ttf", f_title.size - 4)

    # titlul, desenat o dată: strălucire, apoi aur cu degrade
    text = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    td = ImageDraw.Draw(text)
    label = " ".join(title.upper())
    if td.textlength(label, font=f_title) > 700:
        label = title.upper()
    tw = td.textlength(label, font=f_title)
    ty = 64 if subtitle else 86
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).text(((W - tw) / 2, ty), label, font=f_title, fill=255)
    glow = mask.filter(ImageFilter.GaussianBlur(14))
    text.paste(Image.new("RGBA", (W, H), (255, 150, 60, 140)), (0, 0), glow)
    grad = Image.new("RGBA", (W, H))
    gd = ImageDraw.Draw(grad)
    for y in range(H):
        k = min(1, max(0, (y - ty) / 80))
        gd.line((0, y, W, y), fill=(int(255 - 40 * k), int(240 - 80 * k), int(200 - 120 * k), 255))
    text.paste(grad, (0, 0), mask)
    if subtitle:
        sw = td.textlength(subtitle, font=f_sub)
        td.text(((W - sw) / 2, ty + f_title.size + 18), subtitle, font=f_sub, fill=(214, 196, 170, 255))
        lw = 120
        y = ty + f_title.size + 6
        td.line(((W - lw) / 2 - 40, y, (W - lw) / 2 + 30, y), fill=(*GOLD_DEEP, 200), width=1)
        td.line(((W + lw) / 2 - 30, y, (W + lw) / 2 + 40, y), fill=(*GOLD_DEEP, 200), width=1)
        td.polygon([(W / 2, y - 5), (W / 2 + 5, y), (W / 2, y + 5), (W / 2 - 5, y)], fill=GOLD)

    rnd = random.Random(11)
    embers = [(rnd.uniform(60, W - 60), rnd.uniform(0, H), rnd.uniform(0.6, 1.6), rnd.uniform(1, 2.4)) for _ in range(26)]
    frames = []
    for t in range(FRAMES):
        frame = base.convert("RGBA")
        light = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ld = ImageDraw.Draw(light)
        for x in (134, W - 134):
            r = 120 + 14 * math.sin(t / FRAMES * math.tau * 2 + x)
            ld.ellipse((x - r, 60 - r * 0.6, x + r, 60 + r * 1.1), fill=(255, 120, 40, 46))
        light = light.filter(ImageFilter.GaussianBlur(30))
        frame = Image.alpha_composite(frame, light)
        frame = torch(frame, 134, 92, t, 1)
        frame = torch(frame, W - 134, 92, t, 5)
        frame = Image.alpha_composite(frame, text)
        d = ImageDraw.Draw(frame, "RGBA")
        if colors:
            gap = 14
            total = len(colors) * 34 + (len(colors) - 1) * gap
            x0 = (W - total) / 2
            for i, c in enumerate(colors):
                pulse = 0.5 + 0.5 * math.sin(t / FRAMES * math.tau + i * 0.9)
                shield(d, x0 + i * (34 + gap), H - 74, c, pulse)
        for (x, y0, speed, size) in embers:
            y = (y0 - t * speed * 9) % H
            a = int(200 * (y / H))
            d.ellipse((x - size, y - size, x + size, y + size), fill=(255, 170, 80, a))
        frames.append(frame.convert("RGB"))

    # paleta comună: cadrul întâi plus o bandă cu culorile scuturilor, ca nicio culoare de categorie să nu se piardă
    sample = Image.new("RGB", (W, H + 60))
    sample.paste(frames[0], (0, 0))
    sd = ImageDraw.Draw(sample)
    for i, (r, g, b) in enumerate(colors or [GOLD]):
        for j, k in enumerate((1.0, 0.75, 0.5, 0.35)):
            sd.rectangle((i * 120 + j * 30, H, i * 120 + j * 30 + 29, H + 59), fill=(int(r * k), int(g * k), int(b * k)))
    palette = sample.quantize(colors=250, method=Image.Quantize.MEDIANCUT)
    out = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    buf = sys.stdout.buffer
    out[0].save(buf, format="GIF", save_all=True, append_images=out[1:], duration=90, loop=0, optimize=False, disposal=1)


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    render(data)


if __name__ == "__main__":
    main()
