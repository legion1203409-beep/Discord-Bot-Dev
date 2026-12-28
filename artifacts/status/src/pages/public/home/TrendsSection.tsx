/**
 * „Ultimele 30 de zile”: cum arată serverul pe o lună, nu doar pe o zi.
 * Mesaje pe zi, orele de vârf, membrii noi pe lună și canalele cele mai active.
 * Graficele sunt coloane simple; la trecerea cu mouse-ul (sau cu Tab) rândul
 * de deasupra arată valoarea exactă.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { useServerTrends, type ServerTrends } from "../../../hooks/public/use-server-trends";
import { usePartners } from "../../../hooks/public/use-partners";
import { useThanksTop } from "../../../hooks/public/use-thanks-top";
import { CountUp } from "./LiveNumbers";
import { Eyebrow, Lede, MONO, SERIF, SectionTitle, StateCard, sectionBox } from "./parts";
import { hourRange, monthName, peakIndex, plural, shortDay } from "./trends";

const card: CSSProperties = {
  position: "relative",
  borderRadius: "16px",
  border: "1px solid rgba(255,255,255,.08)",
  background: "linear-gradient(180deg,#16181C 0%,#101215 100%)",
  padding: "clamp(20px,3vw,28px)",
  boxSizing: "border-box",
  minWidth: 0,
};

const ink2 = "#afadb7";
const ink3 = "#8F8B86";
const EMBER = "linear-gradient(180deg,#c2bcde,#8f66ff)";
const ASH = "#4A4743";

function CardHead({ title, readout }: { title: string; readout: ReactNode }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "6px 16px" }}>
      <h3 style={{ margin: 0, fontFamily: SERIF, fontWeight: 600, fontSize: "clamp(23px,3vw,27px)", lineHeight: 1.15, color: "#eeedf3" }}>{title}</h3>
      <p aria-live="polite" style={{ margin: 0, fontFamily: MONO, fontSize: "12.5px", lineHeight: 1.4, color: ink2, minHeight: "1.4em" }}>{readout}</p>
    </div>
  );
}

type Column = { key: string; label: string; detail: string; values: number[]; highlight?: boolean };

/**
 * Coloane: una sau două serii (a doua mai stinsă). Ținta de hover e toată
 * înălțimea coloanei, nu doar bara.
 */
function Columns({
  columns,
  colors,
  height = 150,
  ticks,
  onActive,
  gap = 3,
}: {
  columns: Column[];
  colors: string[];
  height?: number;
  ticks: (index: number) => string | null;
  onActive: (column: Column | null) => void;
  gap?: number;
}) {
  const max = Math.max(1, ...columns.flatMap((column) => column.values));
  return (
    <div style={{ marginTop: "18px" }} onMouseLeave={() => onActive(null)}>
      <div role="list" style={{ display: "flex", alignItems: "flex-end", gap: `${gap}px`, height: `${height}px`, borderBottom: "1px solid rgba(255,255,255,.1)" }}>
        {columns.map((column) => (
          <button
            key={column.key}
            type="button"
            role="listitem"
            aria-label={`${column.label}: ${column.detail}`}
            onMouseEnter={() => onActive(column)}
            onFocus={() => onActive(column)}
            onBlur={() => onActive(null)}
            className="oc-col"
            style={{ flex: "1 1 0", minWidth: 0, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center", gap: "2px", padding: 0, border: 0, background: "transparent", cursor: "default" }}
          >
            {column.values.map((value, series) => (
              <span
                key={series}
                className="oc-colbar"
                style={{
                  display: "block",
                  flex: "1 1 0",
                  maxWidth: "22px",
                  height: `${value > 0 ? Math.max(3, (value / max) * 100) : 0}%`,
                  borderRadius: "4px 4px 1px 1px",
                  background: series === 0 ? (column.highlight ? "linear-gradient(180deg,#e0ddee,#b6afd7)" : colors[0]) : colors[series],
                  boxShadow: series === 0 && column.highlight ? "0 0 16px rgba(182, 175, 215,.55)" : undefined,
                }}
              />
            ))}
          </button>
        ))}
      </div>
      <div aria-hidden="true" style={{ display: "flex", gap: `${gap}px`, marginTop: "8px" }}>
        {columns.map((column, index) => (
          <span key={column.key} style={{ flex: "1 1 0", minWidth: 0, fontFamily: MONO, fontSize: "11px", color: ink3, whiteSpace: "nowrap", display: "flex", justifyContent: columns.length > 12 && index === 0 ? "flex-start" : columns.length > 12 && index === columns.length - 1 ? "flex-end" : "center" }}>
            {ticks(index) ?? ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <ul style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px", margin: "14px 0 0", padding: 0, listStyle: "none" }}>
      {items.map((item) => (
        <li key={item.label} style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13.5px", color: ink2 }}>
          <span aria-hidden="true" style={{ width: "10px", height: "10px", borderRadius: "3px", background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="tile rv" style={{ ...card, padding: "clamp(14px,2.4vw,18px) clamp(14px,2.4vw,20px)" }}>
      <p style={{ margin: 0, fontSize: "clamp(12.5px,2.4vw,14px)", fontWeight: 500, color: ink2 }}>{label}</p>
      <p style={{ margin: "10px 0 0", fontFamily: SERIF, fontWeight: 600, fontSize: "clamp(28px,7.5vw,50px)", lineHeight: 1, color: "#eeedf3" }}>
        <CountUp value={value} />
      </p>
      {note ? <p style={{ margin: "8px 0 0", fontFamily: MONO, fontSize: "12px", color: ink3 }}>{note}</p> : null}
    </div>
  );
}

function MessagesCard({ data }: { data: ServerTrends }) {
  const [active, setActive] = useState<Column | null>(null);
  const columns: Column[] = data.days.map((day) => ({
    key: day.day,
    label: shortDay(day.day),
    detail: plural(day.messages, "mesaj", "mesaje"),
    values: [day.messages],
  }));
  const best = peakIndex(data.days.map((day) => day.messages));
  const readout = active
    ? `${active.label} · ${active.detail}`
    : best >= 0 ? `Cea mai vie zi: ${shortDay(data.days[best]!.day)}, ${plural(data.days[best]!.messages, "mesaj", "mesaje")}` : "";
  return (
    <div className="card rv" style={card}>
      <CardHead title="Mesaje pe zi" readout={readout} />
      <Columns
        columns={columns}
        colors={[EMBER]}
        ticks={(index) => (index === 0 || index === columns.length - 1 || index === 14 ? columns[index]!.label : null)}
        onActive={setActive}
        gap={2}
      />
    </div>
  );
}

function HoursCard({ data }: { data: ServerTrends }) {
  const [active, setActive] = useState<Column | null>(null);
  const peak = peakIndex(data.hours);
  const columns: Column[] = data.hours.map((messages, hour) => ({
    key: String(hour),
    label: hourRange(hour),
    detail: plural(messages, "mesaj", "mesaje"),
    values: [messages],
    highlight: hour === peak,
  }));
  const readout = active
    ? `${active.label} · ${active.detail}`
    : peak >= 0 ? `Cel mai aglomerat: ${hourRange(peak)}` : "Încă se adună datele pe ore.";
  return (
    <div className="card rv" style={card}>
      <CardHead title="Orele de vârf" readout={readout} />
      <Columns
        columns={columns}
        colors={[EMBER]}
        ticks={(index) => (index % 6 === 0 ? `${String(index).padStart(2, "0")}:00` : null)}
        onActive={setActive}
      />
      <p style={{ margin: "12px 0 0", fontSize: "13.5px", color: ink3 }}>Ora României. Coloana aurie e ora cu cele mai multe mesaje.</p>
    </div>
  );
}

function MonthsCard({ data }: { data: ServerTrends }) {
  const [active, setActive] = useState<Column | null>(null);
  const columns: Column[] = data.months.map((month) => ({
    key: month.month,
    label: monthName(month.month),
    detail: `${plural(month.joins, "membru nou", "membri noi")}, ${plural(month.leaves, "plecare", "plecări")}`,
    values: [month.joins, month.leaves],
  }));
  const current = data.months.at(-1);
  const readout = active
    ? `${active.label} · ${active.detail}`
    : current ? `Luna asta: ${plural(current.joins, "membru nou", "membri noi")}` : "";
  return (
    <div className="card rv" style={card}>
      <CardHead title="Membri noi pe lună" readout={readout} />
      <Columns
        columns={columns}
        colors={[EMBER, ASH]}
        ticks={(index) => columns[index]!.label.slice(0, 3)}
        onActive={setActive}
        gap={14}
      />
      <Legend items={[{ label: "Au intrat", color: "#8f66ff" }, { label: "Au plecat", color: ASH }]} />
    </div>
  );
}

function ChannelsCard({ data }: { data: ServerTrends }) {
  const max = Math.max(1, ...data.topChannels.map((channel) => channel.messages));
  return (
    <div className="card rv" style={card}>
      <CardHead title="Canalele cele mai active" readout="în ultimele 30 de zile" />
      {data.topChannels.length ? (
        <ol style={{ margin: "14px 0 0", padding: 0, listStyle: "none" }}>
          {data.topChannels.map((channel, index) => (
            <li key={channel.channelId} style={{ padding: "12px 0", borderTop: index ? "1px solid rgba(255,255,255,.07)" : undefined }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: "12px" }}>
                <span style={{ flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere", fontSize: "15.5px", fontWeight: 500, color: "#eeedf3" }}>
                  <span style={{ color: ink3 }}>#</span>{channel.channelName}
                </span>
                <span style={{ flex: "none", fontFamily: MONO, fontSize: "12.5px", color: ink2 }}>{plural(channel.messages, "mesaj", "mesaje")}</span>
              </div>
              <div aria-hidden="true" style={{ marginTop: "8px", height: "5px", borderRadius: "999px", background: "rgba(255,255,255,.06)", overflow: "hidden" }}>
                <div className="bar" style={{ width: `${Math.max(2, (channel.messages / max) * 100).toFixed(1)}%`, height: "100%", borderRadius: "999px", background: "linear-gradient(90deg,#8f66ff,#c2bcde)" }} />
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p style={{ margin: "14px 0 0", color: ink2 }}>Încă nu sunt mesaje înregistrate.</p>
      )}
    </div>
  );
}

/** Topul partenerilor; fără intrări încă, arată doar cu cine avem alianță. */
function PartnersCard() {
  const data = usePartners();
  if (!data || (!data.top.length && !data.others.length)) return null;
  return (
    <div className="card" data-testid="partner-top" style={{ ...card, marginTop: "14px" }}>
      <CardHead title={data.top.length ? "Topul partenerilor" : "Partenerii regatului"} readout={data.top.length ? "ultimele 30 de zile" : ""} />
      {data.top.length ? (
        <ol style={{ margin: "14px 0 0", padding: 0, listStyle: "none" }}>
          {data.top.map((row, index) => (
            <li key={row.name} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 14px", padding: "11px 0", borderTop: index ? "1px solid rgba(255,255,255,.08)" : "none" }}>
              <span aria-hidden="true" style={{ width: "30px", textAlign: "center", fontSize: index < 3 ? "21px" : "15px", color: ink2 }}>{["🥇", "🥈", "🥉"][index] ?? index + 1}</span>
              <span style={{ flex: "1 1 150px", minWidth: 0, overflowWrap: "anywhere", fontSize: "16px", fontWeight: 500, color: index === 0 ? "#b6afd7" : "#eeedf3" }}>{row.name}</span>
              <span style={{ fontFamily: MONO, fontSize: "12.5px", color: ink2 }}>{plural(row.joined, "membru nou", "membri noi")}{row.wrote ? (row.wrote === 1 ? ", unul scrie" : `, ${row.wrote} scriu`) : ""}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {data.others.length ? (
        <p style={{ margin: "14px 0 0", color: ink2, overflowWrap: "anywhere" }}>{data.top.length ? "Suntem parteneri și cu " : "Suntem parteneri cu "}{data.others.join(", ")}.</p>
      ) : null}
    </div>
  );
}

/** Cine a ajutat cel mai mult; nu apare dacă mulțumirile sunt oprite sau nu se pot citi. */
function ThanksCard() {
  const data = useThanksTop();
  if (!data?.enabled) return null;
  return (
    <div className="card" data-testid="thanks-top" style={{ ...card, marginTop: "14px" }}>
      <CardHead title="Cei mai de ajutor" readout={data.total ? plural(data.total, "mulțumire", "mulțumiri") : ""} />
      {data.top.length ? (
        <ol style={{ margin: "16px 0 0", padding: 0, listStyle: "none", display: "grid", gap: "12px 20px", gridTemplateColumns: "repeat(auto-fit,minmax(min(170px,100%),1fr))" }}>
          {data.top.map((person, index) => (
            <li key={`${index}-${person.name}`} style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
              <img src={person.avatarUrl} alt="" width={44} height={44} loading="lazy" style={{ flex: "none", borderRadius: "50%", border: `2px solid ${index === 0 ? "#b6afd7" : "rgba(255,255,255,.14)"}` }} />
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "15.5px", fontWeight: 500, color: "#eeedf3" }}>{person.name}</span>
                <span style={{ fontFamily: MONO, fontSize: "12.5px", color: ink2 }}>{plural(person.count, "mulțumire", "mulțumiri")}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p style={{ margin: "14px 0 0", color: ink2 }}>Nimeni încă. Te-a ajutat cineva? Scrie /multumesc pe Discord.</p>
      )}
    </div>
  );
}

export function TrendsSection() {
  const { data, error, loading } = useServerTrends();
  const totalMessages = data?.days.reduce((sum, day) => sum + day.messages, 0) ?? 0;
  const joins30 = data?.days.reduce((sum, day) => sum + day.joins, 0) ?? 0;

  let body: ReactNode;
  if (loading) {
    body = (
      <div style={{ marginTop: "clamp(32px,5vw,48px)", display: "grid", gap: "14px", gridTemplateColumns: "repeat(auto-fit,minmax(min(300px,100%),1fr))" }} role="status" aria-label="Se încarcă statisticile">
        {[0, 1, 2, 3].map((index) => <div key={index} className="skel" style={{ height: "240px" }} />)}
      </div>
    );
  } else if (error || !data) {
    body = (
      <div style={{ marginTop: "clamp(32px,5vw,48px)" }}>
        <StateCard tone="error" title="Statisticile nu sunt disponibile acum." detail={error ?? undefined} />
      </div>
    );
  } else {
    body = (
      <>
        <div style={{ marginTop: "clamp(32px,5vw,48px)", display: "grid", gap: "12px", gridTemplateColumns: "repeat(3,minmax(0,1fr))" }}>
          <Stat label="Mesaje" value={totalMessages} />
          <Stat label="Au scris" value={data.activeMembers} />
          <Stat label="Membri noi" value={joins30} />
        </div>
        <div style={{ marginTop: "14px", display: "grid", gap: "14px", gridTemplateColumns: "repeat(auto-fit,minmax(min(440px,100%),1fr))" }}>
          <MessagesCard data={data} />
          <HoursCard data={data} />
          <MonthsCard data={data} />
          <ChannelsCard data={data} />
        </div>
      </>
    );
  }

  return (
    <section id="statistici" aria-labelledby="h-statistici" style={sectionBox}>
      <div style={{ maxWidth: "720px" }}>
        <Eyebrow>Ultimele 30 de zile</Eyebrow>
        <SectionTitle id="h-statistici" first="O lună în regat." />
        <Lede>Cât se scrie, la ce oră e lume, câți vin în fiecare lună și unde se adună toată lumea.</Lede>
      </div>
      {body}
      <PartnersCard />
      <ThanksCard />
    </section>
  );
}
