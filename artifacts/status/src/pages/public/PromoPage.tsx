import { useEffect, useState, type CSSProperties } from "react";
import { ArrowLeft, ArrowUpRight, ExternalLink, Loader2, Search, Users } from "lucide-react";
import { Link } from "wouter";
import { usePromoListing, usePromoListings } from "../../hooks/public/use-promo";
import { DISCORD_INVITE } from "../../lib/public-constants";
import {
  PROMO_SORTS, hasMorePromo, memberLabel, onlineLabel, postedLabel, promoPath, serverHue, serverInitial,
  type PromoServer, type PromoSort,
} from "./promo-model";
import "./promo-page.css";

/** Poza serverului; dacă n-are una sau nu se încarcă, inițiala lui. */
function ServerMark({ name, iconUrl, large = false }: { name: string; iconUrl: string | null; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`promo-mark${large ? " promo-mark--large" : ""}`} aria-hidden="true">
      <span className="promo-mark__ring" />
      <span className="promo-mark__face">
        {iconUrl && !failed ? <img src={iconUrl} alt="" loading="lazy" onError={() => setFailed(true)} /> : serverInitial(name)}
      </span>
    </span>
  );
}

function Stats({ item }: { item: PromoServer }) {
  const members = memberLabel(item.server.memberCount);
  const online = onlineLabel(item.server.onlineCount);
  const posted = postedLabel(item.postedAt);
  return (
    <p className="promo-stats">
      {members ? <span><Users className="h-3.5 w-3.5" aria-hidden="true" />{members}</span> : null}
      {online ? <span className="promo-stats__online"><i aria-hidden="true" />{online}</span> : null}
      {posted ? <span>postat {posted}</span> : null}
    </p>
  );
}

function JoinButton({ item, testId }: { item: PromoServer; testId: string }) {
  if (!item.inviteUrl) return null;
  return (
    <a className="promo-join" href={item.inviteUrl} target="_blank" rel="noopener noreferrer" data-testid={testId}>
      Intră pe server <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
    </a>
  );
}

function PromoRow({ item, index, rank }: { item: PromoServer; index: number; rank: number | null }) {
  const [imageFailed, setImageFailed] = useState(false);
  const image = item.images[0];
  const style = { "--i": index % 12, "--h": serverHue(item.server.name) } as CSSProperties;
  return (
    <article className="promo-row" style={style} data-testid={`promo-row-${item.id}`}>
      <Link className="promo-row__banner" href={promoPath(item.id)} tabIndex={-1} aria-hidden="true">
        {image && !imageFailed ? <img src={image} alt="" loading="lazy" onError={() => setImageFailed(true)} /> : <span className="promo-row__sky" />}
        <span className="promo-row__shine" />
      </Link>
      {rank ? <span className={`promo-rank promo-rank--${rank}`} aria-label={`Locul ${rank}`}>{rank === 1 ? "👑" : `#${rank}`}</span> : null}
      <ServerMark name={item.server.name} iconUrl={item.server.iconUrl} />
      <div className="promo-row__body">
        <h2 className="promo-name"><Link href={promoPath(item.id)} data-testid={`link-promo-${item.id}`}>{item.server.name}</Link></h2>
        <Stats item={item} />
        {item.excerpt ? <p className="promo-excerpt">{item.excerpt}</p> : null}
      </div>
      <div className="promo-row__actions">
        <JoinButton item={item} testId={`link-promo-join-${item.id}`} />
        <Link className="promo-secondary" href={promoPath(item.id)}>Vezi postarea</Link>
      </div>
    </article>
  );
}

/** Steagul care flutură din capul paginii. */
function Banner() {
  return (
    <svg className="promo-flag" viewBox="0 0 120 150" aria-hidden="true">
      <defs>
        <linearGradient id="pfCloth" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#e2543a" />
          <stop offset=".55" stopColor="#a8301f" />
          <stop offset="1" stopColor="#5e160f" />
        </linearGradient>
      </defs>
      <rect x="14" y="6" width="5" height="140" rx="2.5" fill="#c9a062" />
      <circle cx="16.5" cy="6" r="6" fill="#f3d08e" />
      <g className="promo-flag__cloth">
        <path d="M19 16 C50 8 70 26 108 16 L108 86 C72 96 50 78 19 86 Z" fill="url(#pfCloth)" />
        <path d="M52 36 l9 14 l9 -14 l-3 22 h-12 z" fill="#f3d08e" opacity=".9" />
        <path d="M19 86 C50 78 72 96 108 86" stroke="#f3d08e" strokeWidth="2" fill="none" opacity=".6" />
      </g>
    </svg>
  );
}

export function PromoPage() {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<PromoSort>("recent");
  const { items, total, enabled, loading, loadingMore, error, reload, loadMore } = usePromoListings(search, sort);

  // Căutarea pornește după ce te oprești din scris, nu la fiecare literă.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(timer);
  }, [input]);

  const searching = search.trim().length > 0;
  return (
    <div className="promo-page" data-testid="promo-page">
      <header className="promo-head">
        <div className="promo-head__text">
          <p className="promo-kicker">Servere promovate</p>
          <h1>Tărâmuri <span>aliate</span></h1>
          <p>
            Regatele prietene care și-au ridicat steagul în Regatul Cenușii. Alege un server și intră direct pe el;
            cine vrea să apară aici postează în canalul de promovare de pe Discord.
          </p>
        </div>
        <Banner />
      </header>

      <div className="promo-tools">
        <label className="promo-search">
          <Search className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">Caută un server</span>
          <input
            type="search" value={input} onChange={(event) => setInput(event.target.value)} maxLength={100}
            placeholder="Caută după nume sau după ce fac" data-testid="input-promo-search"
          />
        </label>
        <div className="promo-sorts" role="group" aria-label="Ordinea listei">
          {PROMO_SORTS.map((option) => (
            <button
              key={option.id} type="button" aria-pressed={sort === option.id} onClick={() => setSort(option.id)}
              data-testid={`button-promo-sort-${option.id}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <p className="promo-count" aria-live="polite" data-testid="text-promo-count">
        {loading ? "Se încarcă lista…" : enabled && !error ? (total === 0 ? "" : total === 1 ? "1 server" : `${total.toLocaleString("ro-RO")} servere`) : ""}
      </p>

      {loading && items.length === 0 ? (
        <div className="promo-list" aria-label="Se încarcă serverele">
          {[1, 2, 3].map((key) => <div key={key} className="promo-skeleton" />)}
        </div>
      ) : error && items.length === 0 ? (
        <div className="promo-state" role="alert" data-testid="promo-error">
          <p className="promo-state__title">Lista nu s-a încărcat</p>
          <p>{error}</p>
          <button type="button" className="promo-secondary" onClick={() => void reload()}>Încearcă din nou</button>
        </div>
      ) : !enabled ? (
        <div className="promo-state" data-testid="promo-off">
          <p className="promo-state__title">Promovarea nu e pornită încă</p>
          <p>Când staff-ul o pornește, serverele apar aici.</p>
        </div>
      ) : items.length === 0 ? (
        <div className="promo-state" data-testid="promo-empty">
          <p className="promo-state__title">{searching ? "Niciun server nu se potrivește" : "Nu e niciun server aici încă"}</p>
          <p>{searching ? "Încearcă alt cuvânt sau șterge căutarea." : "Primul server care se postează în canalul de promovare apare aici."}</p>
          {searching ? <button type="button" className="promo-secondary" onClick={() => setInput("")}>Șterge căutarea</button> : null}
        </div>
      ) : (
        <>
          <div className="promo-list" data-testid="promo-list">
            {items.map((item, index) => <PromoRow key={item.id} item={item} index={index} rank={sort === "members" && !searching && index < 3 ? index + 1 : null} />)}
          </div>
          {error ? <p className="promo-inline-error" role="alert">{error}</p> : null}
          {hasMorePromo(items.length, total) ? (
            <div className="promo-more-wrap">
              <button type="button" className="promo-secondary" onClick={() => void loadMore()} disabled={loadingMore} data-testid="button-promo-more">
                {loadingMore ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Se încarcă</> : "Arată mai multe"}
              </button>
            </div>
          ) : null}
        </>
      )}

      <aside className="promo-cta">
        <span className="promo-cta__flag" aria-hidden="true">⚑</span>
        <p>Vrei să apară și serverul tău? Intră pe Discord și postează invitația în canalul de promovare.</p>
        <a className="promo-secondary" href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">Intră pe Discord</a>
      </aside>
    </div>
  );
}

export function PromoDetailPage({ id }: { id: string | undefined }) {
  const state = usePromoListing(id);
  const back = (
    <Link href="/promovare" className="promo-back" data-testid="link-promo-back">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Toate serverele
    </Link>
  );

  if (state.status === "loading") {
    return <div className="promo-page promo-page--detail"><div className="promo-skeleton promo-skeleton--tall" aria-label="Se încarcă postarea" /></div>;
  }
  if (state.status === "missing" || state.status === "error") {
    const missing = state.status === "missing";
    return (
      <div className="promo-page promo-page--detail">
        {back}
        <div className="promo-state" role={missing ? undefined : "alert"} data-testid={missing ? "promo-missing" : "promo-error"}>
          <p className="promo-state__title">{missing ? "Postarea nu mai e pe site" : "Postarea nu s-a încărcat"}</p>
          <p>{missing ? "A fost ștearsă, ascunsă sau invitația ei nu mai merge." : state.message}</p>
          {missing ? null : <button type="button" className="promo-secondary" onClick={state.retry}>Încearcă din nou</button>}
        </div>
      </div>
    );
  }

  const { listing } = state;
  return (
    <div className="promo-page promo-page--detail" data-testid="promo-detail" style={{ "--h": serverHue(listing.server.name) } as CSSProperties}>
      {back}
      <div className="promo-detail-hero" aria-hidden="true">
        {listing.images[0] ? <img src={listing.images[0]} alt="" /> : null}
      </div>
      <header className="promo-detail-head">
        <ServerMark name={listing.server.name} iconUrl={listing.server.iconUrl} large />
        <div>
          <h1>{listing.server.name}</h1>
          <Stats item={listing} />
        </div>
      </header>

      <div className="promo-detail-actions">
        <JoinButton item={listing} testId="link-promo-detail-join" />
        <a className="promo-secondary" href={listing.discordUrl} target="_blank" rel="noopener noreferrer" data-testid="link-promo-discord">
          Vezi mesajul pe Discord <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>

      {listing.description ? <p className="promo-description" data-testid="text-promo-description">{listing.description}</p> : null}

      {listing.images.length > 0 ? (
        <div className="promo-gallery">
          {listing.images.map((src, index) => (
            <a key={src} style={{ "--i": index } as CSSProperties} href={src} target="_blank" rel="noopener noreferrer">
              <img src={src} alt={`Imagine din postarea serverului ${listing.server.name}`} loading="lazy" onError={(event) => { (event.currentTarget.parentElement as HTMLElement).hidden = true; }} />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
