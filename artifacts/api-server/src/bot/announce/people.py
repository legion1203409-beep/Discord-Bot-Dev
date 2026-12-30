"""Membrul în 3D: intră pe poarta castelului sau pleacă pe drum, cu poza lui de profil pe post de față.

Filmele sunt desenate dinainte (scripts/sali), cu fața goală. Lângă fiecare stau
`<film>.json`, cu locul feței în fiecare cadru, și `<film>-fete.webp`, cu lumina
care cade pe ea; aici se pune poza în perspectiva și în lumina filmului.
"""
import json
import math
import random
from pathlib import Path

import hall
import render as base
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter
from theme import REALM, blend, luminance, rgb, shade

SANS = "announce-font-sans.ttf"
# Poza stă în mijlocul unui pătrat de FACE * EDGE pixeli (vezi film.py); marginea ține strălucirea din jurul feței.
FACE, EDGE = 128, 1.5


def portrait(encoded, name, tone):
    """Poza rotundă, cu marginea topită în culoarea ei; fără poză, prima literă a numelui."""
    side = int(FACE * EDGE)
    face = base.picture(encoded, FACE)
    if not face:
        face = Image.new("RGBA", (FACE, FACE), shade(tone, 0.34) + (255,))
        ImageDraw.Draw(face).text((FACE / 2, FACE / 2 + 2), (name[:1] or "?").upper(), font=base.font(hall.SERIF, 74), fill=blend((255, 255, 255), tone, 0.5), anchor="mm")
    solid = Image.new("RGB", (FACE, FACE), face.convert("RGB").resize((1, 1), Image.Resampling.BOX).getpixel((0, 0)))
    solid.paste(face, (0, 0), face)
    # O poză închisă la culoare se luminează, ca să se vadă și în sală.
    seen = sum(solid.convert("L").resize((16, 16), Image.Resampling.BOX).getdata()) / 256
    if seen < 88:
        lift = max(0.56, math.log(88 / 255) / math.log(max(6, seen) / 255))
        solid = ImageEnhance.Color(solid.point([round(255 * (v / 255) ** lift) for v in range(256)] * 3)).enhance(1.3)
    sheet = Image.new("RGB", (side, side), solid.resize((1, 1), Image.Resampling.BOX).getpixel((0, 0)))
    edge = (side - FACE) // 2
    ring = Image.new("L", (FACE * 4, FACE * 4), 0)
    ImageDraw.Draw(ring).ellipse((0, 0, FACE * 4 - 1, FACE * 4 - 1), fill=255)
    sheet.paste(solid, (edge, edge), ring.resize((FACE, FACE), Image.Resampling.LANCZOS))
    fade = Image.new("L", (side, side), 0)
    ImageDraw.Draw(fade).ellipse((edge - 8, edge - 8, side - edge + 8, side - edge + 8), fill=255)
    return Image.composite(sheet, Image.new("RGB", sheet.size), fade.filter(ImageFilter.GaussianBlur(7)))


def folder(scene):
    here = Path(__file__).parent
    return next(path for path in (here / "sali", here.parents[2] / "assets" / "sali") if (path / f"{scene}.json").exists())


def faces(scene, pictures):
    """Funcția care pune pozele (și textele de pe piatră) pe un cadru al filmului."""
    plan = json.loads((folder(scene) / f"{scene}.json").read_text())
    light, corners, down = Image.open(folder(scene) / f"{scene}-fete.webp"), [], 0
    # Straturile de lumină stau unul sub altul în aceeași imagine.
    for left, top, _, bottom in plan["boxes"]:
        corners.append((left, top - down))
        down += bottom - top
    small = [picture.resize((picture.width // 2, picture.height // 2), Image.Resampling.LANCZOS) for picture in pictures]

    def paint(shot, k):
        spots = plan["faces"][k]
        if not any(spots):
            return shot
        light.seek(k)
        glow, shot = light.convert("RGB"), shot.copy()
        for spot, picture, half, layer in zip(spots, pictures, small, plan["layers"]):
            if not spot:
                continue
            left, top = corners[layer]
            x0, y0, x1, y1, *turn = spot
            # O față mică pe ecran se ia din poza micșorată, ca să rămână netedă.
            if picture.width == picture.height and x1 - x0 < FACE * 0.85:
                picture, turn = half, [n / 2 for n in turn[:6]] + turn[6:]
            bent = picture.transform((x1 - x0, y1 - y0), Image.Transform.PERSPECTIVE, turn, Image.Resampling.BICUBIC)
            lit = ImageChops.multiply(bent, glow.crop((x0 - left, y0 - top, x1 - left, y1 - top)))
            shot.paste(ImageChops.add(shot.crop((x0, y0, x1, y1)), lit), (x0, y0))
        return shot
    # Mijlocul fețelor (nu și plăcuțele cu text), ca paleta să le țină culorile.
    paint.spots = lambda k: [(x0 + (x1 - x0) // 5, y0 + (y1 - y0) // 5, x1 - (x1 - x0) // 5, y1 - (y1 - y0) // 5)
                             for (x0, y0, x1, y1), (wide, high) in ((spot[:4], size) for spot, size in zip(plan["faces"][k], plan["sizes"]) if spot) if wide == high]
    return paint


def cutout(scene, pictures):
    """Un film fără sală, de pus peste alt peisaj: la fiecare cadru, imaginea pe negru și masca ei (alb = acoperă)."""
    plan, paint = json.loads((folder(scene) / f"{scene}.json").read_text()), faces(scene, pictures)
    reel, cover = hall.film(scene), Image.open(folder(scene) / f"{scene}-masca.webp")
    left, top, _, bottom = plan["at"]

    def shot(k):
        reel.seek(k)
        cover.seek(k)
        front, mask = Image.new("RGB", (hall.W, bottom)), Image.new("L", (hall.W, bottom), 0)
        front.paste(reel.convert("RGB"), (left, top))
        mask.paste(cover.convert("L").point(CLEAN), (left, top))
        return paint(front, k), mask
    return shot, plan["steps"], paint.spots


# Masca se salvează comprimat: ce e aproape negru sau aproape alb se duce până la capăt.
CLEAN = [0 if v < 20 else 255 if v > 235 else round((v - 20) * 255 / 215) for v in range(256)]
DIGIT, TALL, SPACING = 200, 210, 114


def number_3d(value, stone=False):
    """Orice număr, din cifrele 3D desenate dinainte (aur sau piatră): imaginea pe negru și masca."""
    sheet, text = Image.open(folder("nivel") / "cifre.webp").convert("RGB"), str(value)
    size = (DIGIT + SPACING * (len(text) - 1), TALL)
    front, mask = Image.new("RGB", size), Image.new("L", size, 0)
    # Strălucirea din jurul cifrei se stinge spre marginea bucății ei, ca să nu se vadă pătratul.
    fade = Image.new("L", (DIGIT, TALL), 0)
    ImageDraw.Draw(fade).rectangle((17, 17, DIGIT - 18, TALL), fill=255)
    fade = Image.merge("RGB", (fade.filter(ImageFilter.GaussianBlur(7)),) * 3)
    # De la dreapta la stânga: fiecare cifră acoperă marginea celei de lângă ea.
    for k in reversed(range(len(text))):
        x, y, at = DIGIT * int(text[k]), TALL * int(stone), (SPACING * k, 0, SPACING * k + DIGIT, TALL)
        cover = sheet.crop((x, y + TALL * 2, x + DIGIT, y + TALL * 3)).convert("L").point(CLEAN)
        lit = sheet.crop((x, y, x + DIGIT, y + TALL))
        front.paste(over(front.crop(at), Image.composite(lit, ImageChops.multiply(lit, fade), cover), cover), at)
        mask.paste(ImageChops.lighter(mask.crop(at), cover), at)
    return front, mask


def over(back, front, mask):
    """`front` e desenat pe negru, cu tot cu luminile lui; masca spune unde nu se mai vede fundalul."""
    return ImageChops.add(Image.composite(Image.new("RGB", back.size), back, mask), front)


def greeting(name, above, below, pill, theme):
    """Stratul de text: rândul mic, numele cu litere de aur, bulina și rândul de jos."""
    def write(tone, height):
        layer, glyphs, spot = hall.words(name, tone, height, None, 142 if pill else 164, 1 if len(name) <= 14 else 2)
        d, room = ImageDraw.Draw(layer), hall.RIGHT - hall.LEFT
        soft = blend((255, 255, 255), tone, 0.35)
        line, small = base.fitted(d, above, SANS, 23, 14, room)
        d.text((hall.LEFT, max(26, spot[1] - 16)), line, font=small, fill=soft, anchor="lm", stroke_width=3, stroke_fill=(10, 5, 7))
        y = min(height - 78, spot[3] + 54)
        if pill:
            seal = rgb(theme["seal"])
            seal = seal if luminance(seal) < 0.3 else shade(seal, 0.6)
            line, big = base.fitted(d, pill, SANS, 24, 15, room - 52)
            end = hall.LEFT + d.textlength(line, font=big) + 50
            d.rounded_rectangle((hall.LEFT, y - 24, end, y + 24), radius=24, fill=seal, outline=tone, width=2)
            d.text((hall.LEFT + 25, y), line, font=big, fill=(255, 246, 232), anchor="lm")
            y += 54
        line, small = base.fitted(d, below, SANS, 22, 14, room)
        d.text((hall.LEFT, y), line, font=small, fill=blend((255, 255, 255), tone, 0.25) if pill else soft, anchor="lm", stroke_width=3, stroke_fill=(10, 5, 7))
        return layer, glyphs, spot
    return write


def joined(data):
    from cards import label
    theme, name = data.get("theme") or REALM, label(data.get("name"), "Un membru")
    number = f"{max(0, int(data.get('number') or 0)):,}".replace(",", ".")
    text = greeting(name, f"Bine ai venit pe {label(data.get('server'), 'server')}", label(data.get("inviter"), "Ne bucurăm că ești aici"), f"Membrul nr. {number}", theme)
    return hall.draw("join", "", "", theme, text=text, live=faces("join", [portrait(data.get("avatar"), name, hall.MEMBERS["join"])]))


def left(data):
    from cards import label
    theme, name, stayed = data.get("theme") or REALM, label(data.get("name"), "Un membru"), label(data.get("stayed"))
    text = greeting(name, "A plecat de pe server", f"A stat cu noi {stayed}" if stayed else "Drum bun!", "", theme)
    return hall.draw("leave", "", "", theme, text=text, live=faces("leave", [portrait(data.get("avatar"), name, hall.MEMBERS["leave"])]))


def promoted(data):
    """Cineva din staff a urcat: mantia i se schimbă și primește coroana."""
    from cards import label
    theme, name = data.get("theme") or REALM, label(data.get("name"), "Un membru")
    before = label(data.get("from"))
    text = greeting(name, "A urcat în grad!", f"Până azi: {before}" if before and before != "Membru" else "Bine ai venit în echipă!", label(data.get("to"), "Staff"), theme)
    return hall.draw("grad", "", "", theme, text=text, live=faces("grad", [portrait(data.get("avatar"), name, hall.MEMBERS["grad"])]))


METALS = ((255, 214, 124), (222, 230, 244), (242, 172, 118))


def plaque(name, value, color, size):
    """Numele și scorul de pe treaptă; negrul lasă să se vadă piatra."""
    wide, high = size
    sheet = Image.new("RGB", size)
    d = ImageDraw.Draw(sheet)
    line, big = base.fitted(d, name, hall.SERIF, 43, 22, wide - 22)
    d.text((wide / 2, high * (0.36 if value else 0.52)), line, font=big, fill=color, anchor="mm")
    line, small = base.fitted(d, value, SANS, 27, 16, wide - 22)
    d.text((wide / 2, high * 0.77), line, font=small, fill=(255, 242, 224), anchor="mm")
    return sheet


def podium(data):
    from cards import label
    theme, tone = data.get("theme") or REALM, hall.MEMBERS["podium"]
    rows = [row for row in data.get("rows") or [] if isinstance(row, dict)][:3]
    rows += [{"name": "Loc liber", "value": ""}] * (3 - len(rows))
    names = [label(row.get("name"), "Un membru") for row in rows]
    sizes = json.loads((folder("podium") / "podium.json").read_text())["sizes"]
    signs = [plaque(name, label(row.get("value")), color, size) for name, row, color, size in zip(names, rows, METALS, sizes)]
    heads = [portrait(row.get("avatar"), "?" if name == "Loc liber" else name, color) for name, row, color in zip(names, rows, METALS)]

    def write(tone, height):
        layer, glyphs, spot = hall.words(label(data.get("title"), "Clasament"), tone, height, None, 74, 1, 720)
        d = ImageDraw.Draw(layer)
        line, small = base.fitted(d, label(data.get("period"), "Clasament"), SANS, 20, 13, 560)
        d.text((hall.W / 2, 24), line, font=small, fill=blend((255, 255, 255), tone, 0.35), anchor="mm", stroke_width=3, stroke_fill=(10, 5, 7))
        return layer, glyphs, spot
    return hall.draw("podium", "", "", theme, text=write, live=faces("podium", [*signs, *heads]))


# Felul tichetului: cotorul biletului, de la deschis la închis.
STUBS = {"staff": ((196, 58, 26), (118, 26, 12)), "partnership": ((44, 104, 206), (20, 52, 132)), "help_report": ((30, 142, 84), (10, 82, 48)), "appeal": ((124, 70, 204), (66, 30, 128))}
INK, BROWN = (96, 22, 10), (112, 58, 22)


def foil(size):
    """Foiță de aur: benzi oblice de lumină și un model fin de linii, ca la biletele adevărate."""
    wide, high = size
    strip = Image.new("RGB", (9, 1))
    strip.putdata([(255, 212, 106), (240, 180, 70), (255, 230, 150), (230, 164, 60), (252, 204, 98), (255, 236, 168), (236, 174, 66), (255, 214, 112), (224, 156, 56)])
    sheet = strip.resize((wide + high, 1), Image.Resampling.BICUBIC).resize((wide + high, high)).transform(size, Image.Transform.AFFINE, (1, 0.5, 0, 0, 1, 0), Image.Resampling.BICUBIC)
    lines = Image.new("L", size, 0)
    d = ImageDraw.Draw(lines)
    for k in range(-4, high // 9 + 5):
        d.line([(x, k * 9 + math.sin(x / 34 + k * 0.55) * 7) for x in range(-4, wide + 8, 6)], fill=30)
    return Image.composite(Image.new("RGB", size, (168, 104, 34)), sheet, lines)


def emblem(kind, size):
    """Semnul din apa biletului, după felul tichetului."""
    s = size * 4
    mark = Image.new("L", (s, s), 0)
    d, p = ImageDraw.Draw(mark), lambda *xy: [n * s for n in xy]
    if kind == "partnership":
        for x in (0.05, 0.37):
            d.ellipse(p(x, 0.21, x + 0.58, 0.79), outline=255, width=int(s * 0.085))
    elif kind == "help_report":
        d.ellipse(p(0.08, 0.08, 0.92, 0.92), outline=255, width=int(s * 0.23))
        for x0, y0, x1, y1 in ((0.42, 0.04, 0.58, 0.34), (0.42, 0.66, 0.58, 0.96), (0.04, 0.42, 0.34, 0.58), (0.66, 0.42, 0.96, 0.58)):
            d.rectangle(p(x0, y0, x1, y1), fill=0)
    elif kind == "appeal":
        d.rectangle(p(0.47, 0.12, 0.53, 0.84), fill=255)
        d.rectangle(p(0.26, 0.84, 0.74, 0.9), fill=255)
        d.rectangle(p(0.12, 0.2, 0.88, 0.255), fill=255)
        for x in (0.16, 0.84):
            d.line(p(x, 0.24, x - 0.13, 0.56), fill=255, width=int(s * 0.018))
            d.line(p(x, 0.24, x + 0.13, 0.56), fill=255, width=int(s * 0.018))
            d.pieslice(p(x - 0.15, 0.42, x + 0.15, 0.7), 0, 180, fill=255)
    else:
        d.polygon(p(0.08, 0.76, 0.04, 0.3, 0.28, 0.5, 0.5, 0.14, 0.72, 0.5, 0.96, 0.3, 0.92, 0.76), fill=255)
        d.rectangle(p(0.08, 0.81, 0.92, 0.9), fill=255)
    return mark.resize((size, size), Image.Resampling.LANCZOS)


def ticket_face(size, above, title, below, colors, stub, kind="", stars=None):
    """Fața biletului: titlul tipărit în aur, iar pe cotor ce desenează `stub`. `stars` = nota dată, în locul rândului de jos."""
    wide, high = size
    cut, sheet, (light, deep) = round(wide * 0.7398), foil(size), colors
    column = Image.new("RGB", (1, 2))
    column.putdata([light, deep])
    sheet.paste(column.resize((wide - cut, high), Image.Resampling.BICUBIC), (cut, 0))
    mark = emblem(kind, int(high * 0.66))
    sheet.paste((196, 134, 52), (cut - mark.width - 30, (high - mark.height) // 2), mark.point(lambda a: int(a * 0.42)))
    d = ImageDraw.Draw(sheet)
    for inset, thick in ((13, 3), (20, 1)):
        d.rounded_rectangle((inset, inset, cut - inset + 2, high - inset - 1), radius=9, outline=(150, 88, 28), width=thick)
        d.rounded_rectangle((cut + inset - 2, inset, wide - inset - 1, high - inset - 1), radius=9, outline=blend((255, 232, 170), light, 0.72), width=thick)
    for y in range(34, high - 24, 17):
        d.ellipse((cut - 4, y - 4, cut + 4, y + 4), fill=(52, 24, 10))
    x, room = 42, cut - 84
    line, small = base.fitted(d, above, SANS, 23, 14, room)
    d.text((x, high * 0.235), line, font=small, fill=BROWN, anchor="lm")
    line, big = base.fitted(d, title, hall.TITLE if set(title) <= hall.KNOWN else hall.SERIF, 70, 26, room)
    # Literele par apăsate în foiță: o margine luminoasă dedesubt.
    d.text((x + 1, high * 0.5 + 3), line, font=big, fill=(255, 248, 214), anchor="lm")
    d.text((x, high * 0.5), line, font=big, fill=INK, anchor="lm")
    if stars is None:
        line, small = base.fitted(d, below, SANS, 25, 15, room)
        d.text((x, high * 0.775), line, font=small, fill=BROWN, anchor="lm")
    else:
        for k in range(5):
            star(sheet, x + 19 + k * 45, high * 0.775, 20, k < stars)
        d.text((x + 240, high * 0.785), f"{stars} din 5" if stars else "", font=base.font(SANS, 24), fill=BROWN, anchor="lm")
    stub(sheet, (cut + wide) / 2, wide - cut - 56, deep)
    return sheet


def star(sheet, cx, cy, radius, lit):
    s = 4
    art = Image.new("RGBA", (radius * 2 * s + 24, radius * 2 * s + 24))
    c = art.width / 2
    points = [(c + math.sin(k * math.pi / 5) * radius * s * (0.46 if k % 2 else 1), c - math.cos(k * math.pi / 5) * radius * s * (0.46 if k % 2 else 1)) for k in range(10)]
    ImageDraw.Draw(art).polygon(points, fill=(214, 60, 24, 255) if lit else (150, 96, 40, 110), outline=(104, 26, 8, 255) if lit else (130, 78, 28, 255), width=5)
    art = art.resize((art.width // s, art.height // s), Image.Resampling.LANCZOS)
    sheet.paste(art, (int(cx - art.width / 2), int(cy - art.height / 2)), art)


def two_lines(above, value, below=""):
    """Cotorul cu un cuvânt mic, ceva mare și, la nevoie, încă un rând."""
    def draw(sheet, middle, space, deep):
        d, high = ImageDraw.Draw(sheet), sheet.height
        d.text((middle, high * 0.25), above, font=base.font(SANS, 25 if not below else 22), fill=(255, 236, 196), anchor="mm")
        line, big = base.fitted(d, value, hall.SERIF, 98 if not below else 46, 24, space)
        y = high * (0.6 if not below else 0.5)
        d.text((middle + 2, y + 3), line, font=big, fill=shade(deep, 0.5), anchor="mm")
        d.text((middle, y), line, font=big, fill=(255, 246, 224), anchor="mm")
        line, small = base.fitted(d, below, SANS, 19, 12, space)
        d.text((middle, high * 0.75), line, font=small, fill=(255, 236, 196), anchor="mm")
    return draw


def stamped(word):
    """Ștampila strâmbă, cu margini roase, de pe cotor."""
    def draw(sheet, middle, space, deep):
        wide, s = int(space + 26), 3
        art = Image.new("L", (wide * s, 78 * s), 0)
        d = ImageDraw.Draw(art)
        d.rounded_rectangle((4 * s, 4 * s, (wide - 4) * s, 74 * s), radius=13 * s, outline=255, width=6 * s)
        d.rounded_rectangle((12 * s, 12 * s, (wide - 12) * s, 66 * s), radius=8 * s, outline=255, width=2 * s)
        line, big = base.fitted(d, word, hall.SERIF, 34 * s, 14 * s, (wide - 40) * s)
        d.text((wide * s / 2, 39 * s), line, font=big, fill=255, anchor="mm")
        rnd = random.Random(word)
        for _ in range(240):
            x, y, r = rnd.uniform(0, art.width), rnd.uniform(0, art.height), rnd.uniform(1, 5)
            d.ellipse((x - r, y - r, x + r, y + r), fill=0)
        art = art.resize((wide, 78), Image.Resampling.LANCZOS).rotate(12, resample=Image.Resampling.BICUBIC, expand=True)
        sheet.paste((255, 244, 214), (int(middle - art.width / 2), int(sheet.height / 2 - art.height / 2)), art.point(lambda a: int(a * 0.94)))
    return draw


def on_ticket(data, film, face):
    """Biletul de aur, cu omul care se uită peste el. `face(mărime)` = fața biletului."""
    from cards import label
    plan = json.loads((folder(film) / f"{film}.json").read_text())
    pictures = [portrait(data.get("avatar"), label(data.get("name"), "?"), hall.MEMBERS[film]) if wide == high else face((wide, high)) for wide, high in plan["sizes"]]
    blank = lambda tone, height: (Image.new("RGBA", (hall.W, height)), Image.new("L", (hall.W, height)), (0, 0, 8, 8))
    return hall.draw(film, "", "", data.get("theme") or REALM, text=blank, live=faces(film, pictures))


def stub_colors(data):
    seal = rgb((data.get("theme") or REALM)["seal"])
    return STUBS.get(data.get("type"), (blend((255, 255, 255), seal, 0.1), shade(seal, 0.55)))


def ticket(data):
    from cards import label
    number, title = int(data.get("id") or 0), label(data.get("label"), "Tichet")
    stub = two_lines("Nr.", str(number)) if number else two_lines("Tichet", "Nou")
    return on_ticket(data, "bilet", lambda size: ticket_face(size, "Tichet deschis", title, f"Deschis de {label(data.get('name'), 'un membru')}", stub_colors(data), stub, data.get("type")))


def ticket_done(data):
    from cards import label
    number, stars = int(data.get("id") or 0), min(5, max(0, int(data.get("stars") or 0)))
    stub = two_lines("A durat", label(data.get("duration"), "–"), label(data.get("label"), "Tichet"))
    return on_ticket(data, "bilet", lambda size: ticket_face(size, f"Tichet închis #{number} · Te-a ajutat" if number else "Tichet închis · Te-a ajutat", label(data.get("name"), "Staff-ul"), "", stub_colors(data), stub, data.get("type"), stars))


VERDICTS = {
    "complete": ("COMPLET", ((206, 128, 26), (132, 72, 8)), "Formular complet", "Staff-ul se uită și revine aici"),
    "accepted": ("ACCEPTAT", ((38, 150, 74), (12, 88, 40)), "Cerere acceptată", "Bravo! Staff-ul îți spune ce urmează"),
    "solved": ("REZOLVAT", ((38, 150, 74), (12, 88, 40)), "Cerere rezolvată", "Mulțumim că ne-ai scris"),
    "rejected": ("RESPINS", ((178, 34, 30), (100, 10, 14)), "Cerere respinsă", "Motivul e scris mai jos, dacă staff-ul a lăsat unul"),
}


def ticket_verdict(data):
    from cards import label
    word, colors, above, note = VERDICTS.get(data.get("verdict"), VERDICTS["complete"])
    number = int(data.get("id") or 0)
    film = "bilet-trist" if data.get("verdict") == "rejected" else "bilet"
    return on_ticket(data, film, lambda size: ticket_face(size, f"{above} #{number}" if number else above, label(data.get("name"), "Un membru"), note, colors, stamped(word), data.get("type")))


def banner_cloth(size, kicker, title, theme=REALM):
    """Pânza steagului mare: catifea cu model, chenar de aur și vestea scrisă cu litere de aur."""
    wide, high = size
    red = shade(rgb(theme["seal"]), 0.8)
    sheet = Image.new("RGB", size, red)
    # Model de brocart: romburi cu câte o floare, abia mai deschise decât pânza.
    s, step = 2, 46
    tile = Image.new("L", (wide * s, high * s), 0)
    d = ImageDraw.Draw(tile)
    for row in range(-1, int(high / step / 0.62) + 2):
        for col in range(-1, wide // step + 2):
            x, y = (col * step + (step // 2 if row % 2 else 0)) * s, row * step * s * 0.62
            for dx, dy in ((0, -9), (0, 9), (-7, 0), (7, 0)):
                d.ellipse((x + dx * s - 5 * s, y + dy * s - 5 * s, x + dx * s + 5 * s, y + dy * s + 5 * s), fill=255)
            d.polygon([(x, y - 5 * s), (x + 5 * s, y), (x, y + 5 * s), (x - 5 * s, y)], fill=120)
    sheet.paste(blend((255, 214, 150), red, 0.17), (0, 0), tile.resize(size, Image.Resampling.LANCZOS))
    # Marginile mai închise, ca lumina să cadă pe mijloc.
    dark = Image.new("L", size, 120)
    ImageDraw.Draw(dark).ellipse((-wide * 0.08, -high * 0.35, wide * 1.08, high * 1.35), fill=0)
    sheet.paste(shade(red, 0.4), (0, 0), dark.filter(ImageFilter.GaussianBlur(46)))
    gilt = foil(size)
    frame = Image.new("L", size, 0)
    d = ImageDraw.Draw(frame)
    d.rectangle((0, 0, wide - 1, high - 1), outline=255, width=13)
    d.rounded_rectangle((23, 23, wide - 24, high - 24), radius=4, outline=190, width=2)
    for x in (23, wide - 24):
        for y in (23, high - 24):
            d.polygon([(x, y - 13), (x + 13, y), (x, y + 13), (x - 13, y)], fill=255)
    sheet.paste(gilt, (0, 0), frame)
    glyphs, d = Image.new("L", size, 0), ImageDraw.Draw(sheet)
    face, g = hall.TITLE if set(title) <= hall.KNOWN else hall.SERIF, ImageDraw.Draw(glyphs)
    # Un rând cu litere mari, două mai mici sau trei și mai mici: cât trebuie ca să încapă tot titlul.
    for sizes, most in (((122, 112, 104, 96, 88, 80, 72), 1), ((84, 78, 72, 66, 60, 54, 48), 2), ((56, 52, 48, 44, 40, 36, 32, 28, 25), 3)):
        rows, big, tall = hall.lines_of(g, title, face, sizes, most, wide - 104)
        if " ".join(rows) == " ".join(title.split()):
            break
    line, small = base.fitted(d, kicker, SANS, 27, 17, wide - 260)
    step = tall * 1.1
    # Rândul mic, titlul și ornamentul stau împreună la mijlocul pânzei.
    y = (high - (27 + 20 + step * len(rows) + 30)) / 2 + 13
    d.text((wide / 2, y), line, font=small, fill=(255, 224, 164), anchor="mm")
    half = d.textlength(line, font=small) / 2 + 20
    for side in (-1, 1):
        d.line((wide / 2 + side * half, y, wide / 2 + side * (half + 70), y), fill=(236, 184, 96), width=2)
        d.polygon([(wide / 2 + side * (half + 76) + dx, y + dy) for dx, dy in ((-6, 0), (0, -6), (6, 0), (0, 6))], fill=(236, 184, 96))
    y += 34
    for row in rows:
        g.text((wide / 2, y + step / 2), row, font=big, fill=255, anchor="mm")
        y += step
    # Litere de aur ridicate de pe pânză: umbră, muchie închisă, lumină sus.
    depth = glyphs.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(5))
    sheet.paste(shade(red, 0.22), (3, 6), depth)
    sheet.paste((92, 34, 8), (0, 3), glyphs.filter(ImageFilter.MaxFilter(3)))
    ramp = Image.new("RGB", (1, 4))
    ramp.putdata([(255, 250, 222), (255, 226, 146), (236, 172, 66), (255, 214, 118)])
    metal = Image.new("RGB", size)
    start = y - step * len(rows)
    for k in range(len(rows)):
        metal.paste(ramp.resize((wide, int(step) + 1), Image.Resampling.BICUBIC), (0, int(start + k * step)))
    sheet.paste(Image.blend(metal, gilt, 0.22), (0, 0), glyphs)
    y += 18
    for side in (-1, 1):
        d.line((wide / 2 + side * 18, y, wide / 2 + side * 150, y), fill=(236, 184, 96), width=2)
    d.polygon([(wide / 2, y - 9), (wide / 2 + 9, y), (wide / 2, y + 9), (wide / 2 - 9, y)], fill=(255, 214, 118))
    return sheet


def news(data):
    """Anunțul: doi crainici, unul cu fața botului și unul cu sigla serverului, și steagul cu titlul."""
    from cards import label
    theme, server = data.get("theme") or REALM, label(data.get("server"), "Server")
    plan = json.loads((folder("vestea") / "vestea.json").read_text())
    tone = hall.MEMBERS["vestea"]
    heralds = [portrait(data.get("bot") or data.get("icon"), server, tone), portrait(data.get("icon") or data.get("bot"), server, tone)]
    pictures = [heralds.pop(0) if wide == high else banner_cloth((wide, high), label(data.get("kicker"), "Anunț")[:80], label(data.get("title"), "Anunț")[:140], theme) for wide, high in plan["sizes"]]
    blank = lambda tone, height: (Image.new("RGBA", (hall.W, height)), Image.new("L", (hall.W, height)), (0, 0, 8, 8))
    return hall.draw("vestea", "", "", theme, text=blank, live=faces("vestea", pictures))


def many_boosts(count):
    return "1 boost" if count == 1 else f"{count} {'de ' if count and (count % 100 >= 20 or count % 100 == 0) else ''}boosturi"


def boost(data):
    """Cine tocmai a dat boost prinde un cristal roz uriaș."""
    from cards import label
    theme, name = data.get("theme") or REALM, label(data.get("name"), "Un membru")
    count, goal, tier = max(0, int(data.get("count") or 0)), int(data.get("next") or 0), int(data.get("tier") or 0)
    left_over = goal - count
    note = f"Încă {left_over} până la nivelul {tier + 1}!" if goal and left_over > 0 else f"Nivelul {tier or 3} e atins!"
    text = greeting(name, "A dat boost serverului!", note, f"Avem {many_boosts(count)}", {**theme, "seal": "#a81e80"})
    return hall.draw("boost", "", "", theme, text=text, live=faces("boost", [portrait(data.get("avatar"), name, hall.MEMBERS["boost"])]))


# Omuleții care se bucură (filmul `omulet`): unde stă fiecare fel în cadru, cât ține o buclă și unde sunt tălpile.
CHEERS, FEET, BEAT = ((109, 40, 339, 386), (405, 40, 635, 386), (701, 40, 931, 386)), 377, 20


def lines_up(n):
    """Rândurile, din spate în față: câți sunt, cât de mari și unde calcă."""
    if n <= 6:
        return [(n, 1.12, 590)]
    if n <= 12:
        return [(n // 2, 0.86, 512), (n - n // 2, 1.0, 628)]
    if n <= 18:
        return [(n // 2, 0.74, 526), (n - n // 2, 0.84, 630)]
    front, middle = math.ceil(n / 3) + (1 if n % 3 == 2 else 0), math.ceil(n / 3)
    return [(n - front - middle, 0.64, 452), (middle, 0.72, 540), (front, 0.8, 632)]


def boosters(data):
    """Toți cei care dau boost, în jurul cristalului, fiecare cu fața lui."""
    from cards import label
    crowd, more, tone = [p for p in data.get("people") or [] if isinstance(p, dict)][:24], max(0, int(data.get("more") or 0)), hall.MEMBERS["boosteri"]
    crowd = crowd or [{"name": "Regatul"}]
    reel, height = hall.film("boosteri"), 640
    plan = json.loads((folder("omulet") / "omulet.json").read_text())
    body, cover, light = hall.film("omulet"), Image.open(folder("omulet") / "omulet-masca.webp"), Image.open(folder("omulet") / "omulet-fete.webp")
    (ax, ay, *_), (bx, by, *_) = plan["at"], plan["boxes"][0]
    bodies, covers, lights = [], [], []
    for k in range(BEAT):
        for source, bag, mode in ((body, bodies, "RGB"), (cover, covers, "L"), (light, lights, "RGB")):
            source.seek(k)
            bag.append(source.convert(mode))
    covers = [mask.point(CLEAN) for mask in covers]

    # Cine unde stă: primii care au dat boost, în față, la mijloc.
    spots, taken, before = [], 0, None
    for row, (count, scale, feet) in enumerate(reversed(lines_up(len(crowd)))):
        # Două rânduri egale s-ar acoperi: cele din spate se dau puțin într-o parte, ca fețele să se vadă printre ceilalți.
        aside = (-1 if row % 2 else 1) if before is not None and (count - before) % 2 == 0 else 0
        gap = min(196, (hall.W - 40 - 170 * scale) / max(1, count - (0.5 if aside else 1)))
        before = count
        order = sorted(range(count), key=lambda i: abs(i - (count - 1) / 2))
        for who, i in zip(crowd[taken:taken + count], order):
            x = hall.W / 2 + (i - (count - 1) / 2) * gap + aside * gap / 4
            kind = 1 if abs(x - hall.W / 2) < 130 else 0 if x < hall.W / 2 else 2
            spots.append((feet, x, scale, kind, (taken + i) * 7 % BEAT, portrait(who.get("avatar"), label(who.get("name"), "?"), tone), label(who.get("name"), "?")))
        taken += count
    spots.sort(key=lambda spot: spot[0])

    title, note = "Ei țin regatul aprins", f"Mulțumim lor și încă {more} care dau boost!" if more else "Mulțumim tuturor celor care dau boost!"
    text, glyphs, spot = hall.words(title, tone, height, None, 66, 1, 760, False)
    d = ImageDraw.Draw(text)
    line, small = base.fitted(d, note, SANS, 24, 14, 760)
    d.text((hall.W / 2, spot[3] + 10), line, font=small, fill=(255, 240, 250), anchor="mm", stroke_width=3, stroke_fill=(20, 5, 16))
    if len(crowd) <= 6:
        for feet, x, scale, _, _, _, name in spots:
            line, small = base.fitted(d, name, SANS, 25, 14, min(186, hall.W / len(crowd) - 14))
            d.text((x, 620), line, font=small, fill=(255, 240, 250), anchor="mm", stroke_width=3, stroke_fill=(20, 5, 16))
    # Umbra moale de sub fiecare om și peretele mai întunecat sus, unde e titlul.
    dim = Image.new("L", (1, height), 255)
    for y in range(190):
        dim.putpixel((0, y), int(255 * (0.3 + 0.7 * (y / 190) ** 1.2)))
    dim = Image.merge("RGB", (dim.resize((hall.W, height)),) * 3)
    shade_of = Image.new("L", (hall.W, height), 0)
    sd = ImageDraw.Draw(shade_of)
    for feet, x, scale, *_ in spots:
        sd.ellipse((x - 66 * scale, feet - 12, x + 66 * scale, feet + 9), fill=170)
    shade_of = shade_of.filter(ImageFilter.GaussianBlur(7))

    heads = []

    def frame_at(n):
        reel.seek(n)
        frame = ImageChops.multiply(reel.convert("RGB"), dim)
        frame.paste((14, 4, 12), (0, 0), shade_of)
        for feet, x, scale, kind, late, picture, _ in spots:
            k = (n + late) % BEAT
            x0, y0, x1, y1 = CHEERS[kind]
            front, mask = bodies[k].crop((x0 - ax, y0 - ay, x1 - ax, y1 - ay)), covers[k].crop((x0 - ax, y0 - ay, x1 - ax, y1 - ay))
            fx0, fy0, fx1, fy1, *turn = plan["faces"][k][kind]
            bent = picture.transform((fx1 - fx0, fy1 - fy0), Image.Transform.PERSPECTIVE, turn, Image.Resampling.BICUBIC)
            at = (fx0 - x0, fy0 - y0, fx1 - x0, fy1 - y0)
            front.paste(ImageChops.add(front.crop(at), ImageChops.multiply(bent, lights[k].crop((fx0 - bx, fy0 - by, fx1 - bx, fy1 - by)))), at)
            size = (round(front.width * scale), round(front.height * scale))
            front, mask = front.resize(size, Image.Resampling.LANCZOS), mask.resize(size, Image.Resampling.LANCZOS)
            left, top = round(x - size[0] / 2), round(feet - (FEET - y0) * scale)
            box = (left, top, left + size[0], top + size[1])
            frame.paste(over(frame.crop(box), front, mask), box)
            if len(heads) < len(spots):
                cx, cy, r = left + (at[0] + at[2]) / 2 * scale, top + (at[1] + at[3]) / 2 * scale, (at[2] - at[0]) * scale * 0.3
                heads.append((int(cx - r), int(cy - r), int(cx + r), int(cy + r)))
        frame.paste(text, (0, 0), text)
        return frame

    # Întâi paleta, din câteva cadre; apoi fiecare cadru se desenează și se strânge pe loc, ca să nu stea toate în memorie.
    picks = [round(reel.n_frames * share) for share in (0, 0.2, 0.45, 0.7)]
    sheet, focus = Image.new("RGB", (hall.W // 2, height // 2 * len(picks))), Image.new("RGB", (64, 64 * len(spots)))
    for i, n in enumerate(picks):
        shot = frame_at(n)
        sheet.paste(shot.resize((hall.W // 2, height // 2)), (0, height // 2 * i))
        for j, box in enumerate(heads if not i else ()):
            focus.paste(shot.crop(box).resize((64, 64)), (0, 64 * j))
    palette, last, out, still = hall.colors_of(sheet, focus, 96), None, [], [0] * 11 + [255] * 245
    for n in range(reel.n_frames):
        frame = frame_at(n)
        # Ce abia se mișcă rămâne pe loc, ca fișierul să încapă la Discord.
        if last is not None:
            moved = ImageChops.difference(frame, last).convert("L").reduce(2).point(still).filter(ImageFilter.MaxFilter(3))
            frame = Image.composite(frame, last, moved.resize(frame.size, Image.Resampling.NEAREST))
        last = frame
        out.append(frame.quantize(palette=palette, dither=Image.Dither.NONE))
    return out, 90
