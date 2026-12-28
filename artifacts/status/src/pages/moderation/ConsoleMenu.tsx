/**
 * Meniul lateral al panoului: categoriile, iar sub cea deschisă modulele ei, cu
 * starea fiecăruia. Pe PC stă mereu deschis, pe tabletă se strânge la
 * pictograme, pe telefon vine de la margine.
 */
import React, { useEffect, useState } from "react";
import { Link } from "wouter";
import { SeerEye } from "./SeerEye";
import { Ico, cx } from "./panel/fields";
import { hallCount, hubState, type HubCard, type HubHall } from "./panel/hub-model";

export function ConsoleMenu({ halls, place, path, config, botConfig, pending, open, onClose, onCustomize, onLogout }: {
  halls: readonly HubHall[]; place: { hall: HubHall; card: HubCard | null } | null; path: string; config: any; botConfig: any;
  /** Pagina deschisă are modificări nesalvate. */
  pending: boolean; open: boolean; onClose: () => void; onCustomize: () => void; onLogout: () => void;
}) {
  const [shown, setShown] = useState<string | null>(place?.hall.id ?? null);
  useEffect(() => { setShown(place?.hall.id ?? null); }, [place?.hall.id]);
  const home = path.split("?")[0] === "/";
  return (
    <>
      <div className={cx("cx-scrim", open && "is-open")} onClick={onClose} aria-hidden="true" />
      <aside id="console-menu" className={cx("cx-menu", open && "is-open")} aria-label="Meniul panoului" data-testid="console-menu">
        <Link className="cx-brand seer-host" href="/" aria-label="Oracolul Cenușii, pagina principală">
          <span className="oracle-brand-seer" aria-hidden="true"><span className="seer-aura" /><SeerEye /></span>
          <span className="cx-t"><b>Oracolul Cenușii</b><small>Panoul botului</small></span>
        </Link>
        <nav className="cx-nav" aria-label="Categorii">
          <Link href="/" className="cx-hall" aria-current={home ? "page" : undefined} title="Acasă" data-testid="menu-home"><span className="cx-ic"><Ico name="star" /></span><span className="cx-t">Acasă</span></Link>
          {halls.map((hall) => {
            const active = place?.hall.id === hall.id, expanded = shown === hall.id, count = hallCount(hall.cards, config, botConfig);
            return (
              <div key={hall.id} className={cx("cx-group", expanded && "is-open", active && "is-active")}>
                <div className="cx-row">
                  <Link href={`/categorie/${hall.id}`} className="cx-hall" aria-current={active && !place?.card ? "page" : undefined} title={hall.title} data-testid={`menu-${hall.id}`} onClick={() => setShown(hall.id)}>
                    <span className="cx-ic"><Ico name={hall.icon} /></span><span className="cx-t">{hall.title}</span>
                    {count.total ? <em className="cx-t" aria-label={`${count.on} din ${count.total} active`}>{count.on}/{count.total}</em> : null}
                  </Link>
                  <button type="button" className="cx-more" aria-expanded={expanded} aria-label={`${expanded ? "Strânge" : "Arată"} modulele din ${hall.title}`} onClick={() => setShown(expanded ? null : hall.id)}><Ico name="down" /></button>
                </div>
                <div className="cx-sub" inert={!expanded}>
                  <ul>
                    {hall.cards.map((card) => {
                      const state = hubState(card, config, botConfig), current = active && place?.card?.id === card.id;
                      return (
                        <li key={card.id}>
                          <Link href={card.href} aria-current={current ? "page" : undefined} data-testid={`menu-item-${card.id}`} onClick={onClose}>
                            <i className={cx("cx-dot", state && `is-${state.tone}`)} aria-hidden="true" /><span>{card.title}</span>
                            {state && state.tone !== "none" ? <span className="cx-sr">, {state.text}</span> : null}
                            {current && pending ? <b className="cx-pending">nesalvat</b> : null}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            );
          })}
        </nav>
        <div className="cx-foot">
          <button type="button" onClick={onCustomize} title="Personalizează panoul" data-testid="button-open-customization"><span className="cx-ic"><Ico name="sun" /></span><span className="cx-t">Personalizează</span></button>
          <button type="button" onClick={onLogout} title="Ieși din cont" data-testid="menu-logout"><span className="cx-ic"><Ico name="leave" /></span><span className="cx-t">Ieși din cont</span></button>
        </div>
      </aside>
    </>
  );
}
