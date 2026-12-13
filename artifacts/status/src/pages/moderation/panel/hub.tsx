import React, { useMemo, useState } from "react";
import { Link } from "wouter";
import { Ico } from "./fields";
import { filterHalls, hallsFor, hubCardCount } from "./hub-model";
import { useActiveGuild, useSession } from "../../../hooks/use-moderation-api";
import "./hub.css";

/** Sala modulelor: toate setările botului, ca porți pe categorii, cu căutare. */
export function ModuleHall() {
  const [query, setQuery] = useState("");
  const { session } = useSession();
  const { guildId } = useActiveGuild();
  const isOwner = Boolean(session?.isBotOwner);
  const halls = useMemo(() => {
    let order = 0;
    return filterHalls(query, hallsFor(isOwner, undefined, guildId)).map((hall) => ({ ...hall, cards: hall.cards.map((card) => ({ ...card, order: Math.min(order++, 14) })) }));
  }, [query, isOwner, guildId]);
  const total = hubCardCount(halls);

  return (
    <section className="hb" aria-labelledby="hb-title" data-testid="module-hall">
      <div className="hb-head">
        <div>
          <h2 id="hb-title" className="hb-title">Sala modulelor</h2>
          <p className="hb-lede">Alege ce vrei să setezi. Fiecare poartă duce la modulul ei, iar scurtăturile de dedesubt sar direct la o parte.</p>
        </div>
        <label className="hb-search">
          <Ico name="search" />
          <span className="pn-sr">Caută o setare</span>
          <input
            type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="Caută o setare: ban, daily, oracol…" data-testid="hub-search" autoComplete="off"
          />
        </label>
      </div>

      {total === 0 ? (
        <p className="hb-empty" role="status">Nicio setare nu se potrivește cu „{query.trim()}”. Încearcă alt cuvânt, de exemplu „tichete” sau „xp”.</p>
      ) : null}

      {halls.map((hall) => (
        <div key={hall.id} className="hb-hall" style={{ "--ht": hall.tint } as React.CSSProperties} data-testid={`hub-hall-${hall.id}`}>
          <div className="hb-hall-h">
            <span className="hb-rune" aria-hidden="true" />
            <h3>{hall.title}</h3>
            <p>{hall.text}</p>
          </div>
          <div className="hb-grid" data-cols={hall.cards.length === 4 ? 2 : Math.min(hall.cards.length, 3)}>
            {hall.cards.map((card) => (
              <article key={card.id} className="hb-card" style={{ "--i": card.order } as React.CSSProperties}>
                <span className="hb-corner hb-corner--a" aria-hidden="true" />
                <span className="hb-corner hb-corner--b" aria-hidden="true" />
                <Link href={card.href} className="hb-main" data-testid={`hub-card-${card.id}`}>
                  <span className="hb-sigil" aria-hidden="true"><Ico name={card.icon} /></span>
                  <span className="hb-copy">
                    <b>{card.title}</b>
                    <span>{card.text}</span>
                  </span>
                  <span className="hb-go" aria-hidden="true"><Ico name="arrow" /></span>
                </Link>
                {card.links?.length ? (
                  <nav className="hb-links" aria-label={`Părțile din ${card.title}`}>
                    {card.links.map((link) => <Link key={link.href} href={link.href} className="hb-chip">{link.label}</Link>)}
                  </nav>
                ) : null}
              </article>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
