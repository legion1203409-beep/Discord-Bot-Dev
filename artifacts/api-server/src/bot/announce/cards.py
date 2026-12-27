"""Cardurile animate ale botului, în stilul bannerului de anunț.

JSON pe stdin, GIF pe stdout. `kind` alege cardul:
  podium      {title, period, rows: [{name, value, avatar}]}  locul 1 la mijloc, cu coroană
  fazan       {word, note}                                    tăblița cu ultimele 2 litere aprinse
  fazan-win   {name, word, detail, avatar}                    cine a închis runda
  room        {name, owner, avatar, state, limit}             bannerul din camera vocală
  lfg         {game, details, here, total, avatars}           „Caut coechipieri”, cu locurile libere
  suggestion  {id, name, status, up, down, avatar}            ștampila apare când decide staff-ul
"""
import json
import math
import random
import sys
import unicodedata
from pathlib import Path

# Python pornește izolat (-I), deci folderul scriptului trebuie adăugat de noi.
sys.path.insert(0, str(Path(__file__).parent))

import render as base  # noqa: E402
from PIL import Image, ImageDraw, ImageFilter  # noqa: E402

W = base.W
SERIF, SANS = "announce-font-serif.ttf", "announce-font-sans.ttf"
GOLD, EMBER, DARK = base.GOLD, base.EMBER, (16, 11, 9, 255)
LINE, SOFT = (150, 110, 50), (226, 180, 103)
SILVER, BRONZE = (206, 212, 222), (214, 142, 88)
GREEN, RED = (104, 200, 122), (232, 92, 82)


def label(value, fallback=""):
    text = base.plain(unicodedata.normalize("NFKC", str(value or "")))
    return text or fallback


def blank():
    return Image.new("RGBA", (W, base.H), (0, 0, 0, 0))


def glow(layer, paint, blur):
    """Desenează cu `paint` pe un strat separat, îl încețoșează și îl pune dedesubt."""
    light = blank()
    paint(ImageDraw.Draw(light))
    return Image.alpha_composite(light.filter(ImageFilter.GaussianBlur(blur)), layer)


def kicker(d, text, y, color=SOFT):
    spaced = " ".join(text.upper())
    fnt = base.font(SANS, 17)
    half = d.textlength(spaced, font=fnt) / 2
    d.text((W / 2, y), spaced, font=fnt, fill=color, anchor="mm")
    for side in (-1, 1):
        d.line((W / 2 + side * (half + 18), y, W / 2 + side * (half + 88), y), fill=LINE, width=2)


def portrait(layer, cx, cy, radius, ring, encoded, name):
    base.disc(layer, cx, cy, radius + 6, tuple(ring) + (255,))
    base.disc(layer, cx, cy, radius + 3, DARK)
    avatar = base.picture(encoded, radius * 2)
    if avatar:
        layer.alpha_composite(avatar, (cx - radius, cy - radius))
    else:
        base.disc(layer, cx, cy, radius, (58, 30, 20, 255))
        ImageDraw.Draw(layer).text((cx, cy), name[:1].upper(), font=base.font(SERIF, int(radius * 0.95)), fill=ring, anchor="mm")


def crown(layer, cx, bottom, size):
    big = Image.new("RGBA", (size * 4, size * 3), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    w, h = size * 4, size * 3
    points = [(0.08, 0.82), (0.03, 0.26), (0.28, 0.52), (0.5, 0.08), (0.72, 0.52), (0.97, 0.26), (0.92, 0.82)]
    d.polygon([(x * w, y * h) for x, y in points], fill=GOLD)
    d.rectangle((0.08 * w, 0.84 * h, 0.92 * w, 0.97 * h), fill=(214, 160, 72))
    for x, y in ((0.04, 0.24), (0.5, 0.08), (0.96, 0.24)):
        r = 0.045 * w
        d.ellipse((x * w - r, y * h - r, x * w + r, y * h + r), fill=(255, 236, 190))
    d.ellipse((0.45 * w, 0.58 * h, 0.55 * w, 0.72 * h), fill=EMBER)
    small = big.resize((size, size * 3 // 4), Image.Resampling.LANCZOS)
    layer.alpha_composite(small, (cx - size // 2, bottom - size * 3 // 4))


def podium(data):
    base.H = 560
    rows = [row for row in data.get("rows") or [] if isinstance(row, dict)][:3]
    layer = blank()
    d = ImageDraw.Draw(layer)
    kicker(d, label(data.get("period"), "Clasament")[:44], 56)
    title, fnt = base.fitted(d, label(data.get("title"), "Clasament"), SERIF, 46, 30, W - 160)
    d.text((W / 2, 98), title, font=fnt, fill=GOLD, anchor="mm")
    floor = base.H - 34
    # Ordinea desenării: 2 și 3 pe lateral, 1 la mijloc, deasupra lor.
    for place, cx, height, radius, ring in ((1, 226, 122, 56, SILVER), (2, 814, 98, 52, BRONZE), (0, 520, 150, 72, GOLD)):
        row = rows[place] if place < len(rows) else None
        half, top = 146, floor - height
        d.rectangle((cx - half, top, cx + half, floor), fill=(30, 20, 15, 255) if place else (46, 28, 17, 255))
        d.rectangle((cx - half - 8, top, cx + half + 8, top + 10), fill=tuple(ring) + (255,))
        d.line((cx - half, top + 10, cx - half, floor), fill=LINE, width=2)
        d.line((cx + half, top + 10, cx + half, floor), fill=LINE, width=2)
        cy = top - radius - 14
        if not row:
            base.disc(layer, cx, cy, radius, (30, 21, 17, 255))
            d = ImageDraw.Draw(layer)
            d.text((cx, cy), "?", font=base.font(SERIF, radius), fill=(120, 96, 66), anchor="mm")
            d.text((cx, top + 40), "Loc liber", font=base.font(SANS, 22), fill=(150, 128, 100), anchor="mm")
            continue
        name = label(row.get("name"), "Un membru")
        if place == 0:
            layer = glow(layer, lambda g: g.ellipse((cx - 104, cy - 104, cx + 104, cy + 104), fill=(255, 122, 52, 170)), 26)
        portrait(layer, cx, cy, radius, ring, row.get("avatar"), name)
        if place == 0:
            crown(layer, cx, cy - radius + 6, 74)
        d = ImageDraw.Draw(layer)
        base.disc(layer, cx + int(radius * 0.74), cy + int(radius * 0.74), 19, tuple(ring) + (255,))
        d.text((cx + int(radius * 0.74), cy + int(radius * 0.74)), str(place + 1), font=base.font(SERIF, 23), fill=(28, 16, 10), anchor="mm")
        shown, name_font = base.fitted(d, name, SERIF, 32 if place == 0 else 27, 19, half * 2 - 26)
        d.text((cx, top + 40), shown, font=name_font, fill=ring, anchor="mm")
        value, value_font = base.fitted(d, label(row.get("value")), SANS, 23 if place == 0 else 20, 15, half * 2 - 26)
        d.text((cx, top + 72), value, font=value_font, fill=(236, 220, 196), anchor="mm")
    return base.animate(base.background(), layer)


def fazan(data):
    """Ultimele două litere pulsează; restul cuvântului stă liniștit."""
    base.H = 320
    word = label(data.get("word"), "FAZAN").upper()
    still = blank()
    d = ImageDraw.Draw(still)
    kicker(d, "Fazan", 62)
    size = 104
    while size > 44 and d.textlength(word, font=base.font(SERIF, size)) > W - 180:
        size -= 4
    fnt = base.font(SERIF, size)
    head, tail = word[:-2], word[-2:]
    head_w, tail_w = d.textlength(head, font=fnt), d.textlength(tail, font=fnt)
    x, y = (W - head_w - tail_w) / 2, 158
    d.text((x, y), head, font=fnt, fill=GOLD, anchor="lm")
    d.line((x + head_w, y + size * 0.58, x + head_w + tail_w, y + size * 0.58), fill=EMBER, width=4)
    note, small = base.fitted(d, label(data.get("note")), SANS, 25, 16, W - 160)
    d.text((W / 2, 256), note, font=small, fill=(236, 220, 196), anchor="mm")
    halo, letters = blank(), blank()
    ImageDraw.Draw(halo).text((x + head_w, y), tail, font=fnt, fill=EMBER + (255,), anchor="lm")
    halo = halo.filter(ImageFilter.GaussianBlur(16))
    ImageDraw.Draw(letters).text((x + head_w, y), tail, font=fnt, fill=(255, 150, 84), anchor="lm")

    def pulse(frame, t):
        light = halo.copy()
        light.putalpha(halo.getchannel("A").point(lambda a: int(a * (0.45 + 0.55 * (0.5 - 0.5 * math.cos(2 * math.pi * t))))))
        frame = Image.alpha_composite(frame, light)
        return Image.alpha_composite(Image.alpha_composite(frame, light), letters)

    return animated(base.background(), still, pulse)


def animated(ground, still, change):
    """Ca `render.animate`, dar cu o parte care se schimbă la fiecare cadru."""
    rnd = random.Random(11)
    embers = [(rnd.uniform(40, W - 40), rnd.uniform(0, 1), rnd.uniform(1.2, 3.2), rnd.choice((1, 1, 2)), rnd.uniform(0, 6.28)) for _ in range(46)]
    frames = []
    for n in range(base.FRAMES):
        t = n / base.FRAMES
        fx = blank()
        fd = ImageDraw.Draw(fx)
        for x, phase, r, speed, ph in embers:
            p = (phase + t * speed) % 1
            y, xx, a = base.H - 30 - p * (base.H - 40), x + math.sin(p * 6 + ph) * 12, int(255 * math.sin(p * math.pi))
            fd.ellipse((xx - r * 2.4, y - r * 2.4, xx + r * 2.4, y + r * 2.4), fill=(255, 120, 50, a // 4))
            fd.ellipse((xx - r, y - r, xx + r, y + r), fill=(255, 210, 140, a))
        frame = Image.alpha_composite(ground.convert("RGBA"), fx.filter(ImageFilter.GaussianBlur(0.6)))
        frames.append(change(Image.alpha_composite(frame, still), t).convert("RGB"))
    palette = frames[base.FRAMES // 2].quantize(colors=220, method=Image.Quantize.MEDIANCUT)
    return [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]


def fazan_win(data):
    base.H = 320
    name = label(data.get("name"), "Un membru")
    layer = glow(blank(), lambda g: g.ellipse((66, 58, 294, 286), fill=(255, 122, 52, 160)), 22)
    portrait(layer, 180, 172, 84, GOLD, data.get("avatar"), name)
    crown(layer, 180, 98, 78)
    d = ImageDraw.Draw(layer)
    x, width = 322, W - 322 - 62
    small, tag = base.font(SANS, 17), " ".join("FAZAN! A ÎNCHIS RUNDA")
    d.text((x, 76), tag, font=small, fill=SOFT, anchor="lm")
    d.line((x + d.textlength(tag, font=small) + 18, 76, W - 62, 76), fill=LINE, width=2)
    title, big = base.fitted(d, name, SERIF, 62, 32, width)
    layer = glow(layer, lambda g: g.text((x, 141), title, font=big, fill=(255, 107, 61, 170), anchor="lm"), 10)
    d = ImageDraw.Draw(layer)
    d.text((x, 138), title, font=big, fill=GOLD, anchor="lm")
    word, fnt = base.fitted(d, label(data.get("word")).upper(), SERIF, 30, 18, width - 60)
    w = d.textlength(word, font=fnt)
    d.rounded_rectangle((x, 188, x + w + 48, 236), radius=24, fill=(196, 74, 32, 255), outline=GOLD, width=2)
    d.text((x + 24, 211), word, font=fnt, fill=(255, 244, 226), anchor="lm")
    detail, fnt = base.fitted(d, label(data.get("detail")), SANS, 21, 15, width)
    d.text((x, 264), detail, font=fnt, fill=(214, 196, 170), anchor="lm")
    return base.animate(base.background(), layer)


def lock(layer, cx, cy, size, color, closed):
    """Lacăt desenat, fiindcă fontul nu are emoji."""
    s = size * 4
    big = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    lift = 0 if closed else -0.13 * s
    d.arc((0.27 * s, 0.1 * s + lift, 0.73 * s, 0.62 * s + lift), 180, 360, fill=color, width=int(0.09 * s))
    d.rectangle((0.27 * s, 0.34 * s + lift, 0.36 * s, 0.52 * s), fill=color)
    if closed:
        d.rectangle((0.64 * s, 0.34 * s, 0.73 * s, 0.52 * s), fill=color)
    d.rounded_rectangle((0.17 * s, 0.46 * s, 0.83 * s, 0.93 * s), radius=int(0.09 * s), fill=color)
    d.ellipse((0.43 * s, 0.6 * s, 0.57 * s, 0.74 * s), fill=DARK)
    layer.alpha_composite(big.resize((size, size), Image.Resampling.LANCZOS), (int(cx - size / 2), int(cy - size / 2)))


ROOM_STATES = {
    "open": ("Deschisă pentru toți", GREEN),
    "locked": ("Încuiată: doar invitații", (244, 178, 84)),
    "hidden": ("Ascunsă: doar invitații o văd", (170, 160, 210)),
}


def room(data):
    base.H = 320
    state, color = ROOM_STATES.get(data.get("state"), ROOM_STATES["open"])
    owner = label(data.get("owner"), "Un membru")
    layer = glow(blank(), lambda g: g.ellipse((76, 56, 284, 264), fill=(255, 122, 52, 140)), 22)
    portrait(layer, 180, 160, 84, GOLD, data.get("avatar"), owner)
    d = ImageDraw.Draw(layer)
    x, right = 322, W - 62
    small, tag = base.font(SANS, 17), " ".join("CAMERA TA")
    d.text((x, 76), tag, font=small, fill=SOFT, anchor="lm")
    d.line((x + d.textlength(tag, font=small) + 18, 76, right, 76), fill=LINE, width=2)
    title, big = base.fitted(d, label(data.get("name"), "Cameră"), SERIF, 56, 28, right - x)
    layer = glow(layer, lambda g: g.text((x, 141), title, font=big, fill=(255, 107, 61, 150), anchor="lm"), 10)
    d = ImageDraw.Draw(layer)
    d.text((x, 138), title, font=big, fill=GOLD, anchor="lm")
    fnt = base.font(SANS, 22)
    w = d.textlength(state, font=fnt) + 78
    d.rounded_rectangle((x, 186, x + w, 234), radius=24, fill=(24, 17, 14, 255), outline=color, width=2)
    lock(layer, x + 32, 208, 30, color + (255,), data.get("state") in ("locked", "hidden"))
    d = ImageDraw.Draw(layer)
    d.text((x + 56, 210), state, font=fnt, fill=color, anchor="lm")
    limit = int(data.get("limit") or 0)
    line, fnt = base.fitted(d, f"Stăpân: {owner}  ·  {f'cel mult {limit}' if limit else 'fără limită'}", SANS, 20, 15, right - x)
    d.text((x, 264), line, font=fnt, fill=(214, 196, 170), anchor="lm")
    return base.animate(base.background(), layer)


def lfg(data):
    base.H = 360
    total = max(1, min(99, int(data.get("total") or 1)))
    here = max(0, min(total, int(data.get("here") or 0)))
    faces = [face for face in data.get("faces") or [] if isinstance(face, dict)][:here]
    layer = blank()
    d = ImageDraw.Draw(layer)
    kicker(d, "Caut coechipieri", 56)
    title, big = base.fitted(d, label(data.get("game"), "Joc"), SERIF, 70, 32, W - 160)
    layer = glow(layer, lambda g: g.text((W / 2, 119), title, font=big, fill=(255, 107, 61, 170), anchor="mm"), 12)
    d = ImageDraw.Draw(layer)
    d.text((W / 2, 116), title, font=big, fill=GOLD, anchor="mm")
    note = label(data.get("details"))
    if note:
        note, fnt = base.fitted(d, note, SANS, 21, 16, W - 200)
        d.text((W / 2, 168), note, font=fnt, fill=(214, 196, 170), anchor="mm")
    # Un loc = un cerc; peste 8 locuri, ultimul spune câte mai sunt.
    shown = min(total, 8)
    radius, step = 38, 100
    left = W / 2 - (shown - 1) * step / 2
    for spot in range(shown):
        cx, cy = int(left + spot * step), 234
        if total > shown and spot == shown - 1:
            base.disc(layer, cx, cy, radius, (38, 26, 20, 255))
            ImageDraw.Draw(layer).text((cx, cy), f"+{total - shown + 1}", font=base.font(SANS, 24), fill=SOFT, anchor="mm")
        elif spot < here:
            face = faces[spot] if spot < len(faces) else {}
            portrait(layer, cx, cy, radius, GOLD, face.get("avatar"), label(face.get("name"), "?"))
        else:
            base.disc(layer, cx, cy, radius + 6, LINE + (255,))
            base.disc(layer, cx, cy, radius + 4, (22, 16, 13, 255))
            ImageDraw.Draw(layer).text((cx, cy), "+", font=base.font(SANS, 38), fill=(150, 118, 76), anchor="mm")
    missing = total - here
    text = "Echipa e completă" if not missing else "Mai lipsește 1" if missing == 1 else f"Mai lipsesc {missing}"
    ImageDraw.Draw(layer).text((W / 2, 310), text, font=base.font(SANS, 25), fill=(255, 176, 112), anchor="mm")
    return base.animate(base.background(), layer)


def suggestion(data):
    base.H = 320
    status = data.get("status")
    name = label(data.get("name"), "Un membru")
    up, down = max(0, int(data.get("up") or 0)), max(0, int(data.get("down") or 0))
    layer = glow(blank(), lambda g: g.ellipse((76, 56, 284, 264), fill=(255, 122, 52, 130)), 22)
    portrait(layer, 180, 160, 84, GOLD, data.get("avatar"), name)
    d = ImageDraw.Draw(layer)
    x, right = 322, W - 62
    closed = status in ("accepted", "rejected")
    room = right - x - (250 if closed else 0)
    small, tag = base.font(SANS, 17), " ".join(f"SUGESTIA #{int(data.get('id') or 0)}")
    d.text((x, 76), tag, font=small, fill=SOFT, anchor="lm")
    d.line((x + d.textlength(tag, font=small) + 18, 76, x + room, 76), fill=LINE, width=2)
    title, big = base.fitted(d, name, SERIF, 58, 28, room)
    d.text((x, 138), title, font=big, fill=GOLD, anchor="lm")
    if closed:
        total = up + down
        d.rounded_rectangle((x, 196, right, 222), radius=13, fill=(38, 28, 23, 255))
        if total:
            # Bara e tăiată din aceeași formă rotunjită, ca marginile să rămână curate.
            bar, mask = blank(), Image.new("L", (W, base.H), 0)
            ImageDraw.Draw(mask).rounded_rectangle((x, 196, right, 222), radius=13, fill=255)
            split = x + (right - x) * up / total
            b = ImageDraw.Draw(bar)
            b.rectangle((x, 196, split, 222), fill=GREEN)
            b.rectangle((split, 196, right, 222), fill=RED)
            layer.paste(bar, (0, 0), mask)
            d = ImageDraw.Draw(layer)
        words = base.font(SANS, 21)
        d.text((x, 250), f"{up} pentru", font=words, fill=GREEN, anchor="lm")
        d.text((right, 250), f"{down} împotrivă", font=words, fill=RED, anchor="rm")
        stamp(layer, "ACCEPTATĂ" if status == "accepted" else "RESPINSĂ", GREEN if status == "accepted" else RED, right - 112, 112)
    else:
        d.text((x, 208), "O idee nouă pentru regat", font=base.font(SANS, 27), fill=(236, 220, 196), anchor="lm")
        d.text((x, 246), "Votează mai jos: pentru sau împotrivă", font=base.font(SANS, 20), fill=(190, 168, 138), anchor="lm")
    return base.animate(base.background(), layer)


def stamp(layer, text, color, cx, cy):
    """Ștampilă înclinată, cu margine dublă și cerneală neuniformă."""
    fnt = base.font(SERIF, 64)
    probe = ImageDraw.Draw(Image.new("L", (1, 1)))
    w, h = int(probe.textlength(text, font=fnt)) + 72, 124
    ink = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(ink)
    d.rounded_rectangle((4, 4, w - 5, h - 5), radius=18, outline=255, width=8)
    d.rounded_rectangle((18, 18, w - 19, h - 19), radius=10, outline=255, width=3)
    d.text((w / 2, h / 2), text, font=fnt, fill=255, anchor="mm")
    rnd = random.Random(text)
    for _ in range(420):
        px, py, r = rnd.randrange(w), rnd.randrange(h), rnd.choice((1, 1, 2))
        d.ellipse((px - r, py - r, px + r, py + r), fill=70)
    shape = Image.new("RGBA", (w, h), tuple(color) + (0,))
    shape.putalpha(ink)
    shape = shape.resize((w * 232 // w, h * 232 // w), Image.Resampling.LANCZOS).rotate(11, expand=True, resample=Image.Resampling.BICUBIC)
    layer.alpha_composite(shape, (cx - shape.width // 2, cy - shape.height // 2))


KINDS = {"podium": podium, "fazan": fazan, "fazan-win": fazan_win, "suggestion": suggestion, "room": room, "lfg": lfg}


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    out = KINDS[data.get("kind")](data)
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=90, loop=0, disposal=1)


if __name__ == "__main__":
    main()
