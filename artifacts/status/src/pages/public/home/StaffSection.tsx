import type { CSSProperties } from "react";
import { useStaff, type PublicStaffMember } from "../../../hooks/public/use-staff";
import { Eyebrow, Lede, MONO, SectionTitle, StateCard, sectionBox } from "./parts";

const STATUS_TEXT: Record<PublicStaffMember["status"], string> = { online: "online", idle: "idle", dnd: "ocupat", offline: "offline", unknown: "status necunoscut" };

function Member({ member }: { member: PublicStaffMember }) {
  return (
    <li className={`st-m st-${member.status}`}>
      <span className="st-av">
        {member.avatarUrl
          ? <img src={member.avatarUrl} alt="" width={52} height={52} loading="lazy" />
          : <span aria-hidden="true">{member.name.slice(0, 1).toUpperCase()}</span>}
        <i aria-hidden="true" />
      </span>
      <span className="st-tx">
        <strong>{member.name}</strong>
        <span>{member.line}</span>
        {member.detail ? <small>{member.detail}</small> : null}
      </span>
      <span className="pn-sr">{STATUS_TEXT[member.status]}</span>
    </li>
  );
}

/** Staff-ul acum: cine veghează pe server, pe categorii, cu statusul live din Discord. */
export function StaffSection() {
  const { data, error, retry } = useStaff();
  if (data && !data.visible) return null;
  const t = data?.visible ? data.totals : null;

  return (
    <section id="staff" aria-labelledby="h-staff" data-testid="section-staff" style={sectionBox}>
      <div className="st-head">
        <div style={{ maxWidth: "640px" }}>
          <Eyebrow>Staff-ul acum</Eyebrow>
          <SectionTitle id="h-staff" first="Cine veghează." second="Chiar acum." />
          <Lede>Echipa care ține regatul în ordine. Statusul vine direct din Discord și se schimbă singur pe pagină.</Lede>
        </div>
        {t ? (
          <div className="st-count rv" aria-live="polite">
            <span className="st-big"><i className={t.online ? "on" : t.present ? "busy" : ""} aria-hidden="true" /><b style={{ fontFamily: MONO }}>{t.present}</b> online</span>
            <span className="st-small"><b style={{ fontFamily: MONO }}>{t.offline}</b> offline</span>
            {data?.visible ? <em>{data.availability}</em> : null}
          </div>
        ) : null}
      </div>

      <div style={{ marginTop: "clamp(28px,4vw,44px)" }}>
        {error && !data ? (
          <StateCard tone="error" title="Lista staff-ului nu este disponibilă." detail={error} action={{ label: "Încearcă din nou", onClick: () => void retry(), testId: "button-retry-staff" }} />
        ) : !data ? (
          <div className="st-grid" role="status" aria-label="Se încarcă staff-ul">
            {[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 200 }} />)}
          </div>
        ) : data.visible && data.categories.length ? (
          <div className="st-grid">
            {data.categories.map((category) => (
              <article key={category.name} className="st-cat rv" style={{ "--cc": category.color } as CSSProperties}>
                <header>
                  <span className="st-ic" aria-hidden="true">{category.icon}</span>
                  <h3>{category.name}</h3>
                  <span className="st-on" style={{ fontFamily: MONO }}>{category.online}/{category.members.length}</span>
                </header>
                <ul>{category.members.map((member) => <Member key={`${category.name}-${member.name}-${member.line}`} member={member} />)}</ul>
              </article>
            ))}
          </div>
        ) : (
          <StateCard title="Staff-ul se adună." detail="Lista apare aici imediat ce echipa e configurată." />
        )}
      </div>
    </section>
  );
}
