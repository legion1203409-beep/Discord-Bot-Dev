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
import threading
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
THREE = ROOT / "artifacts/status/node_modules/three"
FILMS = ROOT / "artifacts/api-server/assets/sali"
WEB = ROOT / "artifacts/status/public/sali"
TICKETS = ("general", "staff", "partnership", "help_report", "appeal")
BIG = (*TICKETS, "verify", "rules", "penalty", "invite", "idea")
LOW = ("respect", "chat", "voice", "ads", "safety", "crown", "ticket", "partner", "profile", "eye", "dice", "scroll", "hourglass", "lantern")
# Cadrul bun de arătat singur, când cineva a cerut mai puțină mișcare; la celelalte, al 20-lea.
STILL = {"general": 0, "staff": 0, "partnership": 0, "help_report": 0, "appeal": 0, "verify": 32, "rules": 30, "penalty": 36, "invite": 40, "idea": 38}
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
    page = browser.new_page(viewport={"width": 1040, "height": 360 if scene in BIG else 260})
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
            big = scene in BIG
            count = options.cadre or (48 if big else 36)
            frames = shoot(browser, server.server_address[1], scene, [k / count for k in range(count)])
            if options.out:
                for k, frame in enumerate(frames):
                    frame.save(Path(options.out) / f"{scene}-{k:02d}.png")
                print(scene, count, "cadre", flush=True)
                continue
            film = FILMS / f"{scene}.webp"
            frames[0].save(film, save_all=True, append_images=frames[1:], duration=70 if big else 80, loop=0, quality=86 if big else 82, method=6, minimize_size=False)
            print(scene, film.stat().st_size // 1024, "KB", flush=True)
            web(scene)
        browser.close()


if __name__ == "__main__":
    main()
