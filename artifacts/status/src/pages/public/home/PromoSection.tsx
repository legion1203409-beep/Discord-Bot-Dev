import { useState } from "react";
import { Link } from "wouter";
import { usePromoListings } from "../../../hooks/public/use-promo";
import { trackEvent } from "../../../lib/analytics";
import { memberLabel, onlineLabel, promoPath, serverInitial, type PromoServer } from "../promo-model";
import { ArrowOut, Eyebrow, Lede, MONO, SectionTitle, sectionBox } from "./parts";

function Mark({ name, iconUrl }: { name: string; iconUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="pr-mark" aria-hidden="true">
      {iconUrl && !failed ? <img src={iconUrl} alt="" width={56} height={56} loading="lazy" onError={() => setFailed(true)} /> : serverInitial(name)}
    </span>
  );
}

function PromoCard({ item, hidden = false }: { item: PromoServer; hidden?: boolean }) {
  const members = memberLabel(item.server.memberCount);
  const online = onlineLabel(item.server.onlineCount);
  return (
    <article className="pr-card" aria-hidden={hidden || undefined} data-testid={hidden ? undefined : `home-promo-${item.id}`}>
      <span className="pr-glow" aria-hidden="true" />
      <div className="pr-top">
        <Mark name={item.server.name} iconUrl={item.server.iconUrl} />
        <div className="pr-id">
          <h3><Link href={promoPath(item.id)} tabIndex={hidden ? -1 : undefined}>{item.server.name}</Link></h3>
          <p style={{ fontFamily: MONO }}>
            {members ? <span>{members}</span> : null}
            {online ? <span className="pr-on"><i aria-hidden="true" />{online}</span> : null}
          </p>
        </div>
      </div>
      {item.excerpt ? <p className="pr-ex">{item.excerpt}</p> : <p className="pr-ex pr-ex--empty">Un server prezentat în Regatul Cenușii.</p>}
      <div className="pr-act">
        {item.inviteUrl ? (
          <a
            className="pr-join" href={item.inviteUrl} target="_blank" rel="noopener noreferrer" tabIndex={hidden ? -1 : undefined}
            onClick={() => trackEvent("promo_home_join", { id: item.id })}
          >
            Intră pe server <ArrowOut size={16} />
          </a>
        ) : null}
        <Link className="pr-more" href={promoPath(item.id)} tabIndex={hidden ? -1 : undefined}>Detalii</Link>
      </div>
    </article>
  );
}

/** Serverele promovate: o bandă care se mișcă singură și duce spre pagina cu toată lista. */
export function PromoSection({ invite }: { invite: string }) {
  const { items, total, enabled, loading, error } = usePromoListings("", "members");
  const shown = items.slice(0, 10);
  const ready = enabled && !error && shown.length > 0;
  // Cu puține servere banda ar avea goluri; le repetăm până umple ecranul.
  const loop = ready ? (shown.length >= 5 ? shown : [...shown, ...shown, ...shown].slice(0, Math.max(6, shown.length * 2))) : [];

  return (
    <section id="promovare" aria-labelledby="h-promo" data-testid="section-promo" style={sectionBox}>
      <div className="pr-head">
        <div style={{ maxWidth: "640px" }}>
          <Eyebrow>Servere promovate</Eyebrow>
          <SectionTitle id="h-promo" first="Alte regate." second="Aceeași poveste." />
          <Lede>Comunități care s-au făcut cunoscute aici. Alege una și intră direct pe ea, sau fă-ți serverul văzut de toți.</Lede>
        </div>
        <div className="pr-cta rv">
          <Link className="pr-all" href="/promovare" data-testid="link-home-promo-all">
            {ready && total > shown.length ? `Vezi toate cele ${total.toLocaleString("ro-RO")}` : "Vezi lista completă"}
            <ArrowOut size={16} />
          </Link>
          <a className="pr-post" href={invite} target="_blank" rel="noopener noreferrer" onClick={() => trackEvent("promo_home_post", {})}>
            Vreau și eu aici
          </a>
        </div>
      </div>

      {ready ? (
        <div className="pr-band" data-testid="home-promo-band">
          <div className="pr-track">
            {loop.map((item, index) => <PromoCard key={`${item.id}-${index}`} item={item} />)}
            {loop.map((item, index) => <PromoCard key={`b-${item.id}-${index}`} item={item} hidden />)}
          </div>
        </div>
      ) : loading ? (
        <div className="pr-band pr-band--static" role="status" aria-label="Se încarcă serverele">
          {[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 190, flex: "0 0 320px" }} />)}
        </div>
      ) : (
        <div className="pr-empty rv" data-testid="home-promo-empty">
          <span className="pr-empty__ico" aria-hidden="true">⚑</span>
          <div>
            <p className="pr-empty__t">{enabled && !error ? "Locul acesta e liber." : "Promovarea nu e disponibilă acum."}</p>
            <p>{enabled && !error ? "Postează invitația serverului tău în canalul de promovare de pe Discord și apare aici, în fața tuturor." : "Revino puțin mai târziu."}</p>
          </div>
        </div>
      )}
    </section>
  );
}
