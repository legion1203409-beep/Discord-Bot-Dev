/**
 * Harta Regatului (/harta): insula 3D cu un loc pentru fiecare canal. Desenul
 * stă în world.js; aici sunt lista, cardul locului și butoanele. Fără WebGL
 * rămâne lista, care duce la aceleași canale.
 */
import "./map.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useHomes, type PublicHome } from "../../../hooks/public/use-homes";
import { HOME_LOGIN_URL, useMyHome, type Gift, type HomePart, type HomeStyle } from "../../../hooks/public/use-my-home";
import { TREASURE_LOGIN_URL, useTreasure } from "../../../hooks/public/use-treasure";
import { useMap } from "../../../hooks/public/use-map";
import { DISCORD_INVITE } from "../../../lib/public-constants";
import { DragonCard } from "./DragonCard";
import { armorFor, builtFor, dateLook, dragonState } from "./growth";
import { HomeCard } from "./HomeCard";
import { findHomes, homeText, mapHome, mapHomes, residentsOf } from "./homes";
import { agoText, boostText, fullness, growthText, nowText } from "./map-text";
import { KINGDOM, PLACE_NAMES } from "./places";
import { TREASURE_AT } from "./treasure";
import { ISLAND_NAMES } from "./village";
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
  const { homes, ready } = useHomes();
  const closed = map !== null && !map.enabled;
  // Ce ai schimbat tu acum (decor, daruri) se vede imediat, fără să refacem harta.
  const [fresh, setFresh] = useState<Record<string, Partial<PublicHome>>>({});
  const shown = useMemo(() => homes.map((home) => (fresh[home.id] ? { ...home, ...fresh[home.id] } : home)), [homes, fresh]);
  const residents = useMemo(() => (closed ? [] : residentsOf(shown)), [shown, closed]);
  const me = useMyHome();
  const hunt = useTreasure(map?.treasure?.id ?? null);
  const chestAt = (hunt.spot && TREASURE_AT[hunt.spot]) || null;
  const takeChest = async () => { if (hunt.spot && await hunt.open(hunt.spot)) world.current?.treasure(null, true); };
  const [note, setNote] = useState<string | null>(null);
  const isles = (residents.at(-1)?.isle ?? -1) + 1;
  // `spot`: pe ce insulă ești și ce casă e deschisă; null = ești în regat.
  const [spot, setSpot] = useState<{ isle: number; home: number | null } | null>(null);
  const [query, setQuery] = useState("");
  const neighbours = spot ? (query.trim() ? findHomes(residents, query) : residents.filter((home) => home.isle === spot.isle)) : [];
  const known = (map !== null || failed) && ready;
  const built = builtFor(map?.members ?? 0), armor = armorFor(map?.boosts ?? 0);
  const wyrm = dragonState(map?.boosts ?? 0), wyrmTag = map ? `nivel ${wyrm.level} · ${boostText(map.boosts)}` : null;
  const growth = map?.enabled ? growthText(map.members) : null;
  const latest = useRef({ places, chosen, hour, spot, shown, chestAt, takeChest, wyrmTag });
  latest.current = { places, chosen, hour, spot, shown, chestAt, takeChest, wyrmTag };
  const here = chosen ? live.get(chosen) : undefined;

  useEffect(() => {
    const before = document.title;
    document.title = "Harta Regatului Cenușii";
    return () => { document.title = before; };
  }, []);
  useEffect(() => {
    if (!known) return;
    try {
      world.current = createWorld(host.current!, pins.current!, {
        onChoose: (id) => { setChosen(id); if (id) setSpot(null); }, onFollow: (on) => { setFollow(on); if (on) setSpot(null); },
        onTreasure: () => void latest.current.takeChest(),
        onHome: (home, isle) => { setQuery(""); setChosen(null); setSpot((old) => ({ isle, home: old?.home === home ? null : home })); },
      }, { season, holiday, hour: latest.current.hour, built, armor, homes: mapHomes(closed ? [] : latest.current.shown) });
      world.current.update(latest.current.places);
      world.current.treasure(latest.current.chestAt);
      world.current.dragonTag(latest.current.wyrmTag);
      if (latest.current.chosen) world.current.choose(latest.current.chosen);
      if (latest.current.spot) world.current.visit(true, latest.current.spot.home, latest.current.spot.isle);
    } catch { setFlat(true); }
    return () => { world.current?.destroy(); world.current = null; setFollow(false); };
  }, [known, season, holiday, built, armor, homes, closed]);
  useEffect(() => { world.current?.setHour(hour); }, [hour]);
  useEffect(() => { world.current?.update(places); }, [places]);
  useEffect(() => { world.current?.treasure(chestAt); }, [chestAt]);
  useEffect(() => { world.current?.dragonTag(wyrmTag); }, [wyrmTag]);
  useEffect(() => { if (chosen || !latest.current.spot) world.current?.choose(chosen); }, [chosen]);
  useEffect(() => { if (spot) world.current?.visit(true, spot.home, spot.isle); }, [spot]);
  // Linkul „Vezi casa mea” de pe Discord deschide direct casa.
  const link = useRef(new URLSearchParams(window.location.search).get("casa"));
  useEffect(() => {
    if (link.current === "mea") { link.current = null; void openMine(true); }
    if (link.current === "eroare") { link.current = null; setNote("Conectarea n-a mers. Apasă iar pe „Casa mea”."); }
    // Doar la intrare; `openMine` citește mereu ce e nou.
  }, []);
  /** Casa ta: dacă nu ești conectat, te trimite întâi la Discord. */
  const [wanted, setWanted] = useState<string | null>(null);
  async function openMine(quiet = false) {
    setNote(null);
    const got = await me.load();
    if (got?.home?.hidden) setNote("Casa ta e ascunsă. O arăți din butonul „Casa mea” de pe Discord.");
    else if (got?.home) setWanted(got.home.id);
    else if (got) setNote(got.note ?? "Încă n-ai casă pe hartă.");
    else setWanted(quiet ? "ask" : "login");
  }
  useEffect(() => {
    if (!wanted || me.busy) return;
    if (wanted === "login") { setWanted(null); if (me.login === "out") window.location.assign(HOME_LOGIN_URL); return; }
    if (wanted === "ask") { setWanted(null); if (me.login === "out") setNote("Apasă pe „Casa mea” și conectează-te cu Discord."); return; }
    if (!known) return;
    const mine = residents.find((home) => home.id === wanted);
    setWanted(null);
    if (mine) { setChosen(null); setQuery(""); setSpot({ isle: mine.isle, home: mine.index }); }
    else setNote("Casa ta se ridică acum. Reîncarcă pagina peste un minut.");
  }, [wanted, me.busy, me.login, known, residents]);
  useEffect(() => { if (wanted === null && me.error && !spot) setNote(me.error); }, [me.error]);
  useEffect(() => { if (spot || chosen) setNote(null); }, [spot, chosen]);
  // Prima casă deschisă: aflăm cine ești, ca să știm ce butoane arătăm.
  const opened = spot?.home ?? null;
  useEffect(() => { if (opened !== null && me.login === "unknown" && !me.busy && !me.error) void me.load(); }, [opened, me.login, me.busy, me.error]);
  const restyle = (home: PublicHome, patch: Partial<PublicHome>) => {
    setFresh((old) => ({ ...old, [home.id]: { ...old[home.id], ...patch } }));
    const index = homes.findIndex((item) => item.id === home.id);
    if (index >= 0) world.current?.restyle(index, mapHome({ ...home, ...patch }));
  };
  const decorate = async (home: PublicHome, style: HomeStyle) => {
    if (!me.home) return;
    const tone = (from: HomeStyle) => Object.fromEntries((["roof", "flag", "light"] as HomePart[]).map((part) => [part, me.home!.options[part].find((item) => item.id === from[part])?.color ?? null]));
    const before = tone(me.home.style);
    restyle(home, tone(style));
    if (!(await me.decorate(style))) restyle(home, before);
  };
  const build = async (home: PublicHome, id: string) => {
    const got = await me.build(id);
    if (got?.home) restyle(home, { built: got.home.buildings.filter((item) => item.built).map((item) => item.id) });
  };
  const leaveGift = async (home: PublicHome, gift: Gift) => {
    if (await me.visit(home.id, gift)) restyle(home, { gifts: { torta: 0, floare: 0, ...home.gifts, [gift]: (home.gifts?.[gift] ?? 0) + 1 } });
  };
  useEffect(() => {
    const mine = link.current ? residents.find((home) => home.id === link.current) : undefined;
    if (!mine || !known) return;
    link.current = null;
    setSpot({ isle: mine.isle, home: mine.index });
  }, [residents, known]);
  const leave = () => { setSpot(null); setQuery(""); world.current?.zoom(0); };
  const stroll = (step: number) => { setQuery(""); setSpot((old) => ({ isle: ((old?.isle ?? 0) + step + isles) % isles, home: null })); };
  // Un loc scos din panou cât timp e deschis: cardul se închide.
  useEffect(() => { if (chosen && map && !live.has(chosen)) setChosen(null); }, [chosen, live, map]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { setChosen(null); setSpot(null); setQuery(""); world.current?.follow(false); world.current?.zoom(0); } };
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

  const pick = (id: string) => { setSpot(null); setChosen((old) => (old === id ? null : id)); };
  const home = spot && spot.home !== null ? residents.find((item) => item.index === spot.home) : undefined;
  return (
    <div className={`kmap${chosen ? " is-open" : ""}${flat ? " is-flat" : ""}${spot ? " is-visit" : ""}${(spot && spot.home !== null) || follow ? " is-house" : ""}${follow ? " is-wyrm" : ""}`} data-testid="kingdom-map">
      <div className="kmap-world" ref={host}><div className="kmap-pins" ref={pins} /></div>
      <header>
        <Link href="/server" className="kmap-back">Înapoi la server</Link>
        <h1>Harta Regatului</h1>
        <p role="status">{closed ? "Harta e închisă pentru moment." : note ?? (spot ? (home ? `${home.name}, nivelul ${home.level}. ${homeText(home)}.` : "Fiecare casă e a unui membru și crește cu nivelul lui. Apasă pe una.") : party ? "Cineva tocmai a dat boost! Dragonul sărbătorește." : nowText(map, failed, PLACE_NAMES))}</p>
        {growth ? <p className="kmap-level">{growth.title}</p> : null}
        {!spot && !closed && (map?.treasure || hunt.said) ? (
          <div className="kmap-hunt" data-testid="map-treasure">
            <strong>{hunt.said ? "Comoara" : "O comoară e ascunsă pe insulă"}</strong>
            <span role="status">{hunt.said ?? map?.treasure?.hint}</span>
            {hunt.login === "out" && map?.treasure ? <a href={TREASURE_LOGIN_URL}>Conectează-te ca s-o poți vedea</a> : null}
          </div>
        ) : null}
        {flat ? <p>Browserul tău nu poate desena harta 3D, dar locurile din listă te duc pe canale.</p> : null}
      </header>
      {spot ? (
        <nav className="kmap-list kmap-homes" aria-label="Casele membrilor" data-testid="map-homes">
          <h2>Cartierul</h2>
          <div className="kmap-isle">
            <button type="button" aria-label="Insula dinainte" disabled={isles < 2} onClick={() => stroll(-1)}>‹</button>
            <span>Insula {ISLAND_NAMES[spot.isle]}<small>{spot.isle + 1} din {isles}</small></span>
            <button type="button" aria-label="Insula următoare" disabled={isles < 2} onClick={() => stroll(1)}>›</button>
          </div>
          <input type="search" value={query} placeholder="Caută un membru" aria-label="Caută casa unui membru" onChange={(event) => setQuery(event.target.value)} data-testid="map-home-search" />
          <div className="kmap-rows">
            {neighbours.map((item) => (
              <button key={item.id} type="button" aria-pressed={spot.home === item.index} onClick={() => setSpot({ isle: item.isle, home: spot.home === item.index ? null : item.index })}>
                <span>{item.name}</span><em>nivel {item.level}</em><small>{homeText(item)}</small>
              </button>
            ))}
            {neighbours.length ? null : <p>Nu găsesc pe nimeni cu numele ăsta.</p>}
          </div>
        </nav>
      ) : places.length ? (
        <nav className="kmap-list" aria-label="Locurile de pe hartă">
          <h2>Unde se vorbește</h2>
          <div className="kmap-rows">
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
              <button type="button" className="kmap-wyrm-row" onClick={() => world.current?.follow(true)} data-testid="map-dragon-row"><span>Dragonul, nivelul {wyrm.level}</span><em>{boostText(map?.boosts ?? 0)}</em><i style={{ "--w": `${wyrm.done}%` } as React.CSSProperties} /></button>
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
      {follow && map ? <DragonCard boosts={map.boosts} onClose={() => world.current?.follow(false)} /> : null}
      {spot && home ? <HomeCard key={home.id} home={home} me={me} now={now} onClose={() => setSpot({ isle: home.isle, home: null })} onDecorate={(style) => void decorate(home, style)} onBuild={(id) => void build(home, id)} onVisit={(gift) => void leaveGift(home, gift)} /> : null}
      <div className="kmap-bar">
        <a className="kmap-cta" href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">Intră pe server</a>
        {flat ? null : (
          <>
            {isles ? <button type="button" className="kmap-cartier" onClick={() => (spot ? leave() : (setChosen(null), setSpot({ isle: 0, home: null })))} data-testid="map-cartier">{spot ? "Înapoi la regat" : "Casele membrilor"}</button> : null}
            {map && !closed ? <button type="button" className="kmap-mine" disabled={me.busy} onClick={() => void openMine()} data-testid="map-mine">Casa mea</button> : null}
            <button type="button" className="kmap-dragon" aria-pressed={follow} onClick={() => world.current?.follow(!follow)} data-testid="map-dragon">Dragonul</button>
            <div className="kmap-zoom">
              <button type="button" aria-label="Apropie" onClick={() => world.current?.zoom(1)}>+</button>
              <button type="button" aria-label="Depărtează" onClick={() => world.current?.zoom(-1)}>−</button>
              <button type="button" onClick={() => { setChosen(null); leave(); }}>Tot regatul</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
