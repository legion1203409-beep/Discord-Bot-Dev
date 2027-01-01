/** Cardul unei case de pe hartă: a ta o decorezi, la a altcuiva lași un dar. */
import { useState } from "react";
import { HOME_LOGIN_URL, type Gift, type HomeOption, type HomePart, type HomeStyle, type useMyHome } from "../../../hooks/public/use-my-home";
import { buildRows, giftText, homeText, type Resident } from "./homes";
import { visitText } from "./map-text";

const PARTS: ReadonlyArray<readonly [HomePart, string]> = [["roof", "Acoperișul"], ["flag", "Steagul"], ["light", "Lumina de la geam"]];
type Tab = "build" | "look" | "guests";
const TABS: ReadonlyArray<readonly [Tab, string]> = [["build", "Construiește"], ["look", "Aspect"], ["guests", "Vizite"]];
const GIFT_NAMES: Record<Gift, string> = { torta: "o torță", floare: "o floare" };

interface Props {
  home: Resident; me: ReturnType<typeof useMyHome>; now: number; onClose: () => void;
  onDecorate: (style: HomeStyle) => void; onVisit: (gift: Gift) => void; onBuild: (id: string) => void;
}

export function HomeCard({ home, me, now, onClose, onDecorate, onVisit, onBuild }: Props) {
  const mine = me.home?.id === home.id ? me.home : null;
  const [tab, setTab] = useState<Tab>("build");
  const [locked, setLocked] = useState<string | null>(null);
  const choose = (part: HomePart, item: HomeOption) => {
    if (!item.open) { setLocked(item.need === "boost" ? `„${item.label}” e pentru cei care dau boost.` : `„${item.label}” se deschide la ${item.need}.`); return; }
    setLocked(null);
    if (mine && mine.style[part] !== item.id) onDecorate({ ...mine.style, [part]: item.id });
  };
  const been = me.visited.includes(home.id);
  return (
    <section className="kmap-card kmap-house" aria-label={mine ? "Casa mea" : `Casa lui ${home.name}`} data-testid="map-home-card">
      <div className="kmap-house-head">
        <h2>{mine ? "Casa mea" : home.name}</h2>
        <button type="button" aria-label="Închide" onClick={onClose}>×</button>
      </div>
      <p className="kmap-chan">Nivelul {home.level} · {homeText(home)}</p>
      {mine ? (
        <>
          <div className="kmap-tabs" role="tablist" aria-label="Casa mea">
            {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setLocked(null); setTab(id); }} data-testid={`home-tab-${id}`}>{label}</button>)}
          </div>
          {tab === "build" ? (
            <>
              <p className="kmap-bricks"><b>{mine.bricks.toLocaleString("ro-RO")}</b> {mine.bricks === 1 ? "cărămidă" : "cărămizi"} de pus. Fiecare mesaj scris pe server aduce una, cel mult {mine.bricksADay} pe zi.</p>
              <ul className="kmap-build">
                {buildRows(mine.buildings).map(({ id, level, levels, now: have, next }) => (
                  <li key={id}>
                    <b>{(next ?? have)!.label}{levels > 1 ? <span className="kmap-steps" role="img" aria-label={`nivelul ${level} din ${levels}`}>{Array.from({ length: levels }, (_, i) => <s key={i} data-on={i < level ? 1 : 0} />)}</span> : null}{have && next ? <small>Ai: {have.label}</small> : null}</b>
                    {!next ? <em>{levels > 1 ? "La maxim" : "Construit"}</em> : mine.bricks >= next.cost
                      ? <button type="button" disabled={me.busy} onClick={() => onBuild(next.id)} data-testid={`home-build-${next.id}`}>{have ? "Îmbunătățește" : "Pune"} {next.cost.toLocaleString("ro-RO")}</button>
                      : <small>{mine.bricks.toLocaleString("ro-RO")} din {next.cost.toLocaleString("ro-RO")}</small>}
                    {next ? <i style={{ "--w": `${Math.min(100, mine.bricks / next.cost * 100)}%` } as React.CSSProperties} /> : null}
                  </li>
                ))}
              </ul>
              {me.error ? <p className="kmap-note" role="alert">{me.error}</p> : null}
            </>
          ) : tab === "look" ? (
            <>
              <fieldset disabled={me.busy}>
                <legend>Modelul casei</legend>
                <div className="kmap-models" role="radiogroup" aria-label="Modelul casei">
                  {mine.options.model.map((item) => (
                    <button key={item.id} type="button" role="radio" aria-checked={mine.style.model === item.id} aria-disabled={!item.open} data-testid={`home-model-${item.id}`} onClick={() => choose("model", item)}>
                      {item.label}{item.open ? null : <small>{item.need}</small>}
                    </button>
                  ))}
                </div>
              </fieldset>
              {PARTS.map(([part, title]) => {
                const chosen = mine.options[part].find((item) => item.id === mine.style[part]);
                return (
                  <fieldset key={part} disabled={me.busy}>
                    <legend>{title}<span>{chosen?.label}</span></legend>
                    <div className="kmap-tones" role="radiogroup" aria-label={title}>
                      {mine.options[part].map((item) => (
                        <button
                          key={item.id} type="button" role="radio" aria-checked={mine.style[part] === item.id} aria-disabled={!item.open}
                          aria-label={item.open ? item.label : `${item.label}, încuiat: ${item.need}`} title={item.open ? item.label : `${item.label}: ${item.need}`}
                          className={item.color ? "" : "is-plain"} style={item.color ? { "--tone": item.color } as React.CSSProperties : undefined} data-testid={`home-${part}-${item.id}`}
                          onClick={() => choose(part, item)}
                        ><i />{item.open ? null : <small aria-hidden="true">{item.need === "boost" ? "boost" : item.need?.replace("nivel ", "niv. ")}</small>}</button>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
              <p className="kmap-note" role="status">{me.error ?? locked ?? (me.busy ? "Se salvează…" : "Alegerea se salvează singură.")}</p>
            </>
          ) : mine.visits.length ? (
            <ul className="kmap-guests">{mine.visits.map((visit, i) => <li key={i}><span className={`kmap-gift is-${visit.gift}`} aria-hidden="true" /><b>{visit.name}</b> ți-a lăsat {GIFT_NAMES[visit.gift]}<em>{visitText(visit.at, now)}</em></li>)}</ul>
          ) : <p>Încă nimeni săptămâna asta. Treci tu pe la vecini, poate îți întorc vizita.</p>}
        </>
      ) : (
        <>
          <p>{giftText(home.gifts)}</p>
          {me.login === "out" ? (
            <div className="kmap-go"><a href={HOME_LOGIN_URL} data-testid="home-login">Conectează-te și lasă un dar</a></div>
          ) : been ? (
            <p className="kmap-note" role="status">Ai trecut azi pe aici. Mâine poți lăsa alt dar.</p>
          ) : (
            <div className="kmap-go kmap-gifts">
              <button type="button" disabled={me.busy || me.login !== "in"} onClick={() => onVisit("torta")} data-testid="home-gift-torta"><span className="kmap-gift is-torta" aria-hidden="true" />Lasă o torță</button>
              <button type="button" disabled={me.busy || me.login !== "in"} onClick={() => onVisit("floare")} data-testid="home-gift-floare"><span className="kmap-gift is-floare" aria-hidden="true" />Lasă o floare</button>
            </div>
          )}
          {me.error ? <p className="kmap-note" role="alert">{me.error}</p> : null}
          <p className="kmap-join">Darurile stau 7 zile. Doar stăpânul casei vede cine a trecut.</p>
        </>
      )}
    </section>
  );
}
