"""
Desenează insignele realizărilor: câte una pentru fiecare, tot mai bogate pe treaptă
(bronz, argint, aur, jar, legendar). Le scrie în assets/achievement-<id>.png.

Ai nevoie de: pip install cairosvg, fontul Cinzel ExtraBold instalat în sistem și
pachetul npm lucide-static despachetat (calea în ICONS). Rulare:
  python3 scripts/achievement-badges.py lista.json assets
unde lista.json are [{"id", "metric", "goal"}] din src/bot/achievements-core.ts.
"""
import json, math, re, sys
import cairosvg

ICONS = "/tmp/badgegen/lucide-static-1.93.0/package/icons"  # calea unde ai despachetat lucide-static
SIZE = 400

# id -> (iconiță, legendă mică, valoare mare)
SPEC = {
 "nivel_5": ("sword", "NIVEL", "5"), "nivel_10": ("swords", "NIVEL", "10"), "nivel_15": ("anvil", "NIVEL", "15"),
 "nivel_25": ("shield", "NIVEL", "25"), "nivel_40": ("axe", "NIVEL", "40"), "nivel_50": ("flame", "NIVEL", "50"),
 "nivel_75": ("mountain", "NIVEL", "75"), "nivel_100": ("crown", "NIVEL", "100"),
 "mesaje_10": ("message-circle", "MESAJE", "10"), "mesaje_100": ("message-square", "MESAJE", "100"),
 "mesaje_500": ("messages-square", "MESAJE", "500"), "mesaje_1000": ("megaphone", "MESAJE", "1K"),
 "mesaje_5000": ("book-open", "MESAJE", "5K"), "mesaje_10000": ("scroll", "MESAJE", "10K"), "mesaje_25000": ("bell", "MESAJE", "25K"),
 "voice_60": ("headphones", "ORE VOICE", "1"), "voice_300": ("volume-2", "ORE VOICE", "5"), "voice_600": ("moon", "ORE VOICE", "10"),
 "voice_1800": ("moon-star", "ORE VOICE", "30"), "voice_6000": ("landmark", "ORE VOICE", "100"), "voice_30000": ("eye", "ORE VOICE", "500"),
 "streak_3": ("sparkles", "LA RÂND", "3"), "streak_7": ("flame", "LA RÂND", "7"), "streak_14": ("flame-kindling", "LA RÂND", "14"),
 "streak_30": ("sun", "LA RÂND", "30"), "streak_100": ("zap", "LA RÂND", "100"),
 "activ_30": ("calendar", "ZILE ACTIVE", "30"), "activ_100": ("calendar-check", "ZILE ACTIVE", "100"), "activ_365": ("hourglass", "ZILE ACTIVE", "365"),
 "invitatii_1": ("link", "MEMBRI", "1"), "invitatii_5": ("mail", "MEMBRI", "5"), "invitatii_10": ("handshake", "MEMBRI", "10"), "invitatii_25": ("users", "MEMBRI", "25"),
 "zile_30": ("sunrise", "ÎN REGAT", "30 ZILE"), "zile_180": ("sun-moon", "ÎN REGAT", "6 LUNI"), "zile_365": ("castle", "ÎN REGAT", "1 AN"), "zile_730": ("medal", "ÎN REGAT", "2 ANI"),
 "boost": ("gem", "", "BOOST"), "podium": ("trophy", "LUNA", "TOP 3"), "podium_1": ("award", "LUNA", "#1"),
 "zi_100_mesaje": ("zap", "MESAJE / ZI", "100"), "zi_300_mesaje": ("tornado", "MESAJE / ZI", "300"),
 "zi_3h_voice": ("sunset", "ORE / ZI", "3"), "zi_8h_voice": ("star", "ORE / ZI", "8"),
 "secret_bufnita": ("bird", "SECRET", "3:00"), "secret_zori": ("alarm-clock", "SECRET", "5:00"),
 "secret_an_nou": ("party-popper", "SECRET", "1 IAN"), "secret_craciun": ("tree-pine", "SECRET", "25 DEC"),
 "secret_halloween": ("ghost", "SECRET", "31 OCT"), "secret_ziua_regatului": ("cake", "SECRET", "ZIUA"),
 "secret_maraton": ("mic", "SECRET", "12 ORE"), "secret_potop": ("cloud-lightning", "SECRET", "500"),
 "secret-locked": ("lock", "SECRET", "???"),
}

TIERS = {
  1: dict(name="bronz",    rim=("#5a2f15", "#d08a4f", "#f3c08a", "#7a4220"), icon="#f6d2ad", glow="#c46a2c", label="#fbe0c4", cap="#d9a57a", disc=("#3b2216", "#120b08")),
  2: dict(name="argint",   rim=("#3f454d", "#c9d1da", "#ffffff", "#5c636c"), icon="#f4f7fa", glow="#9fb3c8", label="#ffffff", cap="#c7d0da", disc=("#2a2c33", "#0d0e12")),
  3: dict(name="aur",      rim=("#6a4708", "#ffd76a", "#fff3c0", "#8f6312"), icon="#fff1c4", glow="#e0a52c", label="#fff6d8", cap="#f0cd7a", disc=("#3a2a10", "#120c05")),
  4: dict(name="jar",      rim=("#6e1d0b", "#ff8a3d", "#ffe0a0", "#a8390f"), icon="#ffe7bd", glow="#ff6a2a", label="#fff0d6", cap="#ffb98a", disc=("#43170c", "#140705")),
  5: dict(name="legendar", rim=("#3a1366", "#b77dff", "#ffe2a8", "#6b2fb0"), icon="#fff3d6", glow="#b96bff", label="#ffffff", cap="#e6c6ff", disc=("#2c1046", "#0c0516")),
  6: dict(name="secret",   rim=("#061517", "#2fd6c8", "#d7fff9", "#0f4d4a"), icon="#cffff7", glow="#22e3d2", label="#f0fffd", cap="#7ef2e6", disc=("#0c2a2c", "#020809")),
  7: dict(name="ascuns",   rim=("#0b0f11", "#3b4a4d", "#8fa4a7", "#1a2427"), icon="#7c8f92", glow="#2a6a66", label="#9fb3b5", cap="#5f7578", disc=("#121a1c", "#05090a")),
}

def icon_paths(name):
    svg = open(f"{ICONS}/{name}.svg").read()
    body = svg[svg.index(">", svg.index("<svg")) + 1: svg.rindex("</svg>")]
    return re.sub(r"<!--.*?-->", "", body, flags=re.S).strip()

def star_rays(count, r_in, r_out, fill, opacity):
    pts = []
    for i in range(count * 2):
        a = math.pi * i / count - math.pi / 2
        r = r_out if i % 2 == 0 else r_in
        pts.append(f"{200 + r * math.cos(a):.1f},{200 + r * math.sin(a):.1f}")
    return f'<polygon points="{" ".join(pts)}" fill="{fill}" opacity="{opacity}"/>'

def beads(count, r, size, fill, stroke):
    out = []
    for i in range(count):
        a = 2 * math.pi * i / count - math.pi / 2
        out.append(f'<circle cx="{200 + r * math.cos(a):.1f}" cy="{200 + r * math.sin(a):.1f}" r="{size}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>')
    return "".join(out)

def badge_svg(icon, caption, value, tier):
    t = TIERS[tier]
    r0, r1, r2, r3 = t["rim"]
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" viewBox="0 0 400 400">',
      "<defs>",
      f'<linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{r2}"/><stop offset=".35" stop-color="{r1}"/><stop offset=".7" stop-color="{r3}"/><stop offset="1" stop-color="{r0}"/></linearGradient>',
      f'<linearGradient id="rim2" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{r1}"/><stop offset=".5" stop-color="{r0}"/><stop offset="1" stop-color="{r2}"/></linearGradient>',
      f'<radialGradient id="disc" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="{t["disc"][0]}"/><stop offset="1" stop-color="{t["disc"][1]}"/></radialGradient>',
      f'<radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="{t["glow"]}" stop-opacity=".55"/><stop offset=".6" stop-color="{t["glow"]}" stop-opacity=".18"/><stop offset="1" stop-color="{t["glow"]}" stop-opacity="0"/></radialGradient>',
      f'<radialGradient id="inner" cx=".5" cy=".42" r=".5"><stop offset="0" stop-color="{t["glow"]}" stop-opacity=".32"/><stop offset="1" stop-color="{t["glow"]}" stop-opacity="0"/></radialGradient>',
      f'<radialGradient id="ray" cx=".5" cy=".5" r=".5"><stop offset=".55" stop-color="{r1}" stop-opacity=".9"/><stop offset="1" stop-color="{r1}" stop-opacity="0"/></radialGradient>',
      "</defs>"]
    # Aura și raze: treptele mari strălucesc mai tare.
    if tier >= 3 and tier != 7:
        parts.append('<circle cx="200" cy="200" r="196" fill="url(#glow)"/>')
    if tier == 3:
        parts.append(star_rays(16, 150, 188, "url(#ray)", .85))
    if tier in (4, 5):
        parts.append(star_rays(24, 150, 196, "url(#ray)", .9))
        parts.append(star_rays(12, 150, 176, r2, .35))
    if tier == 6:
        parts.append(star_rays(8, 120, 198, "url(#ray)", .55))
    # Inelul exterior.
    parts.append(f'<circle cx="200" cy="200" r="152" fill="url(#rim)" stroke="{r0}" stroke-width="3"/>')
    parts.append(f'<circle cx="200" cy="200" r="141" fill="none" stroke="url(#rim2)" stroke-width="6"/>')
    if 2 <= tier <= 5:
        parts.append(beads(16 if tier < 5 else 24, 146, 4.2 if tier < 5 else 3.6, r2, r0))
    # Discul.
    parts.append(f'<circle cx="200" cy="200" r="128" fill="url(#disc)" stroke="{r0}" stroke-width="3"/>')
    parts.append('<circle cx="200" cy="200" r="128" fill="url(#inner)"/>')
    parts.append(f'<circle cx="200" cy="200" r="117" fill="none" stroke="{r1}" stroke-opacity=".45" stroke-width="1.6" stroke-dasharray="{"2 6" if tier < 3 else "none"}"/>')
    if tier == 5:
        parts.append(f'<circle cx="200" cy="200" r="110" fill="none" stroke="{r2}" stroke-opacity=".35" stroke-width="1"/>')
    # Iconița: întâi o umbră caldă, apoi linia.
    paths = icon_paths(icon)
    s = 4.6
    tx, ty = 200 - 12 * s, (158 if value else 200) - 12 * s
    for width, color, op in ((3.0, t["glow"], .35), (2.2, "#000000", .5), (1.55, t["icon"], 1)):
        parts.append(f'<g transform="translate({tx:.1f},{ty:.1f}) scale({s})" fill="none" stroke="{color}" stroke-opacity="{op}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round">{paths}</g>')
    # Valoarea și legenda.
    if value:
        size = 56 if len(value) <= 3 else 44 if len(value) <= 5 else 34
        y = 262 if caption else 255
        parts.append(f'<text x="200" y="{y + 2}" text-anchor="middle" font-family="Cinzel" font-weight="800" font-size="{size}" fill="#000000" fill-opacity=".55">{value}</text>')
        parts.append(f'<text x="200" y="{y}" text-anchor="middle" font-family="Cinzel" font-weight="800" font-size="{size}" fill="{t["label"]}">{value}</text>')
    if caption:
        parts.append(f'<text x="200" y="290" text-anchor="middle" font-family="Cinzel" font-weight="800" font-size="19" fill="{t["cap"]}">{caption}</text>')
    # Coroane și gemuri, sus pe treptele mari.
    if tier == 4:
        parts.append(f'<polygon points="200,38 216,58 200,78 184,58" fill="#ff5a2a" stroke="{r2}" stroke-width="3"/><polygon points="200,46 208,58 200,70 192,58" fill="#ffd0a0" opacity=".7"/>')
    if tier in (6, 7):
        runes = "".join(
            f'<rect x="{200 + 160 * math.cos(2 * math.pi * i / 12 - math.pi / 2) - 4:.1f}" y="{200 + 160 * math.sin(2 * math.pi * i / 12 - math.pi / 2) - 4:.1f}" width="8" height="8" transform="rotate(45 {200 + 160 * math.cos(2 * math.pi * i / 12 - math.pi / 2):.1f} {200 + 160 * math.sin(2 * math.pi * i / 12 - math.pi / 2):.1f})" fill="{r1}" opacity="{.9 if tier == 6 else .4}"/>'
            for i in range(12))
        parts.append(runes)
        parts.append(f'<path d="M168 52 Q200 26 232 52 Q200 78 168 52 Z" fill="{t["disc"][1]}" stroke="{r1}" stroke-width="3"/><circle cx="200" cy="52" r="8" fill="{r2 if tier == 6 else r3}"/>')
    if tier == 5:
        parts.append(f'<path d="M160 70 L172 36 L188 58 L200 28 L212 58 L228 36 L240 70 Z" fill="url(#rim)" stroke="{r0}" stroke-width="3" stroke-linejoin="round"/>')
        parts.append(f'<circle cx="200" cy="28" r="5" fill="#ff5a7a" stroke="{r2}" stroke-width="2"/><circle cx="172" cy="36" r="4" fill="#7fd3ff"/><circle cx="228" cy="36" r="4" fill="#7fd3ff"/>')
    parts.append("</svg>")
    return "".join(parts)

def tiers_by_chain(achievements):
    """Treapta fiecărei realizări: în același lanț (aceeași măsură), crește de la bronz la legendar."""
    chains = {}
    out = {}
    for a in achievements:
        if a["id"].startswith("secret_"):
            out[a["id"]] = 6
        else:
            chains.setdefault(a["metric"], []).append(a)
    for metric, items in chains.items():
        items.sort(key=lambda a: a["goal"] if metric != "monthlyPlace" else -a["goal"])
        n = len(items)
        for i, a in enumerate(items):
            if metric == "boost": tier = 4
            elif metric == "monthlyPlace": tier = 4 if a["goal"] > 1 else 5
            elif n == 1: tier = 3
            elif n == 2: tier = 3 if i == 0 else 5
            else: tier = 1 + round(i * 4 / (n - 1))
            out[a["id"]] = tier
    return out

if __name__ == "__main__":
    achievements = json.load(open(sys.argv[1]))
    out_dir = sys.argv[2]
    tiers = tiers_by_chain(achievements)
    for a in achievements:
        icon, caption, value = SPEC[a["id"]]
        svg = badge_svg(icon, caption, value, tiers[a["id"]])
        cairosvg.svg2png(bytestring=svg.encode(), write_to=f"{out_dir}/achievement-{a['id']}.png", output_width=384, output_height=384)
    # Insigna pe care o vede cine n-a descoperit încă un secret.
    icon, caption, value = SPEC["secret-locked"]
    cairosvg.svg2png(bytestring=badge_svg(icon, caption, value, 7).encode(), write_to=f"{out_dir}/achievement-secret-locked.png", output_width=384, output_height=384)
    json.dump(tiers, open(f"{out_dir}/tiers.json", "w"), indent=1)
    print(len(achievements), "insigne")
