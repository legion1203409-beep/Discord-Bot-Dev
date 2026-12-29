/** Cardurile modulelor și pagina unei categorii. */
import "./panel.css";
import React from "react";
import { Link, useRoute } from "wouter";
import { useActiveGuild, useBotControl, useModerationConfig, useSession } from "../../../hooks/use-moderation-api";
import { CountSummary, PageHead } from "./draft";
import { Ico, Note, cx } from "./fields";
import { UpdateAll } from "./update-all";
import { hallCount, hallsFor, hubState, type HubCard, type HubHall, type HubState } from "./hub-model";
import "./hub.css";

export function StateBadge({ state }: { state: HubState | null }) {
  if (!state) return <span className="hb-state is-wait" aria-hidden="true" />;
  return <span className={cx("hb-state", `is-${state.tone}`)}><i aria-hidden="true" />{state.text}</span>;
}

/** Cardul unui modul: pictogramă, ce face, dacă e activ și părțile lui. */
export function ModuleCard({ card, state, index = 0, place }: { card: HubCard; state: HubState | null; index?: number; /** Categoria, când cardul apare într-o căutare. */ place?: string }) {
  return (
    <article className={cx("hb-card", state && `is-${state.tone}`)} style={{ "--i": Math.min(index, 12) } as React.CSSProperties}>
      <Link href={card.href} className="hb-main" data-testid={`hub-card-${card.id}`}>
        <span className="hb-top"><span className="hb-sigil" aria-hidden="true"><Ico name={card.icon} /></span><StateBadge state={state} /></span>
        <b>{card.title}</b>
        <span className="hb-text">{card.text}</span>
        {place ? <span className="hb-place">{place}</span> : null}
      </Link>
      {card.links?.length ? (
        <nav className="hb-links" aria-label={`Părțile din ${card.title}`}>
          {card.links.map((link) => <Link key={link.href} href={link.href}>{link.label}</Link>)}
        </nav>
      ) : null}
    </article>
  );
}

export function ModuleGrid({ halls, config, bot, showPlace }: { halls: readonly HubHall[]; config: any; bot: any; showPlace?: boolean }) {
  return (
    <div className="hb-grid">
      {halls.flatMap((hall) => hall.cards.map((card) => ({ hall, card }))).map(({ hall, card }, index) => (
        <ModuleCard key={card.id} card={card} state={hubState(card, config, bot)} index={index} place={showPlace ? hall.title : undefined} />
      ))}
    </div>
  );
}

/** O categorie pe pagina principală: câte module are și câte sunt active. */
export function HallTile({ hall, config, bot, index }: { hall: HubHall; config: any; bot: any; index: number }) {
  const { on, total } = hallCount(hall.cards, config, bot);
  const names = hall.cards.map((card) => card.title);
  return (
    <Link href={`/categorie/${hall.id}`} className="hb-tile" style={{ "--i": index } as React.CSSProperties} data-testid={`hub-hall-${hall.id}`}>
      <span className="hb-sigil" aria-hidden="true"><Ico name={hall.icon} /></span>
      <span className="hb-tile-t"><b>{hall.title}</b><span>{names.slice(0, 3).join(", ")}{names.length > 3 ? ` și încă ${names.length - 3}` : ""}</span></span>
      <span className="hb-tile-n">{total ? <>{on} din {total} active</> : hall.cards.length === 1 ? "1 modul" : `${hall.cards.length} module`}</span>
    </Link>
  );
}

export function HallPage() {
  const [, params] = useRoute("/categorie/:id");
  const { guildId, guilds } = useActiveGuild();
  const { session } = useSession();
  const config = useModerationConfig(guildId);
  const bot = useBotControl(guildId);
  const hall = hallsFor(Boolean(session?.isBotOwner), undefined, guildId).find((item) => item.id === params?.id);
  if (!hall) return <div className="pn"><div className="pn-fail" role="alert"><p>Categoria asta nu există. Alege una din meniu.</p><Link href="/" className="pn-btn-ghost pn-btn-sm">Pagina principală</Link></div></div>;
  const count = hallCount(hall.cards, config.data, bot.data);
  return (
    <div className="pn" data-testid={`hall-${hall.id}`}>
      <PageHead
        icon={<Ico name={hall.icon} />} guildName={guilds.find((guild) => guild.id === guildId)?.name || "Serverul selectat"} title={hall.title} lede={hall.text}
        summary={count.total ? <CountSummary on={count.on} total={count.total} label={<>module<br />active</>} testId="hall-count" /> : null}
      />
      {(config.error && !config.data) || (bot.error && !bot.data) ? <Note tone="warn" role="alert">Unele setări nu s-au putut citi, așa că starea lor lipsește de pe carduri.</Note> : null}
      {hall.id === "mesaje" ? <UpdateAll /> : null}
      <ModuleGrid halls={[hall]} config={config.data} bot={bot.data} />
    </div>
  );
}
