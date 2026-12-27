/** „Pe voce acum”: camerele vocale deschise și cine mai caută coechipieri. */
import { useRooms, type PublicRoom } from "../../../hooks/public/use-rooms";
import { Eyebrow, Lede, MONO, SERIF, SectionTitle, sectionBox } from "./parts";
import { plural } from "./trends";

function Room({ room }: { room: PublicRoom }) {
  const full = room.limit > 0 && room.people >= room.limit;
  const looking = Boolean(room.game) && room.missing > 0 && !full && !room.locked;
  return (
    <li className={`room${looking ? " is-looking" : ""}`}>
      <div style={{ minWidth: 0 }}>
        <h3 style={{ margin: 0, fontFamily: SERIF, fontWeight: 600, fontSize: "23px", lineHeight: 1.2, color: "#F6F1EA", overflowWrap: "anywhere" }}>{looking ? room.game : room.name}</h3>
        {looking ? <p style={{ margin: "4px 0 0", fontSize: "14.5px", color: "#B7B3AD", overflowWrap: "anywhere" }}>în {room.name}</p> : null}
      </div>
      <p style={{ margin: 0, fontFamily: MONO, fontSize: "13px", lineHeight: 1.5, color: looking ? "#FFB45E" : "#B7B3AD" }}>
        {looking
          ? `${plural(room.people, "jucător", "jucători")}, mai ${room.missing === 1 ? "lipsește unul" : `lipsesc ${room.missing}`}`
          : `${plural(room.people, "om", "oameni")}${room.limit ? ` din ${room.limit}` : ""}${room.locked ? ", doar cu invitație" : full ? ", plină" : ""}`}
      </p>
      {looking || (!room.locked && !full) ? <a className="room-go" href={room.url} target="_blank" rel="noreferrer">{looking ? "Joacă și tu" : "Intră pe voce"}</a> : null}
    </li>
  );
}

export function RoomsSection() {
  const data = useRooms();
  if (!data?.enabled) return null;
  const people = data.rooms.reduce((sum, room) => sum + room.people, 0);
  return (
    <section id="voce" aria-labelledby="h-voce" data-testid="section-rooms" style={sectionBox}>
      <div style={{ maxWidth: "720px" }}>
        <Eyebrow>Pe voce acum</Eyebrow>
        <SectionTitle id="h-voce" first="Camerele deschise." />
        <Lede>{people ? `${plural(people, "om e", "oameni sunt")} pe voce chiar acum. Ca să intri, trebuie să fii pe server.` : "Nicio cameră deschisă acum. Fă-o tu pe prima: intri pe canal și botul îți face camera ta."}</Lede>
      </div>
      {data.rooms.length ? <ul className="rooms" style={{ marginTop: "clamp(28px,4vw,40px)" }}>{data.rooms.map((room) => <Room key={room.id} room={room} />)}</ul>
        : data.hubUrl ? <p style={{ margin: "24px 0 0" }}><a className="room-go" style={{ display: "inline-flex" }} href={data.hubUrl} target="_blank" rel="noreferrer">Fă-ți camera</a></p> : null}
    </section>
  );
}
