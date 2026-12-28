/**
 * Harta Regatului (/harta): insula 3D cu un loc pentru fiecare canal. Desenul
 * stă în world.js; aici sunt lista, cardul locului și butoanele. Fără WebGL
 * rămâne lista, care duce la aceleași canale.
 */
import "./map.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useMap } from "../../../hooks/public/use-map";
import { DISCORD_INVITE } from "../../../lib/public-constants";
import { armorFor, builtFor, dateLook } from "./growth";
import { agoText, fullness, growthText, nowText } from "./map-text";
import { KINGDOM, PLACE_NAMES } from "./places";
import { createWorld, type KingdomWorld } from "./world";

const NONE: never[] = [];

export function MapPage() {
  const { map, failed } = useMap();
  const host = useRef<HTMLDivElement>(null);
  const pins = useRef<HTMLDivElement>(null);
  const world = useRef<KingdomWorld | null>(null);
  const boost = useRef<number | null | undefined>(undefined);
  const [chosen, setChosen] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const [flat, setFlat] = useState(false);
  const [party, setParty] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const places = map?.places ?? NONE;
  const live = useMemo(() => new Map(places.map((place) => [place.id, place])), [places]);
  const place = KINGDOM.find((item) => item.id === chosen);
  // Anotimpul și ora sunt cele din România; ce s-a construit ține de membri, armura dragonului de boosturi.
  const minute = Math.floor(now / 60_000);
  const { season, holiday, hour } = useMemo(() => dateLook(new Date(minute * 60_000)), [minute]);
  const known = map !== null || failed;
  const built = builtFor(map?.members ?? 0), armor = armorFor(map?.boosts ?? 0);
  const growth = map?.enabled ? growthText(map.members, map.boosts) : null;
  const latest = useRef({ places, chosen, hour });
  latest.current = { places, chosen, hour };
  const here = chosen ? live.get(chosen) : undefined;

  useEffect(() => {
    const before = document.title;
    document.title = "Harta Regatului Cenușii";
    return () => { document.title = before; };
  }, []);
  useEffect(() => {
    if (!known) return;
    try {
      world.current = createWorld(host.current!, pins.current!, { onChoose: setChosen, onFollow: setFollow }, { season, holiday, hour: latest.current.hour, built, armor });
      world.current.update(latest.current.places);
      if (latest.current.chosen) world.current.choose(latest.current.chosen);
    } catch { setFlat(true); }
    return () => { world.current?.destroy(); world.current = null; setFollow(false); };
  }, [known, season, holiday, built, armor]);
  useEffect(() => { world.current?.setHour(hour); }, [hour]);
  useEffect(() => { world.current?.update(places); }, [places]);
  useEffect(() => { world.current?.choose(chosen); }, [chosen]);
  // Un loc scos din panou cât timp e deschis: cardul se închide.
  useEffect(() => { if (chosen && map && !live.has(chosen)) setChosen(null); }, [chosen, live, map]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { setChosen(null); world.current?.follow(false); } };
    window.addEventListener("keydown", close);
    return () => { window.clearInterval(timer); window.removeEventListener("keydown", close); };
  }, []);
  // Dragonul sărbătorește un boost dat cât te uiți la hartă.
  useEffect(() => {
    if (!map) return;
    const last = boost.current;
    boost.current = map.boostAt;
    if (last === undefined || !map.boostAt || map.boostAt === last) return;
    world.current?.celebrate();
    setParty(true);
    const timer = window.setTimeout(() => setParty(false), 9_000);
    return () => window.clearTimeout(timer);
  }, [map?.boostAt, map === null]);

  const pick = (id: string) => setChosen((old) => (old === id ? null : id));
  const closed = map !== null && !map.enabled;
  return (
    <div className={`kmap${chosen ? " is-open" : ""}${flat ? " is-flat" : ""}`} data-testid="kingdom-map">
      <div className="kmap-world" ref={host}><div className="kmap-pins" ref={pins} /></div>
      <header>
        <Link href="/server" className="kmap-back">Înapoi la server</Link>
        <h1>Harta Regatului</h1>
        <p role="status">{closed ? "Harta e închisă pentru moment." : party ? "Cineva tocmai a dat boost! Dragonul sărbătorește." : nowText(map, failed, PLACE_NAMES)}</p>
        {growth ? <p className="kmap-level">{growth.title}</p> : null}
        {flat ? <p>Browserul tău nu poate desena harta 3D, dar locurile din listă te duc pe canale.</p> : null}
      </header>
      {places.length ? (
        <nav className="kmap-list" aria-label="Locurile de pe hartă">
          <h2>Unde se vorbește</h2>
          <div>
            {KINGDOM.filter((item) => live.has(item.id)).map((item) => {
              const at = live.get(item.id)!;
              return (
                <button key={item.id} type="button" aria-pressed={chosen === item.id} onClick={() => pick(item.id)} data-testid={`map-row-${item.id}`}>
                  <span>{item.name}</span><em>{item.voice ? `${at.people} pe voce` : at.messages}</em>
                  <i style={{ "--w": `${fullness(at, item.voice)}%` } as React.CSSProperties} />
                </button>
              );
            })}
          </div>
          {growth ? (
            <section className="kmap-grow" data-testid="map-growth">
              <strong>{growth.title}</strong>
              <i style={{ "--w": `${growth.done}%` } as React.CSSProperties} />
              <p>{growth.next}</p>
              <p>{growth.dragon}</p>
            </section>
          ) : null}
        </nav>
      ) : null}
      {place && here ? (
        <section className="kmap-card" aria-label={place.name} data-testid="map-card">
          <h2>{place.name}</h2>
          <p className="kmap-chan">{here.channel}</p>
          <p>{place.text}</p>
          {place.voice ? (
            <dl><div><dd>{here.people}</dd><dt>{here.people === 1 ? "om pe voce acum" : "oameni pe voce acum"}</dt></div></dl>
          ) : (
            <dl>
              <div><dd>{here.messages}</dd><dt>mesaje în ultima oră</dt></div>
              <div><dd>{here.people}</dd><dt>au scris în ultimele 30 min</dt></div>
              <div><dd>{agoText(here.lastAt, now)}</dd><dt>de la ultimul mesaj</dt></div>
            </dl>
          )}
          <div className="kmap-go">
            <a href={here.url} target="_blank" rel="noopener noreferrer" data-testid="map-open">Deschide canalul</a>
            <button type="button" onClick={() => setChosen(null)}>Înapoi</button>
          </div>
          <p className="kmap-join">Nu ești pe server? <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">Intră întâi aici</a>.</p>
        </section>
      ) : null}
      <div className="kmap-bar">
        <a className="kmap-cta" href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">Intră pe server</a>
        {flat ? null : (
          <>
            <button type="button" className="kmap-dragon" aria-pressed={follow} onClick={() => world.current?.follow(!follow)} data-testid="map-dragon">Urmărește dragonul</button>
            <div className="kmap-zoom">
              <button type="button" aria-label="Apropie" onClick={() => world.current?.zoom(1)}>+</button>
              <button type="button" aria-label="Depărtează" onClick={() => world.current?.zoom(-1)}>−</button>
              <button type="button" onClick={() => { setChosen(null); world.current?.zoom(0); }}>Tot regatul</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
