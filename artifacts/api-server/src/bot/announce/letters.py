"""Numele membrilor, scrise doar cu litere pe care fonturile botului le au: fără pătrățele în poze.

Literele „frumoase” (ᴀꜱʜ, 𝓿𝓮𝓵𝓿𝓮𝓽, ꞬꞤ) devin litere obișnuite; emoji și semnele
necunoscute dispar.
"""
import unicodedata
from functools import lru_cache
from pathlib import Path

from PIL import ImageFont

FONTS = ("announce-font-sans.ttf", "announce-font-serif.ttf", "activity-rank-font.ttf")
LOOKALIKE = str.maketrans({
    **dict(zip("ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ", "ABCDEFGHIJKLMNOPQRSTUVWYZ")),
    **dict(zip("ꞬꞤꞠꞢꞦꞨꞪꞭꟽꟾꭰꭱꭲꮃꮇꮋꮎꮪꮮꮯꮲꮶ", "GNGKRSHLMITRTWMHOSLCPK")),
    "ツ": "", "\u2060": "",
})


@lru_cache(None)
def fonts():
    here = Path(__file__).resolve().parent
    places = (here, here.parents[0] / "announce", here.parents[2] / "assets" if len(here.parents) > 2 else here)
    found = [next((place / name for place in places if (place / name).exists()), None) for name in FONTS]
    return [ImageFont.truetype(str(path), 24) for path in found if path]


def shape(font, char):
    mask = font.getmask(char)
    return mask.size, bytes(mask)


@lru_cache(4096)
def drawable(char):
    """Toate fonturile au litera (altfel ar ieși un pătrățel). Semnele care se lipesc de literă rămân."""
    if 0xFE00 <= ord(char) <= 0xFE0F:
        return False
    if char == " " or ord(char) < 0x180:
        return char.isprintable()
    if unicodedata.category(char) in ("So", "Sk", "Cs", "Co", "Cn", "Cc", "Cf") or 0x2190 <= ord(char) < 0x2C00 or ord(char) > 0xFFFF:
        return False
    return all(shape(font, char) != shape(font, "\U000FFFFE") for font in fonts())


def tidy(text):
    whole = unicodedata.normalize("NFKC", str(text or "")).translate(LOOKALIKE)
    kept = ""
    for char in whole:
        if char.isspace():
            kept += " "
        # Un semn care se lipește de literă nu poate sta singur.
        elif drawable(char) and (not unicodedata.combining(char) or kept[-1:].isalpha()):
            kept += char
    return " ".join(kept.split())
