import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, ExternalLink, Loader2, Search, Users } from "lucide-react";
import { Link } from "wouter";
import { usePromoListing, usePromoListings } from "../../hooks/public/use-promo";
import { DISCORD_INVITE } from "../../lib/public-constants";
import {
  PROMO_SORTS, hasMorePromo, memberLabel, onlineLabel, postedLabel, promoPath, serverInitial,
  type PromoAlliance, type PromoServer, type PromoSort,
} from "./promo-model";
import "./promo-page.css";

/** Poza serverului; dacă n-are una sau nu se încarcă, inițiala lui. */
function ServerMark({ name, iconUrl, large = false }: { name: string; iconUrl: string | null; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`promo-mark${large ? " promo-mark--large" : ""}`} aria-hidden="true">
      {iconUrl && !failed ? <img src={iconUrl} alt="" loading="lazy" onError={() => setFailed(true)} /> : serverInitial(name)}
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

function PromoRow({ item }: { item: PromoServer }) {
  const [imageFailed, setImageFailed] = useState(false);
  const image = item.images[0];
  return (
    <article className="promo-row" data-testid={`promo-row-${item.id}`}>
      <ServerMark name={item.server.name} iconUrl={item.server.iconUrl} />
      <div className="promo-row__body">
        <h2 className="promo-name"><Link href={promoPath(item.id)} data-testid={`link-promo-${item.id}`}>{item.server.name}</Link></h2>
        <Stats item={item} />
        {item.excerpt ? <p className="promo-excerpt">{item.excerpt}</p> : null}
      </div>
      {image && !imageFailed ? (
        <Link className="promo-row__image" href={promoPath(item.id)} tabIndex={-1} aria-hidden="true">
          <img src={image} alt="" loading="lazy" onError={() => setImageFailed(true)} />
        </Link>
      ) : null}
      <div className="promo-row__actions">
        <JoinButton item={item} testId={`link-promo-join-${item.id}`} />
        <Link className="promo-secondary" href={promoPath(item.id)}>Vezi postarea</Link>
      </div>
    </article>
  );
}

function AllianceRow({ item }: { item: PromoAlliance }) {
  return (
    <article className="promo-row promo-row--alliance" data-testid={`alliance-row-${item.id}`}>
      <ServerMark name={item.name} iconUrl={null} />
      <div className="promo-row__body">
        <span className="promo-alliance-badge">Alianță</span>
        <h2 className="promo-name">{item.name}</h2>
        <p className="promo-stats">Parteneriat publicat {postedLabel(item.postedAt)}</p>
        {item.description ? <p className="promo-excerpt">{item.description}</p> : null}
      </div>
      <div className="promo-row__actions">
        {item.inviteUrl ? (
          <a className="promo-join" href={item.inviteUrl} target="_blank" rel="noopener noreferrer">
            Intră pe server <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        ) : null}
        <a className="promo-secondary" href={item.discordUrl} target="_blank" rel="noopener noreferrer">
          Vezi pactul pe Discord <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>
    </article>
  );
}

export function PromoPage() {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<PromoSort>("recent");
  const { items, total, alliances, allianceTotal, enabled, loading, loadingMore, error, reload, loadMore } = usePromoListings(search, sort);

  // Căutarea pornește după ce te oprești din scris, nu la fiecare literă.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(timer);
  }, [input]);

  const searching = search.trim().length > 0;
  return (
    <div className="promo-page" data-testid="promo-page">
      <header className="promo-head">
          <h1>Promovări și alianțe</h1>
        <p>
          Comunități promovate și parteneriate publicate în Regatul Cenușii. Deschide o invitație sau vezi anunțul original pe Discord.
        </p>
      </header>

      {alliances.length > 0 ? (
        <section className="promo-alliance-section" aria-labelledby="promo-alliance-title" data-testid="promo-alliances">
          <div className="promo-alliance-heading">
            <h2 id="promo-alliance-title">Alianțe publicate</h2>
            <span>{allianceTotal.toLocaleString("ro-RO")}</span>
          </div>
          <div className="promo-list">
            {alliances.map((item) => <AllianceRow key={item.id} item={item} />)}
          </div>
          {allianceTotal > alliances.length ? (
            <p className="promo-alliance-limit">Sunt afișate cele mai recente {alliances.length} alianțe.</p>
          ) : null}
        </section>
      ) : null}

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
        {loading ? "Se încarcă lista…" : enabled && !error
          ? [total > 0 ? `${total.toLocaleString("ro-RO")} promovări` : "", allianceTotal > 0 ? `${allianceTotal.toLocaleString("ro-RO")} alianțe` : ""].filter(Boolean).join(" · ")
          : ""}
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
          <p className="promo-state__title">
            {searching
              ? allianceTotal > 0 ? "Nicio promovare nu se potrivește" : "Niciun server nu se potrivește"
              : allianceTotal > 0 ? "Nu e nicio promovare aici încă" : "Nu e niciun server aici încă"}
          </p>
          <p>
            {searching
              ? allianceTotal > 0 ? "Alianțele potrivite apar mai sus. Încearcă alt cuvânt pentru promovări." : "Încearcă alt cuvânt sau șterge căutarea."
              : allianceTotal > 0 ? "Alianțele publicate sunt afișate mai sus." : "Primul server care se postează în canalul de promovare apare aici."}
          </p>
          {searching ? <button type="button" className="promo-secondary" onClick={() => setInput("")}>Șterge căutarea</button> : null}
        </div>
      ) : (
        <>
          <div className="promo-list" data-testid="promo-list">
            {items.map((item) => <PromoRow key={item.id} item={item} />)}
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
        <p>Vrei să apară și comunitatea ta? Intră pe Discord și trimite o promovare sau o cerere de parteneriat.</p>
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
    <div className="promo-page promo-page--detail" data-testid="promo-detail">
      {back}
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
          {listing.images.map((src) => (
            <a key={src} href={src} target="_blank" rel="noopener noreferrer">
              <img src={src} alt={`Imagine din postarea serverului ${listing.server.name}`} loading="lazy" onError={(event) => { (event.currentTarget.parentElement as HTMLElement).hidden = true; }} />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
