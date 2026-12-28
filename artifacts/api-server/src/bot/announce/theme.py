"""Tema serverului peste toate pozele.

Pozele folosesc un set fix de culori ale regatului (auriu, jar, maro închis).
`apply` le schimbă din mers pe acelea, la desenare, și înlocuiește fundalul și
scânteile. Culorile cu înțeles (verde = pornit, roșu = ban, roz = boost,
felurile de tichete) nu sunt în tabel, deci rămân mereu aceleași.
"""
import math
import random

from PIL import Image, ImageDraw, ImageFilter

SCROLL = {"paper": "#dec292", "ink": "#422210", "roll": "#e6b480", "seal": "#9e1e1a", "glow": "#a83c14", "sparks": "#ffb060", "motion": "embers"}

# Tema obișnuită a regatului (aceeași cu DEFAULT_THEME din card-theme.ts); SCROLL sunt culorile în care e scris desenul.
REALM = {"paper": "#e2caa2", "ink": "#3b1210", "roll": "#e6bb80", "seal": "#a01612", "glow": "#8f1511", "sparks": "#ff7d4d", "motion": "embers"}


# Tema pusă în procesul ăsta, pentru desenele care își fac singure cadrele.
ACTIVE = {"look": None, "table": {}}


def paint(color):
    """Culoarea temei pentru o culoare pusă direct pe imagine, fără ImageDraw."""
    return ACTIVE["table"].get(tuple(color), tuple(color))


def shade(color, factor):
    return tuple(max(0, min(255, int(c * factor))) for c in color)


def blend(a, b, k):
    """k = cât din `a`."""
    return tuple(int(x * k + y * (1 - k)) for x, y in zip(a, b))


def luminance(color):
    channel = [c / 255 / 12.92 if c <= 10 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in color]
    return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2]


def contrast(a, b):
    high, low = sorted((luminance(a), luminance(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def rgb(text):
    return tuple(int(str(text)[k:k + 2], 16) for k in (1, 3, 5))


def bright(color, wanted):
    """Aceeași culoare, luminată până se citește pe fundalul închis."""
    for step in range(21):
        out = blend((255, 255, 255), color, step / 20)
        if luminance(out) >= wanted:
            return out
    return (255, 255, 255)


def is_default(theme):
    return all(str(theme.get(key, SCROLL[key])).lower() == SCROLL[key] for key in SCROLL)


def ground(width, height, look):
    base = Image.new("RGB", (width, height), shade(look["glow"], 0.07))
    light = Image.new("RGB", (width, height), (0, 0, 0))
    g = ImageDraw.Draw(light)
    g.ellipse((-200, height * 0.35, 520, height * 1.7), fill=shade(look["glow"], 0.7))
    g.ellipse((640, -height * 0.7, 1300, height * 0.75), fill=shade(look["glow"], 0.42))
    g.ellipse((300, height * 0.6, 900, height * 1.6), fill=shade(look["glow"], 0.85))
    base = Image.blend(base, light.filter(ImageFilter.GaussianBlur(90)), 0.8)
    d = ImageDraw.Draw(base)
    d.rectangle((14, 14, width - 15, height - 15), outline=shade(look["roll"], 0.55), width=2)
    d.rectangle((22, 22, width - 23, height - 23), outline=shade(look["roll"], 0.3), width=1)
    return base


def drift(back, layer, look, count, change=None):
    """Scântei care urcă, fulgi care cad sau stele care clipesc, în jurul desenului."""
    width, height = back.size
    rnd = random.Random(11)
    motion, spark = look["motion"], look["sparks"]
    bits = [(rnd.uniform(20, width - 20), rnd.uniform(0, 1), rnd.uniform(1.2, 3.4), rnd.choice((1, 1, 2)), rnd.uniform(0, 6.28), rnd.uniform(12, height - 12)) for _ in range(64)]
    frames = []
    for n in range(count):
        t = n / count
        behind, front = Image.new("RGBA", back.size, (0, 0, 0, 0)), Image.new("RGBA", back.size, (0, 0, 0, 0))
        for k, (x, phase, r, speed, ph, still_y) in enumerate(bits):
            if motion == "none":
                break
            p = (phase + t * speed) % 1
            if motion == "stars":
                xx, y, a = x, still_y, int(255 * (0.5 + 0.5 * math.sin((t * speed + phase) * 6.28)))
            else:
                y = 10 + p * (height - 20) if motion == "snow" else height - 20 - p * (height - 30)
                xx, a = x + math.sin(p * 6.28 + ph) * 12, int(255 * math.sin(p * math.pi))
            # Fulgii trec și prin fața desenului; restul rămân în spate.
            fd = ImageDraw.Draw(front if motion == "snow" and k % 3 == 0 else behind)
            fd.ellipse((xx - r * 2.4, y - r * 2.4, xx + r * 2.4, y + r * 2.4), fill=spark + (a // 4,))
            fd.ellipse((xx - r, y - r, xx + r, y + r), fill=shade(spark, 1.25) + (a,))
        frame = Image.alpha_composite(back.convert("RGBA"), behind.filter(ImageFilter.GaussianBlur(0.6)))
        frame = Image.alpha_composite(frame, layer)
        if change:
            frame = change(frame, t)
        frames.append(Image.alpha_composite(frame, front).convert("RGB"))
    palette = frames[count // 2].quantize(colors=250, method=Image.Quantize.MEDIANCUT)
    return [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]


def recolor(theme):
    """Culoarea regatului -> culoarea temei."""
    look = {key: rgb(theme.get(key, SCROLL[key])) for key in SCROLL if key != "motion"}
    look["motion"] = theme.get("motion", "embers")
    accent = bright(look["roll"], 0.42)
    halo = bright(look["glow"], 0.12)
    hot = bright(look["seal"], 0.2)
    button = look["seal"] if luminance(look["seal"]) < 0.3 else shade(look["seal"], 0.55)
    table = {
        (243, 208, 142): accent, (190, 140, 60): shade(accent, 0.75), (214, 160, 72): shade(accent, 0.85), (255, 236, 190): blend((255, 255, 255), accent, 0.5),
        (226, 180, 103): shade(accent, 0.9), (150, 110, 50): shade(accent, 0.55), (120, 88, 40): shade(accent, 0.45), (70, 52, 26): shade(accent, 0.28),
        (255, 107, 61): hot, (255, 150, 84): bright(look["seal"], 0.38), (255, 176, 112): bright(look["seal"], 0.45), (255, 122, 52): halo, (196, 74, 32): button,
        (255, 120, 50): look["sparks"], (255, 210, 140): shade(look["sparks"], 1.2),
        (255, 214, 130): accent, (150, 62, 24): shade(look["glow"], 0.85), (128, 52, 22): shade(look["glow"], 0.75),
        (120, 96, 66): shade(accent, 0.5), (150, 128, 100): shade(accent, 0.62), (150, 118, 76): shade(accent, 0.62), (142, 116, 80): shade(accent, 0.55),
    }
    # Textele crem și suprafețele maro își păstrează luminozitatea și iau nuanța temei.
    for cream in ((255, 244, 226), (255, 246, 230), (255, 240, 214), (236, 220, 196), (224, 208, 186), (222, 206, 184), (214, 196, 170), (200, 182, 158), (190, 168, 138), (186, 168, 146), (176, 160, 142)):
        grey = sum(cream) // 3
        table[cream] = blend((grey, grey, grey), shade(accent, grey / 225), 0.72)
    for brown in ((58, 30, 20), (46, 28, 17), (46, 35, 28), (38, 28, 23), (38, 26, 20), (30, 21, 17), (30, 20, 15), (24, 17, 14), (22, 16, 13), (20, 15, 13), (20, 14, 12), (16, 11, 9)):
        level = max(brown)
        table[brown] = blend((level * 3 // 5,) * 3, shade(look["glow"], level / 200), 0.45)
    return look, table


def apply(module, theme):
    """Pune tema peste modulul `render` și peste tot ce se desenează cu PIL în procesul ăsta."""
    theme = theme or REALM
    if is_default(theme):
        return
    look, table = recolor(theme)
    ACTIVE.update(look=look, table=table)
    swap = lambda color: table.get(tuple(color[:3]), tuple(color[:3])) + tuple(color[3:]) if isinstance(color, tuple) and len(color) in (3, 4) else color
    original = ImageDraw.ImageDraw._getink
    ImageDraw.ImageDraw._getink = lambda self, ink, fill=None: original(self, swap(ink), swap(fill))
    disc, animate = module.disc, module.animate
    module.disc = lambda layer, cx, cy, radius, fill: disc(layer, cx, cy, radius, swap(fill))
    module.background = lambda: ground(module.W, module.H, look)
    # Cardurile sobre (plecare, coborâre, mute) rămân fără culoare.
    module.animate = lambda base, text, warm=True: drift(base, text, look, module.FRAMES) if warm else animate(base, text, False)
