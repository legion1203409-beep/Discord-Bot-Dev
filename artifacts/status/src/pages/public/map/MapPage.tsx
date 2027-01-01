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
import { useWalkers } from "../../../hooks/public/use-walkers";
import { QUEST_LOGIN_URL, useQuests } from "../../../hooks/public/use-quests";
import { DISCORD_INVITE } from "../../../lib/public-constants";
import { DragonCard } from "./DragonCard";
import { armorFor, builtFor, dateLook, dragonState } from "./growth";
import { HomeCard } from "./HomeCard";
import { findHomes, giftText, homeText, mapHome, mapHomes, residentsOf } from "./homes";
import { agoText, boostText, fullness, growthText, nowText } from "./map-text";
import { HINTS, PlayPanel, ResultCard, TOUCH, TodoList, type Result } from "./Play";
import { KINGDOM, PLACE_NAMES } from "./places";
import { RING_COUNT, SPARKS, timeText } from "./quests";
import { TREASURE_AT } from "./treasure";
import { ISLAND_NAMES } from "./village";
import { createWorld, type KingdomWorld, type MapMode, type RideNews } from "./world";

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
  // Jocurile: plimbarea cu scântei și zborul pe dragon.
  const quests = useQuests(Boolean(map?.quests), minute * 60_000);
  const [mode, setMode] = useState<MapMode>("map");
  const [near, setNear] = useState<string | null>(null);
  const [door, setDoor] = useState<number | null>(null);
  const walkers = useWalkers({ count: closed ? null : map?.walkers ?? null, walking: mode === "walk", where: () => world.current?.where() ?? null, onPeople: (list) => world.current?.crowd(list) });
  const [tab, setTab] = useState<"todo" | "places">("todo");
  const [result, setResult] = useState<Result | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const clock = useRef<HTMLParagraphElement>(null), power = useRef<HTMLElement>(null);
  const latest = useRef({ places, chosen, hour, spot, shown, chestAt, takeChest, wyrmTag, quests, mode, closed });
  latest.current = { places, chosen, hour, spot, shown, chestAt, takeChest, wyrmTag, quests, mode, closed };
  const onSpark = (index: number) => {
    if (latest.current.quests.spark(index) < SPARKS) return;
    setResult({ kind: "scantei" });
    latest.current.quests.finish("scantei");
  };
  /** Ceasul zborului se scrie direct în pagină: de zece ori pe secundă ar fi prea des pentru React. */
  const onRide = (news: RideNews) => {
    if (clock.current) clock.current.textContent = news.at === "wait" ? "Treci prin inelul aprins ca să pornească ceasul." : `Inelul ${Math.min(RING_COUNT, news.ring + 1)} din ${RING_COUNT}, ${timeText(news.ms)}`;
    power.current?.style.setProperty("--w", `${Math.round(news.power * 100)}%`);
    if (news.at !== "done") return;
    setResult({ kind: "zbor", ms: news.ms, best: news.ms <= (latest.current.quests.progress.flight ?? Infinity) });
    latest.current.quests.finish("zbor", news.ms);
  };
  const here = chosen ? live.get(chosen) : undefined;
  // Când se schimbă ceva din ele, harta se desenează din nou; cât te plimbi sau zbori, așteaptă să termini.
  const newest = useMemo(() => ({ season, holiday, built, armor, homes, closed }), [season, holiday, built, armor, homes, closed]);
  const drawn = useRef(newest);
  if (mode === "map") drawn.current = newest;
  const scene = drawn.current;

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
        onMode: (next) => { setMode(next); setNear(null); if (next !== "ride") setResult(null); }, onNear: setNear, onDoor: setDoor, onSpark, onRide,
        onHome: (home, isle) => { setQuery(""); setChosen(null); setSpot((old) => ({ isle, home: old?.home === home ? null : home })); },
      }, { season: scene.season, holiday: scene.holiday, hour: latest.current.hour, built: scene.built, armor: scene.armor, homes: mapHomes(scene.closed ? [] : latest.current.shown) });
      world.current.update(latest.current.places);
      world.current.treasure(latest.current.chestAt);
      world.current.dragonTag(latest.current.wyrmTag);
      if (latest.current.chosen) world.current.choose(latest.current.chosen);
      if (latest.current.spot) world.current.visit(true, latest.current.spot.home, latest.current.spot.isle);
    } catch { setFlat(true); }
    return () => { world.current?.destroy(); world.current = null; setFollow(false); };
  }, [known, scene]);
  // Scânteile se pun puțin mai târziu, ca harta să apară repede.
  const { day, progress } = quests;
  useEffect(() => {
    if (!known) return;
    const timer = window.setTimeout(() => world.current?.quest(day, latest.current.closed ? null : progress.got), latest.current.mode === "walk" ? 0 : 1_500);
    return () => window.clearTimeout(timer);
  }, [known, scene, day, progress.got]);
  const start = (what: "walk" | "ride") => { setChosen(null); setSpot(null); setQuery(""); setNote(null); setResult(null); quests.seen(); world.current?.[what](true); };
  // Cine e conectat are „Du-mă acasă” și poate lăsa flori la vecini fără să se oprească din mers.
  useEffect(() => { if (mode === "walk" && me.login === "unknown" && !me.busy && !me.error) void me.load(); }, [mode, me.login, me.busy, me.error]);
  const myHome = me.home ? residents.find((item) => item.id === me.home!.id) : undefined;
  const doorHome = mode === "walk" && door !== null ? residents.find((item) => item.index === door) : undefined;
  const stop = () => { setResult(null); world.current?.walk(false); world.current?.ride(false); };
  // Cum te miști: la început o dată, apoi la fiecare plimbare și zbor.
  useEffect(() => {
    if (!known || flat) return;
    if (mode === "map") { try { if (localStorage.getItem("harta-miscare")) return; localStorage.setItem("harta-miscare", "1"); } catch { return; } }
    setHint(HINTS[mode]);
    const timer = window.setTimeout(() => setHint(null), mode === "map" ? 9_000 : 7_000);
    return () => { window.clearTimeout(timer); setHint(null); };
  }, [mode, known, flat]);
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
    const tone = (from: HomeStyle): Partial<PublicHome> => ({ model: from.model, ...Object.fromEntries((["roof", "flag", "light"] as HomePart[]).map((part) => [part, me.home!.options[part].find((item) => item.id === from[part])?.color ?? null])) });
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
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { setChosen(null); setSpot(null); setQuery(""); setResult(null); world.current?.walk(false); world.current?.ride(false); world.current?.follow(false); world.current?.zoom(0); } };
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
    <div className={`kmap${chosen ? " is-open" : ""}${flat ? " is-flat" : ""}${spot ? " is-visit" : ""}${(spot && spot.home !== null) || follow ? " is-house" : ""}${follow ? " is-wyrm" : ""}${mode === "map" ? "" : ` is-play is-${mode}`}`} data-testid="kingdom-map">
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
        {quests.news && !result && !spot && mode === "map" ? (
          <div className="kmap-hunt" data-testid="map-prize">
            <strong>{quests.news.kind === "scantei" ? "Scânteile pierdute" : "Zbor pe dragon"}</strong>
            <span role="status">{quests.news.login ? "Ai terminat, dar premiul încă te așteaptă." : quests.news.text}</span>
            {quests.news.login ? <a href={QUEST_LOGIN_URL}>Conectează-te cu Discord ca să-l iei</a> : null}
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
        <nav className="kmap-list" aria-label="Ce poți face și unde se vorbește">
          {flat ? <h2>Unde se vorbește</h2> : (
            <div className="kmap-pick" role="group" aria-label="Ce arată lista">
              <button type="button" aria-pressed={tab === "todo"} onClick={() => setTab("todo")} data-testid="map-tab-todo">De făcut</button>
              <button type="button" aria-pressed={tab === "places"} onClick={() => setTab("places")} data-testid="map-tab-places">Unde se vorbește</button>
            </div>
          )}
          <div className="kmap-shelf">
            {flat ? null : (
              <div className={`kmap-rows kmap-todo${tab === "todo" ? "" : " is-away"}`}>
                <TodoList map={map} progress={progress} isles={isles} onWalk={() => start("walk")} onRide={() => start("ride")} onHome={() => void openMine()} onHomes={() => { setChosen(null); setSpot({ isle: 0, home: null }); }} />
              </div>
            )}
            <div className={`kmap-rows${tab === "places" || flat ? "" : " is-away"}`}>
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
      {mode !== "map" ? (
        <PlayPanel mode={mode} got={progress.got.length} clock={clock} power={power} onStop={stop} live={(
          <div className="kmap-live">
            {map?.walkers != null ? <span role="status">{walkers.others ? `Mai ${walkers.others === 1 ? "e un om" : `sunt ${walkers.others} oameni`} pe hartă.` : "Acum ești singur pe hartă."}{walkers.name ? ` Ei te văd ca ${walkers.name}.` : ""}</span> : null}
            {map?.walkers != null ? <button type="button" onClick={() => { walkers.wave(); world.current?.wave(); }} data-testid="map-wave">👋 Salută</button> : null}
            {myHome ? <button type="button" onClick={() => { if (!world.current?.goHome(myHome.index)) setSpot({ isle: myHome.isle, home: myHome.index }); }} data-testid="map-go-home">Du-mă acasă</button> : null}
          </div>
        )}>
          {hunt.said ?? (map?.treasure ? <>Comoara zilei: „{map.treasure.hint}”{hunt.login === "out" ? <> <a href={TREASURE_LOGIN_URL}>Conectează-te ca să vezi cufărul</a></> : null}</> : null)}
        </PlayPanel>
      ) : null}
      {mode === "walk" && near && live.has(near) && !result ? (
        <div className="kmap-near" data-testid="map-near"><b>{PLACE_NAMES[near]}</b><span>{live.get(near)!.channel}</span><a href={live.get(near)!.url} target="_blank" rel="noopener noreferrer">Deschide canalul</a></div>
      ) : null}
      {doorHome && !result ? (
        <div className="kmap-near" data-testid="map-door">
          <b>{doorHome.id === me.home?.id ? "Casa ta" : `Casa: ${doorHome.name}`}</b><span>{me.error ?? `Nivelul ${doorHome.level}. ${giftText(doorHome.gifts)}`}</span>
          {doorHome.id === me.home?.id ? <button type="button" onClick={() => setSpot({ isle: doorHome.isle, home: doorHome.index })}>Intră</button>
            : me.login === "out" ? <a href={HOME_LOGIN_URL}>Conectează-te</a>
              : <button type="button" disabled={me.busy || me.visited.includes(doorHome.id)} onClick={() => void leaveGift(doorHome, "floare")} data-testid="map-door-gift">{me.visited.includes(doorHome.id) ? "I-ai lăsat un dar" : "Lasă o floare"}</button>}
        </div>
      ) : null}
      {mode === "ride" && TOUCH && !result ? (
        <div className="kmap-pads">
          <button type="button" onPointerDown={() => world.current?.fire()}>Foc</button>
          <button type="button" className="is-main" onContextMenu={(event) => event.preventDefault()} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); world.current?.boost(true); }} onPointerUp={() => world.current?.boost(false)} onPointerCancel={() => world.current?.boost(false)}>Avânt</button>
        </div>
      ) : null}
      {result ? <ResultCard result={result} news={quests.news} busy={quests.busy} paying={Boolean(map?.quests)} onAgain={() => start("ride")} onClose={() => { quests.seen(); if (result.kind === "zbor") stop(); else setResult(null); }} /> : null}
      {hint && !result && !(mode === "map" && (spot || place || follow)) ? <p className="kmap-hint" role="status">{hint}</p> : null}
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
      <a className="kmap-join-top" href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">Intră pe server</a>
      <div className="kmap-bar">
        {flat || closed || mode !== "map" ? null : (
          <>
            <button type="button" className="kmap-cta kmap-game" disabled={!known} onClick={() => start("walk")} data-testid="map-walk">Plimbă-te</button>
            <button type="button" className="kmap-btn kmap-game" disabled={!known} onClick={() => start("ride")} data-testid="map-ride">Zboară pe dragon</button>
            {isles ? <button type="button" className="kmap-btn kmap-cartier" onClick={() => (spot ? leave() : (setChosen(null), setSpot({ isle: 0, home: null })))} data-testid="map-cartier">{spot ? "Înapoi la regat" : "Casele membrilor"}</button> : null}
            {map ? <button type="button" className="kmap-btn kmap-mine" disabled={me.busy} onClick={() => void openMine()} data-testid="map-mine">Casa mea</button> : null}
          </>
        )}
        {mode === "map" ? <a className={flat || closed ? "kmap-cta" : "kmap-btn kmap-join-bar"} href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">Intră pe server</a> : null}
        {flat || mode === "ride" ? null : (
          <div className="kmap-zoom">
            <button type="button" aria-label="Învârte spre stânga" onClick={() => world.current?.turn(-1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12a7 7 0 1 0 2.4-5.3M5 4v4.2h4.2" /></svg></button>
            <button type="button" aria-label="Învârte spre dreapta" onClick={() => world.current?.turn(1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.4-5.3M19 4v4.2h-4.2" /></svg></button>
            <button type="button" aria-label="Apropie" onClick={() => world.current?.zoom(1)}>+</button>
            <button type="button" aria-label="Depărtează" onClick={() => world.current?.zoom(-1)}>−</button>
            {mode === "map" ? <button type="button" onClick={() => { setChosen(null); leave(); }}>Tot regatul</button> : null}
          </div>
        )}
      </div>
    </div>
  );
}
