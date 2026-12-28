"""Cardurile animate ale botului, în stilul bannerului de anunț.

JSON pe stdin, GIF pe stdout. `kind` alege cardul:
  podium      {title, period, rows: [{name, value, avatar}]}  locul 1 la mijloc, cu coroană
  fazan       {word, note}                                    tăblița cu ultimele 2 litere aprinse
  fazan-win   {name, word, detail, avatar}                    cine a închis runda
  room        {name, owner, avatar, state, limit}             bannerul din camera vocală
  lfg         {game, details, here, total, avatars}           „Caut coechipieri”, cu locurile libere
  welcome     {name, avatar, number, server, inviter}         cine a intrat; inviter e fraza întreagă
  leave       {name, avatar, stayed}                          cine a plecat, aproape fără culoare
  boost       {name, avatar, count, tier, next, look}         poarta se deschide pentru cine a dat boost (gate.py)
  boosters    {people: [{name, avatar}], more, look}          la fel, cu toți cei care dau boost acum
  sanction    {type, name, avatar, server, duration}          mesajul privat la avertisment, mute, kick, ban
  ticket      {id, type, label, name, avatar}                 biletul de la deschiderea tichetului
  ticket-done {id, type, label, name, avatar, duration, stars} cine a ajutat și cât a durat
  ticket-verdict {id, type, label, name, avatar, verdict}     formular complet sau hotărârea staff-ului
  ticket-panel {type, title, note}                            bannerul panoului cu butonul de deschis tichete
  (rulebook și penalties primesc și `theme`: paper, ink, roll, seal, glow, sparks, motion)
  penalties   {steps: [{when, action, name, detail}]}        pergamentul cu ce primești la fiecare abatere
  rulebook    {number, title, note}                          pergament: coperta (fără număr) sau un capitol
  treasure    {hint, clear, xp, bricks}                       comoara de pe hartă; clear = al doilea indiciu
  treasure-found {name, avatar, xp, bricks}                   cine a găsit-o
  home        {name, avatar, level, step}                     membrul și-a deblocat casa de pe hartă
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

import gate  # noqa: E402
import render as base  # noqa: E402
import theme as skin  # noqa: E402
from theme import ACTIVE, luminance, shade  # noqa: E402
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
    if ACTIVE["look"]:
        return skin.drift(ground, still, ACTIVE["look"], base.FRAMES, change)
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


def member_card(data, tag, ring, halo, ink):
    """Poza mare în stânga, eticheta și numele în dreapta; întoarce locul rămas sub nume."""
    name = label(data.get("name"), "Un membru")
    layer = glow(blank(), lambda g: g.ellipse((62, 46, 322, 306), fill=halo), 28)
    portrait(layer, 192, 176, 104, ring, data.get("avatar"), name)
    d = ImageDraw.Draw(layer)
    x, right = 352, W - 62
    text, small = base.fitted(d, " ".join(tag.upper()), SANS, 18, 13, right - x)
    d.text((x, 86), text, font=small, fill=ink, anchor="lm")
    end = x + d.textlength(text, font=small) + 18
    if end < right - 20:
        d.line((end, 86, right, 86), fill=tuple(c * 2 // 3 for c in ink), width=2)
    title, big = base.fitted(d, name, SERIF, 72, 32, right - x)
    layer = glow(layer, lambda g: g.text((x, 157), title, font=big, fill=halo, anchor="lm"), 12)
    ImageDraw.Draw(layer).text((x, 154), title, font=big, fill=ring, anchor="lm")
    return layer, x, right


def pill(layer, x, y, text, fill, outline, ink, room, size=26):
    d = ImageDraw.Draw(layer)
    text, fnt = base.fitted(d, text, SANS, size, 16, room - 52)
    d.rounded_rectangle((x, y - 27, x + d.textlength(text, font=fnt) + 52, y + 27), radius=27, fill=fill, outline=outline, width=2)
    d.text((x + 26, y), text, font=fnt, fill=ink, anchor="lm")


def welcome(data):
    base.H = 360
    server = label(data.get("server"), "server")
    layer, x, right = member_card(data, f"Bine ai venit pe {server}", GOLD, (255, 122, 52, 175), SOFT)
    number = f"{max(0, int(data.get('number') or 0)):,}".replace(",", ".")
    pill(layer, x, 234, f"Membrul nr. {number}", (196, 74, 32, 255), GOLD, (255, 244, 226), right - x)
    inviter = label(data.get("inviter"))
    d = ImageDraw.Draw(layer)
    line, fnt = base.fitted(d, inviter or "Ne bucurăm că ești aici", SANS, 22, 15, right - x)
    d.text((x, 292), line, font=fnt, fill=(214, 196, 170), anchor="lm")
    return base.animate(base.background(), layer)


def leave(data):
    base.H = 320
    silver = (184, 190, 204)
    layer, x, right = member_card(data, "A plecat de pe server", silver, (110, 122, 150, 110), (150, 158, 176))
    d = ImageDraw.Draw(layer)
    stayed = label(data.get("stayed"))
    line, fnt = base.fitted(d, f"A stat cu noi {stayed}" if stayed else "Drum bun!", SANS, 27, 16, right - x)
    d.text((x, 226), line, font=fnt, fill=(206, 210, 220), anchor="lm")
    ground = base.background()
    ground = Image.blend(base.ImageOps.grayscale(ground).convert("RGB"), ground, 0.2)
    return base.animate(ground, layer, False)


SANCTIONS = {
    "warn": ("AVERTISMENT", (255, 196, 92), (120, 72, 10), "Ai grijă la regulile serverului"),
    "mute": ("MUTE", (140, 178, 240), (28, 46, 92), "Nu poți scrie și vorbi"),
    "kick": ("SCOS DE PE SERVER", (255, 150, 92), (120, 46, 12), "Poți reveni cu o invitație"),
    "ban": ("BANAT", (244, 106, 98), (110, 16, 20), "Nu mai poți intra pe server"),
}


def sanction_mark(layer, kind, cx, cy, color):
    """Semnul din colțul avatarului, desenat, fiindcă fontul nu are emoji."""
    base.disc(layer, cx, cy, 40, tuple(color) + (255,))
    base.disc(layer, cx, cy, 36, DARK)
    s = 240
    big = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    p = lambda *points: [(x * s, y * s) for x, y in points]
    if kind == "warn":
        d.polygon(p((0.5, 0.1), (0.95, 0.88), (0.05, 0.88)), fill=color)
        d.rounded_rectangle((0.45 * s, 0.36 * s, 0.55 * s, 0.62 * s), radius=8, fill=DARK)
        d.ellipse((0.44 * s, 0.68 * s, 0.56 * s, 0.8 * s), fill=DARK)
    elif kind == "mute":
        d.polygon(p((0.08, 0.36), (0.28, 0.36), (0.52, 0.14), (0.52, 0.86), (0.28, 0.64), (0.08, 0.64)), fill=color)
        d.line(p((0.64, 0.36), (0.92, 0.64)), fill=color, width=22)
        d.line(p((0.92, 0.36), (0.64, 0.64)), fill=color, width=22)
    elif kind == "kick":
        d.rounded_rectangle((0.1 * s, 0.1 * s, 0.56 * s, 0.9 * s), radius=14, outline=color, width=20)
        d.line(p((0.34, 0.5), (0.82, 0.5)), fill=color, width=22)
        d.polygon(p((0.74, 0.3), (0.98, 0.5), (0.74, 0.7)), fill=color)
    else:
        d.ellipse((0.08 * s, 0.08 * s, 0.92 * s, 0.92 * s), outline=color, width=26)
        d.line(p((0.22, 0.22), (0.78, 0.78)), fill=color, width=26)
    size = 44
    layer.alpha_composite(big.resize((size, size), Image.Resampling.LANCZOS), (cx - size // 2, cy - size // 2))


def sanction(data):
    base.H = 360
    kind = data.get("type") if data.get("type") in SANCTIONS else "warn"
    title, color, halo, note = SANCTIONS[kind]
    name = label(data.get("name"), "Un membru")
    layer = glow(blank(), lambda g: g.ellipse((62, 46, 322, 306), fill=halo + (235,)), 28)
    portrait(layer, 192, 176, 104, color, data.get("avatar"), name)
    sanction_mark(layer, kind, 270, 252, color)
    d = ImageDraw.Draw(layer)
    x, right = 352, W - 62
    text, small = base.fitted(d, " ".join(label(data.get("server"), "Server").upper()), SANS, 17, 12, right - x)
    d.text((x, 86), text, font=small, fill=tuple((c + 170) // 2 for c in color), anchor="lm")
    end = x + d.textlength(text, font=small) + 18
    if end < right - 20:
        d.line((end, 86, right, 86), fill=tuple(c // 2 for c in color), width=2)
    title, big = base.fitted(d, title, SERIF, 66, 32, right - x)
    layer = glow(layer, lambda g: g.text((x, 157), title, font=big, fill=halo + (255,), anchor="lm"), 12)
    d = ImageDraw.Draw(layer)
    d.text((x, 154), title, font=big, fill=color, anchor="lm")
    duration = label(data.get("duration"))
    y = 232
    if duration:
        pill(layer, x, y, f"Durează {duration}", halo + (255,), color, (255, 248, 238), right - x)
        d = ImageDraw.Draw(layer)
        y = 290
    line, fnt = base.fitted(d, f"{name}  ·  {note}", SANS, 22, 15, right - x)
    d.text((x, y), line, font=fnt, fill=(222, 212, 200), anchor="lm")
    ground = Image.blend(base.ImageOps.grayscale(base.background()).convert("RGB"), Image.new("RGB", (W, base.H), tuple(c // 3 for c in halo)), 0.55)
    return base.animate(ground, layer, kind != "mute")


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


def stamp(layer, text, color, cx, cy, size=232):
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
    shape = shape.resize((size, h * size // w), Image.Resampling.LANCZOS).rotate(11, expand=True, resample=Image.Resampling.BICUBIC)
    layer.alpha_composite(shape, (cx - shape.width // 2, cy - shape.height // 2))


TICKETS = {
    "staff": ((255, 214, 130), (150, 62, 24)),
    "partnership": ((140, 196, 255), (26, 64, 128)),
    "help_report": ((140, 224, 160), (22, 94, 58)),
    "appeal": ((204, 168, 255), (78, 40, 128)),
}


def star(d, cx, cy, radius, **paint):
    d.polygon([(cx + math.sin(k * math.pi / 5) * radius * (0.45 if k % 2 else 1), cy - math.cos(k * math.pi / 5) * radius * (0.45 if k % 2 else 1)) for k in range(10)], **paint)


def ticket_card(data, tag, halo, color):
    """Un bilet adevărat: cotorul din dreapta se rupe pe linia punctată."""
    halo, color = skin.paint(halo), skin.paint(color)
    left, top, right, bottom, cut = 42, 40, W - 42, base.H - 40, W - 268
    s = 3
    mask = Image.new("L", (W * s, base.H * s), 0)
    m = ImageDraw.Draw(mask)
    m.rounded_rectangle((left * s, top * s, right * s, bottom * s), radius=24 * s, fill=255)
    for y in (top, bottom):
        m.ellipse(((cut - 20) * s, (y - 20) * s, (cut + 20) * s, (y + 20) * s), fill=0)
    mask = mask.resize((W, base.H), Image.Resampling.LANCZOS)
    rim = Image.composite(Image.new("L", mask.size, 0), mask, mask.filter(ImageFilter.MinFilter(5)))
    layer = blank()
    layer.paste(Image.new("RGBA", mask.size, skin.paint((20, 14, 12)) + (236,)), (0, 0), mask)
    stub = blank()
    ImageDraw.Draw(stub).rectangle((cut, top, right, bottom), fill=halo + (150,))
    layer = Image.alpha_composite(layer, Image.composite(stub, blank(), mask))
    layer.paste(Image.new("RGBA", mask.size, color + (255,)), (0, 0), rim)
    d = ImageDraw.Draw(layer)
    for y in range(top + 34, bottom - 26, 16):
        d.line((cut, y, cut, y + 8), fill=tuple(c * 3 // 4 for c in color), width=3)
    name = label(data.get("name"), "Un membru")
    portrait(layer, 158, base.H // 2, 76, color, data.get("avatar"), name)
    d = ImageDraw.Draw(layer)
    x, end = 270, cut - 34
    text, small = base.fitted(d, " ".join(tag.upper()), SANS, 17, 11, end - x)
    d.text((x, 88), text, font=small, fill=color, anchor="lm")
    return layer, d, name, x, end, (cut + right) // 2, right - cut - 40


def ticket(data):
    base.H = 320
    color, halo = TICKETS.get(data.get("type"), (GOLD, (128, 52, 22)))
    layer, d, name, x, end, middle, width = ticket_card(data, "Tichet deschis", halo, color)
    title, big = base.fitted(d, label(data.get("label"), "Tichet"), SERIF, 52, 21, end - x)
    d.text((x, 156), title, font=big, fill=(255, 240, 214), anchor="lm")
    line, fnt = base.fitted(d, f"Deschis de {name}", SANS, 25, 15, end - x)
    d.text((x, 220), line, font=fnt, fill=(224, 208, 186), anchor="lm")
    number = int(data.get("id") or 0)
    if number:
        d.text((middle, 112), "N R .", font=base.font(SANS, 18), fill=color, anchor="mm")
        text, fnt = base.fitted(d, str(number), SERIF, 84, 30, width)
        d.text((middle, 172), text, font=fnt, fill=(255, 246, 230), anchor="mm")
    else:
        text, fnt = base.fitted(d, "Tichet nou", SERIF, 36, 20, width)
        d.text((middle, 160), text, font=fnt, fill=(255, 246, 230), anchor="mm")
    return base.animate(base.background(), layer)


def ticket_done(data):
    base.H = 320
    color, halo = TICKETS.get(data.get("type"), (GOLD, (128, 52, 22)))
    number = int(data.get("id") or 0)
    layer, d, name, x, end, middle, width = ticket_card(data, f"Tichet închis #{number}" if number else "Tichet închis", halo, color)
    d.text((x, 124), "Te-a ajutat", font=base.font(SANS, 21), fill=(200, 182, 158), anchor="lm")
    title, big = base.fitted(d, name, SERIF, 50, 26, end - x)
    d.text((x, 166), title, font=big, fill=(255, 240, 214), anchor="lm")
    given = min(5, max(0, int(data.get("stars") or 0)))
    for k in range(5):
        if k < given:
            star(d, x + 20 + k * 46, 230, 20, fill=(255, 205, 92))
        else:
            star(d, x + 20 + k * 46, 230, 20, fill=(46, 35, 28), outline=(142, 116, 80))
    if given:
        d.text((x + 246, 232), f"{given} din 5", font=base.font(SANS, 22), fill=(255, 224, 150), anchor="lm")
    d.text((middle, 116), "A DURAT", font=base.font(SANS, 18), fill=color, anchor="mm")
    text, fnt = base.fitted(d, label(data.get("duration"), "–"), SERIF, 44, 22, width)
    d.text((middle, 164), text, font=fnt, fill=(255, 246, 230), anchor="mm")
    text, fnt = base.fitted(d, label(data.get("label"), "Tichet"), SANS, 18, 12, width)
    d.text((middle, 214), text, font=fnt, fill=(222, 206, 184), anchor="mm")
    return base.animate(base.background(), layer)


VERDICTS = {
    "complete": ("COMPLET", (255, 214, 130), "Formular complet", "Staff-ul se uită și revine aici"),
    "accepted": ("ACCEPTAT", GREEN, "Cerere acceptată", "Bravo! Staff-ul îți spune ce urmează"),
    "solved": ("REZOLVAT", GREEN, "Cerere rezolvată", "Mulțumim că ne-ai scris"),
    "rejected": ("RESPINS", RED, "Cerere respinsă", "Motivul e scris mai jos, dacă staff-ul a lăsat unul"),
}


def ticket_verdict(data):
    base.H = 320
    word, ink, tag, note = VERDICTS.get(data.get("verdict"), VERDICTS["complete"])
    color, halo = TICKETS.get(data.get("type"), (GOLD, (128, 52, 22)))
    if data.get("verdict") in ("accepted", "solved", "rejected"):
        color, halo = ink, tuple(c // 4 for c in ink)
    number = int(data.get("id") or 0)
    layer, d, name, x, end, middle, width = ticket_card(data, f"{tag} #{number}" if number else tag, halo, color)
    title, big = base.fitted(d, name, SERIF, 54, 26, end - x)
    d.text((x, 146), title, font=big, fill=(255, 240, 214), anchor="lm")
    line, fnt = base.fitted(d, label(data.get("label"), "Tichet"), SANS, 23, 15, end - x)
    d.text((x, 200), line, font=fnt, fill=(224, 208, 186), anchor="lm")
    line, fnt = base.fitted(d, note, SANS, 19, 13, end - x)
    d.text((x, 238), line, font=fnt, fill=(186, 168, 146), anchor="lm")
    stamp(layer, word, ink, middle, base.H // 2, 196)
    return base.animate(base.background(), layer)


def emblem(kind, color, size=190):
    """Semnul fiecărui fel de tichet, desenat, fiindcă fontul nu are emoji."""
    s = 760
    big = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    p = lambda *points: [(x * s, y * s) for x, y in points]
    thick = int(0.05 * s)
    if kind == "staff":
        shape = p((0.5, 0.06), (0.88, 0.19), (0.86, 0.55), (0.72, 0.8), (0.5, 0.95), (0.28, 0.8), (0.14, 0.55), (0.12, 0.19))
        d.polygon(shape, fill=color)
        inner = [((x - s / 2) * 0.8 + s / 2, (y - s / 2) * 0.8 + s / 2) for x, y in shape]
        d.polygon(inner, fill=DARK)
        star(d, 0.5 * s, 0.5 * s, 0.23 * s, fill=color)
    elif kind == "partnership":
        d.ellipse((0.06 * s, 0.24 * s, 0.6 * s, 0.78 * s), outline=color, width=thick * 3 // 2)
        d.ellipse((0.4 * s, 0.24 * s, 0.94 * s, 0.78 * s), outline=color, width=thick * 3 // 2)
    elif kind == "help_report":
        d.rounded_rectangle((0.08 * s, 0.14 * s, 0.92 * s, 0.7 * s), radius=int(0.14 * s), fill=color)
        d.polygon(p((0.24, 0.66), (0.5, 0.66), (0.26, 0.92)), fill=color)
        for k in (0.3, 0.5, 0.7):
            d.ellipse(((k - 0.055) * s, 0.365 * s, (k + 0.055) * s, 0.475 * s), fill=DARK)
    elif kind == "appeal":
        d.rectangle((0.475 * s, 0.14 * s, 0.525 * s, 0.86 * s), fill=color)
        d.rounded_rectangle((0.28 * s, 0.84 * s, 0.72 * s, 0.91 * s), radius=14, fill=color)
        d.rounded_rectangle((0.14 * s, 0.2 * s, 0.86 * s, 0.25 * s), radius=14, fill=color)
        d.ellipse((0.44 * s, 0.08 * s, 0.56 * s, 0.2 * s), fill=color)
        for cx in (0.2, 0.8):
            d.line(p((cx, 0.24), (cx - 0.15, 0.56)), fill=color, width=14)
            d.line(p((cx, 0.24), (cx + 0.15, 0.56)), fill=color, width=14)
            d.pieslice(((cx - 0.18) * s, 0.4 * s, (cx + 0.18) * s, 0.72 * s), 0, 180, fill=color)
    else:
        d.rounded_rectangle((0.04 * s, 0.26 * s, 0.96 * s, 0.76 * s), radius=50, fill=color)
        for y in (0.26, 0.76):
            d.ellipse((0.6 * s, (y - 0.055) * s, 0.71 * s, (y + 0.055) * s), fill=(0, 0, 0, 0))
        for k in range(5):
            d.rectangle((0.645 * s, (0.35 + k * 0.07) * s, 0.665 * s, (0.385 + k * 0.07) * s), fill=DARK)
        star(d, 0.32 * s, 0.51 * s, 0.13 * s, fill=DARK)
    return big.resize((size, size), Image.Resampling.LANCZOS)


def ticket_panel(data):
    base.H = 320
    kind = data.get("type")
    color, halo = TICKETS.get(kind, (GOLD, (128, 52, 22)))
    layer = glow(blank(), lambda g: g.ellipse((60, 36, 316, 292), fill=halo + (255,)), 34)
    layer.alpha_composite(emblem(kind, color + (255,)), (93, 66))
    d = ImageDraw.Draw(layer)
    x, right = 346, W - 62
    small, tag = base.font(SANS, 17), " ".join("DESCHIDE UN TICHET")
    d.text((x, 82), tag, font=small, fill=color, anchor="lm")
    d.line((x + d.textlength(tag, font=small) + 18, 82, right, 82), fill=tuple(c // 2 for c in color), width=2)
    title, big = base.fitted(d, label(data.get("title"), "Tichete"), SERIF, 62, 28, right - x)
    layer = glow(layer, lambda g: g.text((x, 159), title, font=big, fill=halo + (255,), anchor="lm"), 12)
    d = ImageDraw.Draw(layer)
    d.text((x, 156), title, font=big, fill=(255, 240, 214), anchor="lm")
    line, fnt = base.fitted(d, label(data.get("note")), SANS, 24, 15, right - x)
    d.text((x, 226), line, font=fnt, fill=(224, 208, 186), anchor="lm")
    return base.animate(base.background(), layer)


def theme(data):
    """Culorile pergamentului. Cerneala care nu s-ar citi pe hârtia aleasă e schimbată."""
    given = {**skin.SCROLL, **(data.get("theme") or skin.REALM)}
    look = {key: skin.rgb(given[key]) for key in skin.SCROLL if key != "motion"}
    look["motion"] = given["motion"]
    if skin.contrast(look["ink"], look["paper"]) < 5:
        look["ink"] = (36, 20, 12) if luminance(look["paper"]) > 0.2 else (250, 240, 222)
    look["faded"], look["line"] = skin.blend(look["ink"], look["paper"], 0.72), skin.blend(look["ink"], look["paper"], 0.45)
    return look


def themed(layer, look):
    return skin.drift(skin.ground(W, base.H, look), layer, look, base.FRAMES)


def parchment(left, top, right, bottom, look):
    """Pergament: hârtie pătată, margini rupte și arse, suluri la capete."""
    rnd = random.Random(7)
    s = 2
    w, h = W * s, base.H * s
    edge = []
    x = left
    while x < right:
        edge.append((x * s, (top + rnd.uniform(-3, 4)) * s))
        x += rnd.uniform(7, 16)
    edge.append((right * s, top * s))
    x = right
    while x > left:
        edge.append((x * s, (bottom + rnd.uniform(-4, 3)) * s))
        x -= rnd.uniform(7, 16)
    edge.append((left * s, bottom * s))
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).polygon(edge, fill=255)
    mask = mask.resize((W, base.H), Image.Resampling.LANCZOS)
    paper = Image.new("RGB", (W, base.H), look["paper"])
    stains = Image.new("L", (W, base.H), 0)
    sd = ImageDraw.Draw(stains)
    for _ in range(46):
        cx, cy, r = rnd.uniform(left, right), rnd.uniform(top, bottom), rnd.uniform(14, 70)
        sd.ellipse((cx - r, cy - r * 0.7, cx + r, cy + r * 0.7), fill=rnd.randrange(20, 80))
    paper = Image.composite(Image.new("RGB", paper.size, shade(look["paper"], 0.74)), paper, stains.filter(ImageFilter.GaussianBlur(16)))
    fibres = ImageDraw.Draw(paper)
    for _ in range(420):
        fx, fy, n = rnd.uniform(left, right), rnd.uniform(top, bottom), rnd.uniform(4, 26)
        fibres.line((fx, fy, fx + n, fy + rnd.uniform(-1.5, 1.5)), fill=rnd.choice((shade(look["paper"], 0.92), shade(look["paper"], 1.08), shade(look["paper"], 0.85))), width=1)
    # Marginile arse: cu cât mai aproape de tăietură, cu atât mai închis.
    inside = mask.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(13))
    paper = Image.composite(paper, Image.new("RGB", paper.size, shade(look["paper"], 0.36)), inside)
    layer = glow(blank(), lambda g: g.rectangle((left - 6, top + 4, right + 6, bottom + 14), fill=(0, 0, 0, 210)), 12)
    layer.paste(paper.convert("RGBA"), (0, 0), mask)
    d = ImageDraw.Draw(layer)
    for cx in (left, right):
        for n in range(-17, 18):
            light = 1 - abs(n + 5) / 24
            d.line((cx + n, top - 13, cx + n, bottom + 13), fill=shade(look["roll"], 0.52 + 0.6 * light) + (255,))
        for y0, y1 in ((top - 30, top - 13), (bottom + 13, bottom + 30)):
            d.rounded_rectangle((cx - 11, y0, cx + 11, y1), radius=6, fill=shade(look["roll"], 0.34) + (255,), outline=shade(look["roll"], 0.8), width=2)
    return layer


def wax_seal(layer, cx, cy, radius, text, look):
    """Sigiliu de ceară cu numărul capitolului; margine neregulată și luciu."""
    rnd = random.Random(3)
    s, size = 3, radius * 2 + 28
    big = Image.new("RGBA", (size * s, size * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    c = size * s / 2
    blob = []
    for k in range(40):
        a = k * math.pi / 20
        r = (radius + 5 + rnd.uniform(-4, 5)) * s
        blob.append((c + math.cos(a) * r, c + math.sin(a) * r))
    d.polygon(blob, fill=shade(look["seal"], 0.8) + (255,))
    r = (radius - 3) * s
    d.ellipse((c - r, c - r, c + r, c + r), fill=look["seal"] + (255,), outline=shade(look["seal"], 0.58), width=3 * s)
    r = (radius - 11) * s
    d.arc((c - r, c - r, c + r, c + r), 190, 290, fill=shade(look["seal"], 1.5), width=2 * s)
    shadow = blank()
    ImageDraw.Draw(shadow).ellipse((cx - radius - 2, cy - radius + 5, cx + radius + 6, cy + radius + 12), fill=(40, 18, 8, 150))
    layer.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(6)))
    layer.alpha_composite(big.resize((size, size), Image.Resampling.LANCZOS), (cx - size // 2, cy - size // 2))
    d = ImageDraw.Draw(layer)
    mark = (255, 226, 190) if luminance(look["seal"]) < 0.3 else (40, 24, 16)
    if text:
        text, fnt = base.fitted(d, text, SERIF, int(radius * 0.95), 18, radius * 1.45)
        d.text((cx + 1, cy + 2), text, font=fnt, fill=shade(look["seal"], 0.45), anchor="mm")
        d.text((cx, cy), text, font=fnt, fill=mark, anchor="mm")
    else:
        crown(layer, cx, cy + int(radius * 0.38), int(radius * 1.05))


def rulebook(data):
    look = theme(data)
    number = label(data.get("number"))
    ink, faded, lift = look["ink"], look["faded"], shade(look["paper"], 1.13 if luminance(look["paper"]) > 0.25 else 0.6)
    base.H = 260 if number else 340
    layer = parchment(58, 48, W - 58, base.H - 48, look)
    d = ImageDraw.Draw(layer)
    if number:
        wax_seal(layer, 176, base.H // 2, 56, number, look)
        d = ImageDraw.Draw(layer)
        x, right = 268, W - 112
        text = " ".join(f"CAPITOLUL {number}")
        d.text((x, 88), text, font=base.font(SANS, 17), fill=faded, anchor="lm")
        end = x + d.textlength(text, font=base.font(SANS, 17)) + 18
        d.line((end, 88, right, 88), fill=look["line"], width=2)
        title, big = base.fitted(d, label(data.get("title"), "Reguli"), SERIF, 66, 28, right - x)
        d.text((x + 1, 150), title, font=big, fill=lift, anchor="lm")
        d.text((x, 148), title, font=big, fill=ink, anchor="lm")
    else:
        wax_seal(layer, W // 2, 262, 40, "", look)
        d = ImageDraw.Draw(layer)
        title, big = base.fitted(d, label(data.get("title"), "Regulamentul"), SERIF, 92, 40, W - 240)
        d.text((W / 2 + 1, 134), title, font=big, fill=lift, anchor="mm")
        d.text((W / 2, 131), title, font=big, fill=ink, anchor="mm")
        text, small = base.fitted(d, " ".join(label(data.get("note"), "Server").upper()), SANS, 20, 12, W - 330)
        half = d.textlength(text, font=small) / 2
        d.text((W / 2, 198), text, font=small, fill=faded, anchor="mm")
        for side in (-1, 1):
            d.line((W / 2 + side * (half + 18), 198, W / 2 + side * (half + 78), 198), fill=look["line"], width=2)
    return themed(layer, look)


def penalties(data):
    look = theme(data)
    base.H = 420
    steps = (data.get("steps") or [])[:5]
    ink, faded, lift = look["ink"], look["faded"], shade(look["paper"], 1.13 if luminance(look["paper"]) > 0.25 else 0.6)
    layer = parchment(58, 48, W - 58, base.H - 48, look)
    d = ImageDraw.Draw(layer)
    d.text((W / 2 + 1, 104), "Ce primești dacă încalci regulile", font=base.font(SERIF, 40), fill=lift, anchor="mm")
    d.text((W / 2, 102), "Ce primești dacă încalci regulile", font=base.font(SERIF, 40), fill=ink, anchor="mm")
    room = (W - 2 * 104) / max(1, len(steps))
    spots = [104 + room * (k + 0.5) for k in range(len(steps))]
    for a, b in zip(spots, spots[1:]):
        # Drumul dintre trepte, cu săgeată.
        d.line((a + 56, 202, b - 66, 202), fill=look["line"], width=4)
        d.polygon(((b - 52, 202), (b - 68, 193), (b - 68, 211)), fill=look["line"])
    for cx, step in zip(spots, steps):
        kind = step.get("action") if step.get("action") in SANCTIONS else "warn"
        color = SANCTIONS[kind][1]
        shadow = blank()
        ImageDraw.Draw(shadow).ellipse((cx - 44, 166, cx + 48, 256), fill=(40, 18, 8, 150))
        layer.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(7)))
        sanction_mark(layer, kind, int(cx), 202, color)
        d = ImageDraw.Draw(layer)
        text, fnt = base.fitted(d, label(step.get("when")), SANS, 18, 11, room - 14)
        d.text((cx, 268), text, font=fnt, fill=faded, anchor="mm")
        text, fnt = base.fitted(d, label(step.get("name")), SERIF, 32, 17, room - 14)
        d.text((cx, 302), text, font=fnt, fill=(shade(color, 0.45) if kind != "warn" else (120, 72, 8)) if luminance(look["paper"]) > 0.25 else color, anchor="mm")
        if label(step.get("detail")):
            text, fnt = base.fitted(d, label(step.get("detail")), SANS, 19, 12, room - 14)
            d.text((cx, 336), text, font=fnt, fill=ink, anchor="mm")
    return themed(layer, look)


def chest(size=230, wide=False):
    """Cufărul întredeschis, cu lumină și monede. Lemnul și aurul lui nu se schimbă cu tema."""
    s = 760
    big = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    wood, dark, metal, bright = (138, 78, 44, 255), (92, 48, 28, 255), (240, 181, 58, 255), (255, 226, 138, 255)
    up = 110 if wide else 46
    # Capacul, apoi lumina dintre el și ladă
    d.pieslice((70, 150 - up, 690, 610 - up), 180, 360, fill=wood)
    d.rectangle((70, 372 - up, 690, 392 - up), fill=metal)
    for x in (150, 550):
        d.rectangle((x, 196 - up, x + 60, 380 - up), fill=metal)
    d.arc((70, 150 - up, 690, 610 - up), 180, 360, fill=metal, width=20)
    d.rectangle((92, 392 - up, 668, 420), fill=(255, 214, 110, 255))
    rnd = random.Random(5)
    for k in range(26 if wide else 14):
        x, r = 120 + k * (520 / (26 if wide else 14)), rnd.randint(26, 40)
        y = 408 - rnd.randint(0, up // 2 + 6)
        d.ellipse((x - r, y - r * 0.62, x + r, y + r * 0.62), fill=bright, outline=(198, 134, 32, 255), width=6)
    d.rounded_rectangle((60, 410, 700, 690), radius=22, fill=wood)
    for y in (500, 595):
        d.line((60, y, 700, y), fill=dark, width=7)
    for x in (150, 550):
        d.rectangle((x, 410, x + 60, 690), fill=metal)
    d.rectangle((60, 410, 700, 442), fill=metal)
    d.rounded_rectangle((322, 420, 438, 556), radius=18, fill=bright, outline=(198, 134, 32, 255), width=8)
    d.ellipse((360, 454, 400, 494), fill=dark)
    d.polygon([(372, 484), (388, 484), (396, 530), (364, 530)], fill=dark)
    return big.resize((size, size), Image.Resampling.LANCZOS)


def cottage(step, size=236):
    """Casa de pe hartă, la prima ei treaptă: cort pentru `cort`, altfel căsuță."""
    s = 760
    big = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    roof, shade_, wall, dark, lit = (163, 32, 28, 255), (112, 20, 20, 255), (216, 196, 174, 255), (42, 24, 26, 255), (255, 178, 82, 255)
    d.ellipse((30, 610, 730, 720), fill=(238, 232, 226, 60))
    if step == "cort":
        d.polygon([(380, 110), (690, 660), (70, 660)], fill=roof)
        d.polygon([(380, 110), (690, 660), (520, 660)], fill=shade_)
        d.polygon([(380, 300), (490, 660), (270, 660)], fill=dark)
        d.polygon([(380, 380), (440, 660), (320, 660)], fill=lit)
        d.line((380, 40, 380, 130), fill=(201, 176, 141, 255), width=14)
        d.polygon([(386, 44), (500, 76), (386, 112)], fill=(240, 181, 58, 255))
    else:
        d.rectangle((150, 360, 610, 660), fill=wall)
        d.polygon([(380, 90), (700, 380), (60, 380)], fill=roof)
        d.rectangle((330, 480, 430, 660), fill=dark)
        for x in (190, 480):
            d.rectangle((x, 440, x + 90, 540), fill=lit)
    return big.resize((size, size), Image.Resampling.LANCZOS)


def heading(layer, tag, x, y, right):
    d = ImageDraw.Draw(layer)
    small, text = base.font(SANS, 17), " ".join(tag.upper())
    d.text((x, y), text, font=small, fill=SOFT, anchor="lm")
    d.line((x + d.textlength(text, font=small) + 18, y, right, y), fill=LINE, width=2)


def prize(data):
    return f"{int(data.get('xp') or 0)} XP  +  {int(data.get('bricks') or 0)} cărămizi"


def treasure(data):
    base.H = 360
    layer = glow(blank(), lambda g: g.ellipse((44, 36, 344, 336), fill=(255, 196, 84, 210)), 40)
    layer.alpha_composite(chest(), (78, 62))
    x, right = 372, W - 60
    heading(layer, "Alt indiciu" if data.get("clear") else "Comoara zilei", x, 74, right)
    d = ImageDraw.Draw(layer)
    hint = label(data.get("hint"), "Undeva pe hartă sclipește ceva.")
    for size in range(46, 23, -2):
        fnt = base.font(SERIF, size)
        lines = base.wrap(d, hint, fnt, right - x)
        if len(lines) <= 3 and len(lines) * size * 1.22 <= 150:
            break
    top = 172 - (len(lines) - 1) * size * 0.61
    for k, line in enumerate(lines[:3]):
        layer = glow(layer, lambda g, k=k, line=line: g.text((x, top + k * size * 1.22 + 3), line, font=fnt, fill=(255, 107, 61, 130), anchor="lm"), 9)
    d = ImageDraw.Draw(layer)
    for k, line in enumerate(lines[:3]):
        d.text((x, top + k * size * 1.22), line, font=fnt, fill=GOLD, anchor="lm")
    pill(layer, x, 292, prize(data), (196, 74, 32, 255), GOLD, (255, 244, 226), right - x, 23)
    return base.animate(base.background(), layer)


def treasure_found(data):
    base.H = 360
    layer, x, right = member_card(data, "A găsit comoara", GOLD, (255, 122, 52, 175), SOFT)
    layer.alpha_composite(chest(138, True), (232, 202))
    pill(layer, x + 30, 240, prize(data), (196, 74, 32, 255), GOLD, (255, 244, 226), right - x - 30)
    ImageDraw.Draw(layer).text((x + 30, 298), "Mâine se ascunde alta", font=base.font(SANS, 21), fill=(214, 196, 170), anchor="lm")
    return base.animate(base.background(), layer)


def home(data):
    base.H = 360
    layer = glow(blank(), lambda g: g.ellipse((40, 40, 340, 340), fill=(255, 150, 70, 190)), 40)
    layer.alpha_composite(cottage(data.get("step")), (72, 48))
    name = label(data.get("name"), "Un membru")
    portrait(layer, 300, 268, 46, GOLD, data.get("avatar"), name)
    x, right = 392, W - 60
    heading(layer, "Casă nouă în regat", x, 80, right)
    d = ImageDraw.Draw(layer)
    title, big = base.fitted(d, name, SERIF, 66, 30, right - x)
    layer = glow(layer, lambda g: g.text((x, 153), title, font=big, fill=(255, 107, 61, 170), anchor="lm"), 12)
    ImageDraw.Draw(layer).text((x, 150), title, font=big, fill=GOLD, anchor="lm")
    pill(layer, x, 230, f"Nivelul {max(1, int(data.get('level') or 1))}", (196, 74, 32, 255), GOLD, (255, 244, 226), right - x)
    ImageDraw.Draw(layer).text((x, 290), "Fiecare mesaj aduce o cărămidă", font=base.font(SANS, 22), fill=(214, 196, 170), anchor="lm")
    return base.animate(base.background(), layer)


KINDS = {"treasure": treasure, "treasure-found": treasure_found, "home": home, "penalties": penalties, "rulebook": rulebook, "ticket-verdict": ticket_verdict, "ticket-panel": ticket_panel, "ticket": ticket, "ticket-done": ticket_done, "podium": podium, "fazan": fazan, "fazan-win": fazan_win, "suggestion": suggestion, "room": room, "lfg": lfg, "welcome": welcome, "leave": leave, "boost": gate.boost, "boosters": gate.boosters, "sanction": sanction}


def main():
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    # Pergamentele își iau singure culorile din temă; restul pozelor sunt recolorate.
    if data.get("kind") not in ("rulebook", "penalties"):
        skin.apply(base, data.get("theme"))
    out = KINDS[data.get("kind")](data)
    out, duration = out if isinstance(out, tuple) else (out, 90)
    out[0].save(sys.stdout.buffer, format="GIF", save_all=True, append_images=out[1:], duration=duration, loop=0, disposal=1)


if __name__ == "__main__":
    main()
