"""Bannerul animat pentru anunțurile din site: fundal întunecat, jar, titlul auriu.

Primește JSON pe stdin {title, kicker} și scrie un GIF pe stdout (1040x320).
"""
import json
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1040, 320
GOLD = (243, 208, 142)
GOLD_DEEP = (190, 140, 60)
EMBER = (255, 107, 61)
FRAMES = 16


def font(name, size):
    here = Path(__file__).parent
    for candidate in (here / name, here.parents[2] / "assets" / name):
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default()


def wrap(draw, text, fnt, width):
    words, lines, line = text.split(), [], ""
    for word in words:
        test = f"{line} {word}".strip()
        if draw.textlength(test, font=fnt) <= width or not line:
            line = test
        else:
            lines.append(line)
            line = word
    if line:
        lines.append(line)
    return lines


def background():
    img = Image.new("RGB", (W, H), (12, 9, 8))
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    g = ImageDraw.Draw(glow)
    g.ellipse((-200, 120, 520, 620), fill=(120, 36, 14))
    g.ellipse((640, -260, 1300, 260), fill=(70, 24, 12))
    g.ellipse((300, 220, 900, 560), fill=(150, 60, 18))
    glow = glow.filter(ImageFilter.GaussianBlur(90))
    img = Image.blend(img, glow, 0.85)
    d = ImageDraw.Draw(img)
    # chenar dublu auriu, ca la un pergament regal
    d.rectangle((14, 14, W - 15, H - 15), outline=(120, 88, 40), width=2)
    d.rectangle((22, 22, W - 23, H - 23), outline=(70, 52, 26), width=1)
    for cx, cy in ((22, 22), (W - 23, 22), (22, H - 23), (W - 23, H - 23)):
        d.polygon([(cx, cy - 7), (cx + 7, cy), (cx, cy + 7), (cx - 7, cy)], fill=GOLD_DEEP)
    # vignetă
    vig = Image.new("L", (W, H), 0)
    ImageDraw.Draw(vig).rectangle((40, 30, W - 40, H - 30), fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(60))
    dark = Image.new("RGB", (W, H), (6, 4, 4))
    return Image.composite(img, dark, vig)


def text_layer(title, kicker):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    small = font("announce-font-sans.ttf", 17)
    k = " ".join(kicker.upper())
    kw = d.textlength(k, font=small)
    ky = 62
    d.text(((W - kw) / 2, ky), k, font=small, fill=(226, 180, 103))
    line_w = 70
    d.line(((W - kw) / 2 - line_w - 18, ky + 11, (W - kw) / 2 - 18, ky + 11), fill=(150, 110, 50), width=2)
    d.line(((W + kw) / 2 + 18, ky + 11, (W + kw) / 2 + line_w + 18, ky + 11), fill=(150, 110, 50), width=2)

    size = 62
    while True:
        big = font("announce-font-serif.ttf", size)
        lines = wrap(d, title, big, W - 160)
        if len(lines) <= 2 or size <= 34:
            break
        size -= 4
    lines = lines[:2]
    while len(lines) == 2 and d.textlength(lines[1], font=big) > W - 160:
        lines[1] = lines[1][:-2] + "…"
    lh = size * 1.18
    top = 110 + (2 - len(lines)) * lh / 2
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    for i, line in enumerate(lines):
        tw = d.textlength(line, font=big)
        sd.text(((W - tw) / 2, top + i * lh + 3), line, font=big, fill=(255, 107, 61, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(10))
    layer = Image.alpha_composite(shadow, layer)
    d = ImageDraw.Draw(layer)
    for i, line in enumerate(lines):
        tw = d.textlength(line, font=big)
        d.text(((W - tw) / 2, top + i * lh), line, font=big, fill=GOLD)
    # ornament sub titlu
    oy = top + len(lines) * lh + 18
    d.line((W / 2 - 120, oy, W / 2 - 14, oy), fill=(150, 110, 50), width=2)
    d.line((W / 2 + 14, oy, W / 2 + 120, oy), fill=(150, 110, 50), width=2)
    d.polygon([(W / 2, oy - 7), (W / 2 + 7, oy), (W / 2, oy + 7), (W / 2 - 7, oy)], fill=EMBER)
    return layer


def plain(text):
    """Fără emoji: fontul nu le are, iar pe banner ar apărea ca pătrățele."""
    kept = "".join(ch for ch in text if ord(ch) < 0x2000 or ch in "–—„”“’…")
    return " ".join(kept.split())


def render(data):
    base = background()
    title = plain(str(data.get("title") or "")) or "Anunț"
    text = text_layer(title[:140], plain(str(data.get("kicker") or "Anunț"))[:60] or "Anunț")
    rnd = random.Random(11)
    embers = [(rnd.uniform(40, W - 40), rnd.uniform(0, 1), rnd.uniform(1.2, 3.2), rnd.uniform(0.6, 1.4), rnd.uniform(0, 6.28)) for _ in range(46)]
    frames = []
    for n in range(FRAMES):
        t = n / FRAMES
        frame = base.convert("RGBA")
        fx = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        fd = ImageDraw.Draw(fx)
        for x, phase, r, speed, ph in embers:
            p = (phase + t * speed) % 1
            y = H - 30 - p * (H - 40)
            xx = x + math.sin(p * 6 + ph) * 12
            a = int(255 * math.sin(p * math.pi))
            fd.ellipse((xx - r * 2.4, y - r * 2.4, xx + r * 2.4, y + r * 2.4), fill=(255, 120, 50, a // 4))
            fd.ellipse((xx - r, y - r, xx + r, y + r), fill=(255, 210, 140, a))
        frame = Image.alpha_composite(frame, fx.filter(ImageFilter.GaussianBlur(0.6)))
        frame = Image.alpha_composite(frame, text)
        frames.append(frame.convert("RGB"))
    pal = frames[0].quantize(colors=220, method=Image.Quantize.MEDIANCUT)
    return [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    out = render(data)
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=90, loop=0, disposal=1)


if __name__ == "__main__":
    main()
