"""Bannerul animat pentru anunțurile din site: fundal întunecat, jar, titlul auriu.

Primește JSON pe stdin {title, kicker} și scrie un GIF pe stdout (1040x320).
Cu {kind: "promote"|"demote", name, from, to, avatar, icon} desenează cardul de
grad: avatarul membrului, sigla serverului și gradul vechi ➜ gradul nou.
"""
import base64
import io
import json
import math
import random
import sys
import unicodedata
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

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


def picture(encoded, size):
    """Imagine rotundă din base64; None dacă lipsește sau e stricată."""
    if not encoded:
        return None
    try:
        img = Image.open(io.BytesIO(base64.b64decode(encoded)))
        if img.width * img.height > 16_000_000:
            return None
        img = ImageOps.fit(img.convert("RGBA"), (size, size), Image.Resampling.LANCZOS)
    except Exception:
        return None
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    out = Image.new("RGBA", (size, size), (28, 20, 17, 255))
    out.alpha_composite(img)
    out.putalpha(mask.resize((size, size), Image.Resampling.LANCZOS))
    return out


def disc(layer, cx, cy, radius, fill):
    """Cerc neted, fără margini zimțate."""
    side = radius * 2
    mask = Image.new("L", (side * 4, side * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, side * 4 - 1, side * 4 - 1), fill=255)
    layer.paste(Image.new("RGBA", (side, side), fill), (cx - radius, cy - radius), mask.resize((side, side), Image.Resampling.LANCZOS))


def fitted(draw, text, name, size, smallest, width):
    """Cea mai mare literă la care încape textul; la nevoie îl scurtează."""
    while size > smallest and draw.textlength(text, font=font(name, size)) > width:
        size -= 2
    fnt = font(name, size)
    if draw.textlength(text, font=fnt) > width:
        while text and draw.textlength(text + "…", font=fnt) > width:
            text = text[:-1]
        text = text.rstrip() + "…"
    return text, fnt


def rank_layer(data, up):
    accent = GOLD if up else (176, 184, 200)
    line = (150, 110, 50) if up else (92, 98, 114)
    label = lambda key: plain(unicodedata.normalize("NFKC", str(data.get(key) or "")))
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    cx, cy, radius = 180, 160, 92
    halo = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(halo).ellipse((cx - 112, cy - 112, cx + 112, cy + 112), fill=(255, 122, 52, 150) if up else (120, 132, 160, 90))
    layer = Image.alpha_composite(layer, halo.filter(ImageFilter.GaussianBlur(22)))
    disc(layer, cx, cy, radius + 7, accent + (255,))
    disc(layer, cx, cy, radius + 3, (16, 11, 9, 255))
    avatar = picture(data.get("avatar"), radius * 2)
    name = label("name") or label("username") or "Un membru"
    if avatar:
        layer.alpha_composite(avatar, (cx - radius, cy - radius))
    else:
        disc(layer, cx, cy, radius, (58, 30, 20, 255) if up else (40, 44, 54, 255))
        ImageDraw.Draw(layer).text((cx, cy), name[:1].upper(), font=font("announce-font-serif.ttf", 92), fill=accent, anchor="mm")
    icon = picture(data.get("icon"), 56)
    if icon:
        disc(layer, cx + 68, cy + 68, 34, accent + (255,))
        disc(layer, cx + 68, cy + 68, 31, (16, 11, 9, 255))
        layer.alpha_composite(icon, (cx + 40, cy + 40))

    d = ImageDraw.Draw(layer)
    x, width = 322, W - 322 - 62
    kicker = " ".join("AVANSARE ÎN GRAD" if up else "SCHIMBARE DE GRAD")
    small = font("announce-font-sans.ttf", 17)
    d.text((x, 76), kicker, font=small, fill=(226, 180, 103) if up else (160, 168, 186), anchor="lm")
    start = x + d.textlength(kicker, font=small) + 18
    d.line((start, 76, W - 62, 76), fill=line, width=2)

    title, big = fitted(d, name, "announce-font-serif.ttf", 66, 34, width)
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).text((x, 143), title, font=big, fill=(255, 107, 61, 170) if up else (90, 104, 140, 120), anchor="lm")
    layer = Image.alpha_composite(glow.filter(ImageFilter.GaussianBlur(10)), layer)
    d = ImageDraw.Draw(layer)
    d.text((x, 140), title, font=big, fill=accent, anchor="lm")

    # gradul vechi -> gradul nou
    y, gap, pad = 226, 66, 24
    room = (width - gap - pad * 4) / 2
    old, old_font = fitted(d, label("from") or "—", "announce-font-sans.ttf", 26, 18, room)
    new, new_font = fitted(d, label("to") or "Membru", "announce-font-sans.ttf", 26, 18, room)
    old_w = d.textlength(old, font=old_font) + pad * 2
    new_w = d.textlength(new, font=new_font) + pad * 2
    d.rounded_rectangle((x, y - 26, x + old_w, y + 26), radius=26, fill=(20, 15, 13, 230), outline=line, width=2)
    d.text((x + pad, y), old, font=old_font, fill=(176, 160, 142), anchor="lm")
    ax = x + old_w + 14
    d.line((ax, y, ax + 32, y), fill=accent, width=3)
    d.polygon([(ax + 38, y), (ax + 26, y - 8), (ax + 26, y + 8)], fill=accent)
    nx = x + old_w + gap
    d.rounded_rectangle((nx, y - 26, nx + new_w, y + 26), radius=26, fill=(196, 74, 32, 255) if up else (62, 68, 84, 255), outline=accent, width=2)
    d.text((nx + pad, y), new, font=new_font, fill=(255, 244, 226), anchor="lm")
    return layer


def render(data):
    base = background()
    kind = data.get("kind")
    if kind in ("promote", "demote"):
        if kind == "demote":
            # Coborârea e sobră: același fundal, dar aproape fără culoare.
            base = Image.blend(ImageOps.grayscale(base).convert("RGB"), base, 0.25)
        return animate(base, rank_layer(data, kind == "promote"), kind == "promote")
    title = plain(str(data.get("title") or "")) or "Anunț"
    text = text_layer(title[:140], plain(str(data.get("kicker") or "Anunț"))[:60] or "Anunț")
    return animate(base, text)


def animate(base, text, warm=True):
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
            fd.ellipse((xx - r * 2.4, y - r * 2.4, xx + r * 2.4, y + r * 2.4), fill=((255, 120, 50) if warm else (120, 128, 150)) + (a // 4,))
            fd.ellipse((xx - r, y - r, xx + r, y + r), fill=((255, 210, 140) if warm else (170, 176, 190)) + (a if warm else a // 2,))
        frame = Image.alpha_composite(frame, fx.filter(ImageFilter.GaussianBlur(0.6)))
        frame = Image.alpha_composite(frame, text)
        frames.append(frame.convert("RGB"))
    pal = frames[0].quantize(colors=220, method=Image.Quantize.MEDIANCUT)
    return [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    sys.path.insert(0, str(Path(__file__).parent))
    import theme as skin
    skin.apply(sys.modules[__name__], data.get("theme"))
    out = render(data)
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=90, loop=0, disposal=1)


if __name__ == "__main__":
    main()
