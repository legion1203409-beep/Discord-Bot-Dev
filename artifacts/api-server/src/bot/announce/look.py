"""Poza botului cu rama sezonului: {avatar (base64), season} pe stdin, un PNG de 512 pe stdout."""
import base64
import io
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

SIZE, FACE = 1024, 844
Image.MAX_IMAGE_PIXELS = 30_000_000


def frame(season):
    here = Path(__file__).parent
    for folder in (here / "look", here.parents[2] / "assets" / "look"):
        path = folder / f"rama-{season}.webp"
        if path.exists():
            return Image.open(path).convert("RGBA")
    raise SystemExit(f"no frame for {season}")


def main():
    data = json.load(sys.stdin)
    if data["season"] not in ("craciun", "valentine", "paste", "vara", "halloween"):
        raise SystemExit("unknown season")
    face = Image.open(io.BytesIO(base64.b64decode(data["avatar"]))).convert("RGBA")
    face = ImageOps.fit(face, (FACE, FACE), Image.LANCZOS)
    round_mask = Image.new("L", (FACE * 2, FACE * 2), 0)
    ImageDraw.Draw(round_mask).ellipse((0, 0, FACE * 2 - 1, FACE * 2 - 1), fill=255)
    out = Image.new("RGBA", (SIZE, SIZE), (18, 11, 14, 255))
    edge = (SIZE - FACE) // 2
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    layer.paste(face, (edge, edge), round_mask.resize((FACE, FACE), Image.LANCZOS))
    out.alpha_composite(layer)
    out.alpha_composite(frame(data["season"]))
    out.convert("RGB").resize((512, 512), Image.LANCZOS).save(sys.stdout.buffer, "PNG", optimize=True)


main()
