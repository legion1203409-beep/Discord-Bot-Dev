"""Desenează filmele sălilor 3D (banner-ele de la tichete, verificare, regulament, invitații și sugestii).

    python3 scripts/sali/film.py verify rules            # filmele, în assets
    python3 scripts/sali/film.py --cadre 8 --in /tmp/x respect   # doar câteva cadre, ca PNG
    python3 scripts/sali/film.py --panou rules           # doar copia mică pentru previzualizarea din panou

Are nevoie de Chromium (playwright) și de `pnpm install`. Botul nu rulează
scriptul ăsta: el citește doar fișierele gata făcute din api-server/assets/sali.
"""
import argparse
import http.server
import io
import json
import threading
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
THREE = ROOT / "artifacts/status/node_modules/three"
FILMS = ROOT / "artifacts/api-server/assets/sali"
WEB = ROOT / "artifacts/status/public/sali"
TICKETS = ("general", "staff", "partnership", "help_report", "appeal")
BIG = (*TICKETS, "verify", "rules", "penalty", "invite", "idea", "camera", "ghid", "join", "leave", "podium", "bilet", "bilet-trist", "vestea", "nivel", "boost", "boosteri", "omulet", "staff-hall", "grad", *(f"lumanare-{step}" for step in (0, 1, 2, 3, 4, 5, 6, "gata")))
# Filmele cu membri: câte cadre au și de la care pornește bucla. Pe lângă film se salvează unde stă fiecare față și cât e de luminată.
LIVE = {"join": (64, 10), "leave": (72, 22), "podium": (64, 28), "bilet": (56, 12), "bilet-trist": (56, 12), "vestea": (72, 40), "nivel": (72, 50), "boost": (72, 42), "omulet": (20, 0), "grad": (72, 34)}
# Filmele de fundal, fără fețe și fără copie pentru panou: câte cadre au.
PLAIN = {"boosteri": 40}
# Unde o față trece pe după un bilet, lumina se ia pe două straturi.
LAYERS = {"bilet": 2, "bilet-trist": 2, "vestea": 2}
TALL = {"podium": 560, "nivel": 400, "cifre": 400, "boost": 400, "omulet": 400, "boosteri": 640}
# Filmele fără sală, puse peste alt peisaj: bucata care se păstrează. Lângă ele stă și masca (alb = acoperă peisajul).
AIR = {"nivel": (470, 0, 1040, 400), "omulet": (100, 40, 940, 400)}
LOW = ("respect", "chat", "voice", "ads", "safety", "crown", "ticket", "partner", "profile", "eye", "dice", "scroll", "hourglass", "lantern")
# Cadrul bun de arătat singur, când cineva a cerut mai puțină mișcare; la celelalte, al 20-lea.
STILL = {"general": 0, "staff": 0, "partnership": 0, "help_report": 0, "appeal": 0, "verify": 32, "rules": 30, "penalty": 36, "invite": 40, "idea": 38, "camera": 6, "ghid": 8}
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]


class Pages(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/three/"):
            body, kind = (THREE / path[7:]).read_bytes(), "text/javascript"
        else:
            scenes = "\n".join(file.read_text() for file in sorted(HERE.glob("[0-9]-*.js")))
            body, kind = (HERE / "baza.html").read_text().replace("/*SCENE*/", scenes).encode(), "text/html; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def shoot(browser, port, scene, steps):
    """Cadrele cerute, la momentele din `steps` (0–1)."""
    page = browser.new_page(viewport={"width": 1040, "height": TALL.get(scene, 360 if scene in BIG else 260)})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)[:400]))
    page.goto(f"http://127.0.0.1:{port}/#{scene}")
    try:
        page.wait_for_function("window.ready", timeout=90_000)
    except Exception:
        raise SystemExit(f"{scene}: {errors[:3]}")
    frames = []
    for t in steps:
        page.evaluate(f"draw({t})")
        frames.append(Image.open(io.BytesIO(page.screenshot(timeout=90_000))).convert("RGB"))
    page.close()
    if errors:
        raise SystemExit(f"{scene}: {errors[:3]}")
    return frames


def places(quads, sizes):
    """Din colțurile fiecărui loc, dreptunghiul din cadru și cei 8 coeficienți cu care PIL așază poza (de mărimea din `sizes`) în perspectivă."""
    import numpy as np
    out = []
    for quad, (wide, high) in zip(quads, sizes):
        if not quad:
            out.append(None)
            continue
        x0, y0 = (int(min(p[k] for p in quad)) - 1 for k in (0, 1))
        x1, y1 = (int(max(p[k] for p in quad)) + 2 for k in (0, 1))
        rows, ends = [], []
        for (u, v), (x, y) in zip(((0, 0), (wide, 0), (wide, high), (0, high)), quad):
            x, y = x - x0, y - y0
            rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
            ends += [u, v]
        out.append([x0, y0, x1, y1, *(float(f"{n:.6g}") for n in np.linalg.solve(np.array(rows, float), np.array(ends, float)))])
    return out


def shoot_live(browser, port, scene, steps):
    """Fiecare cadru de două ori: cu fețele negre și cu ele albe. Diferența e lumina care cade pe poză."""
    page = browser.new_page(viewport={"width": 1040, "height": TALL.get(scene, 360)})
    errors, frames, lights, spots, masks, extra = [], [], [], [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)[:400]))
    page.goto(f"http://127.0.0.1:{port}/#{scene}")
    try:
        page.wait_for_function("window.ready", timeout=90_000)
    except Exception:
        raise SystemExit(f"{scene}: {errors[:3]}")
    sizes, layers = page.evaluate("sizes()"), page.evaluate("layers()") if scene in LAYERS else []
    for t in steps:
        page.evaluate(f"face(0);draw({t})")
        dark = Image.open(io.BytesIO(page.screenshot(timeout=90_000))).convert("RGB")
        quads, light = page.evaluate("quads()"), []
        for layer in range(LAYERS.get(scene, 1)):
            under = dark
            if layer:
                # Bilete și pânze: fără strălucirea din jur, altfel textul s-ar vedea și pe lângă ele.
                page.evaluate(f"glow(0);face(0);draw({t})")
                under = Image.open(io.BytesIO(page.screenshot(timeout=90_000))).convert("RGB")
            page.evaluate(f"face(0);face(1{f', {layer}' if scene in LAYERS else ''});draw({t})")
            light.append(ImageChops.subtract(Image.open(io.BytesIO(page.screenshot(timeout=90_000))).convert("RGB"), under) if any(quads) else Image.new("RGB", dark.size))
            page.evaluate("glow(1)")
        frames.append(dark)
        lights.append(light)
        spots.append(places(quads, sizes))
        if scene in AIR:
            page.evaluate(f"face(0);draw({t});matte()")
            masks.append(Image.open(io.BytesIO(page.screenshot(timeout=90_000))).convert("L").crop(AIR[scene]))
            extra.append(page.evaluate(f"extra({t})"))
    page.close()
    if errors:
        raise SystemExit(f"{scene}: {errors[:3]}")
    return frames, lights, spots, sizes, layers, masks, extra


def live(browser, port, scene):
    count, start = LIVE[scene]
    frames, lights, spots, sizes, layers, masks, extra = shoot_live(browser, port, scene, [((k + start) % count) / count for k in range(count)])
    # Lumina se păstrează doar pe dreptunghiul prin care trec fețele; straturile stau unul sub altul.
    layers, boxes = layers or [0] * len(sizes), []
    for layer in range(LAYERS.get(scene, 1)):
        seen = [spot for row in spots for spot, mine in zip(row, layers) if spot and mine == layer]
        boxes.append((max(0, min(s[0] for s in seen)), max(0, min(s[1] for s in seen)), min(1040, max(s[2] for s in seen)), min(TALL.get(scene, 360), max(s[3] for s in seen))))
    film, glow, more = FILMS / f"{scene}.webp", FILMS / f"{scene}-fete.webp", {}
    if scene in AIR:
        frames = [frame.crop(AIR[scene]) for frame in frames]
        for k, (frame, mask) in enumerate(zip(frames, masks)):
            frame.paste((8 * (k % 2),) * 3, (0, 0, 4, 4))
            mask.paste(12 * (k % 2), (0, 0, 4, 4))
        masks[0].convert("RGB").save(FILMS / f"{scene}-masca.webp", save_all=True, append_images=[mask.convert("RGB") for mask in masks[1:]], duration=70, loop=0, quality=80, method=6, minimize_size=False)
        more = {"at": AIR[scene], "steps": [{key: [round(v, 3) for v in value] if isinstance(value, list) else round(value, 3) for key, value in (step or {}).items()} for step in extra]}
    frames[0].save(film, save_all=True, append_images=frames[1:], duration=70, loop=0, quality=86, method=6, minimize_size=False)
    sheets, lights = lights, []
    for sheet in sheets:
        light, y = Image.new("RGB", (max(b[2] - b[0] for b in boxes), sum(b[3] - b[1] for b in boxes))), 0
        for part, box in zip(sheet, boxes):
            light.paste(part.crop(box), (0, y))
            y += box[3] - box[1]
        lights.append(light)
    # Două cadre la fel s-ar uni într-unul singur la salvare; un punct din colț le ține separate.
    for k, light in enumerate(lights):
        light.paste((12 * (k % 2),) * 3, (0, 0, 4, 4))
    lights[0].save(glow, save_all=True, append_images=lights[1:], duration=70, loop=0, quality=82, method=6, minimize_size=False)
    (FILMS / f"{scene}.json").write_text(json.dumps({"boxes": boxes, "layers": layers, "sizes": sizes, "faces": spots, **more}, separators=(",", ":")))
    print(scene, film.stat().st_size // 1024, "KB +", glow.stat().st_size // 1024, "KB fețe", flush=True)


def digits(browser, port):
    """Cifrele 3D: 10 de aur și 10 de piatră, pe două rânduri; dedesubt, masca lor. Botul face din ele orice număr."""
    page = browser.new_page(viewport={"width": 1040, "height": 400})
    page.goto(f"http://127.0.0.1:{port}/#cifre")
    page.wait_for_function("window.ready", timeout=90_000)
    box, sheet = (671, 184, 871, 394), Image.new("RGB", (2000, 840))
    for n in range(20):
        spot = (200 * (n % 10), 210 * (n // 10))
        page.evaluate(f"draw({n / 20})")
        sheet.paste(Image.open(io.BytesIO(page.screenshot())).convert("RGB").crop(box), spot)
        page.evaluate(f"draw({n / 20});matte()")
        sheet.paste(Image.open(io.BytesIO(page.screenshot())).convert("RGB").crop(box), (spot[0], spot[1] + 420))
    page.close()
    sheet.save(FILMS / "cifre.webp", quality=92, method=6)
    print("cifre", (FILMS / "cifre.webp").stat().st_size // 1024, "KB", flush=True)


def gif(frames, file, panel=True):
    """Imagine gata făcută, fără nume sau poze în ea: botul o trimite așa cum e."""
    import sys
    sys.path.insert(0, str(ROOT / "artifacts/api-server/src/bot/announce"))
    import hall
    sheet = Image.new("RGB", (520, 180 * 8))
    for i in range(8):
        sheet.paste(frames[len(frames) * i // 8].resize((520, 180)), (0, 180 * i))
    palette = hall.colors_of(sheet)
    # Cu grăunți ficși, umbrele nu ies în benzi; ce abia se mișcă rămâne pe loc, ca fișierul să fie mic.
    dots, still, drawn = hall.grain(360), [0] * 5 + [255] * 251, []
    for frame in frames:
        frame = ImageChops.add(frame, dots)
        if drawn:
            moved = ImageChops.difference(frame, drawn[-1]).convert("L").reduce(2).point(still).filter(ImageFilter.MaxFilter(3))
            frame = Image.composite(frame, drawn[-1], moved.resize(frame.size, Image.Resampling.NEAREST))
        drawn.append(frame)
    small = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in drawn]
    small[0].save(file, save_all=True, append_images=small[1:], duration=80, loop=0, disposal=1)
    print(file.name, file.stat().st_size // 1024, "KB", flush=True)
    if not panel:
        return
    web_frames = [frame.resize((780, 270), Image.Resampling.LANCZOS) for frame in frames]
    web_frames[0].save(WEB / f"{file.stem}.webp", save_all=True, append_images=web_frames[1:], duration=80, loop=0, quality=62, method=6, minimize_size=False)
    web_frames[10].save(WEB / f"{file.stem}.jpg", quality=78, optimize=True)


def web(scene):
    """Copia mică din panou, plus o poză pentru cine a cerut mai puțină mișcare."""
    reel = Image.open(FILMS / f"{scene}.webp")
    frames = []
    for k in range(reel.n_frames):
        reel.seek(k)
        frames.append(reel.convert("RGB").resize((780, 270 if scene in BIG else 195), Image.Resampling.LANCZOS))
    file = WEB / f"{scene}.webp"
    frames[0].save(file, save_all=True, append_images=frames[1:], duration=70 if scene in BIG else 80, loop=0, quality=62 if scene in BIG else 56, method=6, minimize_size=False)
    frames[STILL.get(scene, 20)].save(WEB / f"{scene}.jpg", quality=78, optimize=True)
    print(scene, "panou", file.stat().st_size // 1024, "KB", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("scenes", nargs="+")
    parser.add_argument("--cadre", type=int, default=0)
    parser.add_argument("--in", dest="out", default="")
    parser.add_argument("--panou", action="store_true")
    options = parser.parse_args()
    scenes = [*BIG, *LOW] if options.scenes == ["toate"] else options.scenes
    if options.panou:
        return [web(scene) for scene in scenes]
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pages)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as play:
        browser = play.chromium.launch(args=ARGS)
        for scene in scenes:
            if scene == "cifre":
                digits(browser, server.server_address[1])
                continue
            big = scene in BIG
            if scene in LIVE and not options.cadre:
                live(browser, server.server_address[1], scene)
                continue
            if scene == "staff-hall" and not options.cadre:
                gif(shoot(browser, server.server_address[1], scene, [k / 48 for k in range(48)]), WEB / "staff-hall.gif")
                continue
            if scene.startswith("lumanare-") and not options.cadre:
                long = 44 if scene.endswith("gata") else 32
                gif(shoot(browser, server.server_address[1], scene, [k / long for k in range(long)]), WEB / f"{scene}.gif", panel=scene == "lumanare-2")
                continue
            count = options.cadre or PLAIN.get(scene) or (48 if big else 36)
            frames = shoot(browser, server.server_address[1], scene, [k / count for k in range(count)])
            if options.out:
                for k, frame in enumerate(frames):
                    frame.save(Path(options.out) / f"{scene}-{k:02d}.png")
                print(scene, count, "cadre", flush=True)
                continue
            film = FILMS / f"{scene}.webp"
            frames[0].save(film, save_all=True, append_images=frames[1:], duration=70 if big else 80, loop=0, quality=86 if big else 82, method=6, minimize_size=False)
            print(scene, film.stat().st_size // 1024, "KB", flush=True)
            if scene not in PLAIN:
                web(scene)
        browser.close()


if __name__ == "__main__":
    main()
