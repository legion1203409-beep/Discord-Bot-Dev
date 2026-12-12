import { Link } from "wouter";
import { ArrowOut, sectionBox } from "./parts";

/** Un singur pătrat pe prima pagină: duce la lista serverelor promovate. */
export function PromoSection({ invite }: { invite: string }) {
  return (
    <section id="promovare" aria-labelledby="h-promo" data-testid="section-promo" style={sectionBox}>
      <Link href="/promovare" className="pr-tile card rv" data-testid="link-home-promo-all">
        <span className="ringB" aria-hidden="true" />
        <span className="pr-tile__ico" aria-hidden="true">⚑</span>
        <span className="pr-tile__txt">
          <h2 id="h-promo">Servere promovate</h2>
          <span>Vezi comunitățile promovate în Regatul Cenușii și intră pe ele.</span>
        </span>
        <span className="pr-tile__go">Deschide <ArrowOut size={18} /></span>
      </Link>
      <p className="pr-tile__sub">
        Vrei să apară și serverul tău? <a href={invite} target="_blank" rel="noopener noreferrer">Postează invitația pe Discord</a>.
      </p>
    </section>
  );
}
