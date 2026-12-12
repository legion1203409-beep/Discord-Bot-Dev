import type { CSSProperties } from "react";
import { useLeaderboard, type LeaderboardEntry } from "../../../hooks/public/use-leaderboard";
import { fmt } from "./format";
import { Eyebrow, Lede, MONO, SERIF, SectionTitle, StateCard, sectionBox } from "./parts";

const MONTHS = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];
const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : key;
};

function Avatar({ entry, size }: { entry: LeaderboardEntry; size: number }) {
  const style = { width: size, height: size } as CSSProperties;
  return entry.avatarUrl ? (
    <img className="lb-av" src={entry.avatarUrl} alt="" width={size} height={size} style={style} loading="lazy" />
  ) : (
    <span className="lb-av lb-av-x" style={{ ...style, fontSize: size * 0.42 }} aria-hidden="true">{entry.name.slice(0, 1).toUpperCase()}</span>
  );
}

/** Culoarea focului după zilele la rând (aceleași praguri ca pe cardurile din Discord). */
const fireTierName = (days: number) =>
  days >= 100 ? "legendar" : days >= 50 ? "smarald" : days >= 30 ? "violet" : days >= 14 ? "albastru" : days >= 7 ? "auriu" : "portocaliu";

function Streak({ days }: { days: number }) {
  if (!days) return null;
  return <span className={`lb-streak lb-f-${fireTierName(days)}`} title={`${days} zile la rând la Daily XP · foc ${fireTierName(days)}`}>🔥 {days}</span>;
}

function Podium({ entry }: { entry: LeaderboardEntry }) {
  return (
    <li className={`lb-pod lb-p${entry.place}`} data-testid={`leaderboard-place-${entry.place}`}>
      <span className="lb-ring" aria-hidden="true">
        <Avatar entry={entry} size={entry.place === 1 ? 96 : 76} />
        <b className="lb-medal">{entry.place}</b>
      </span>
      <strong className="lb-name">{entry.name}</strong>
      <span className="lb-meta">Nivel {entry.level}</span>
      <span className="lb-xp">{fmt(entry.monthlyXp)} XP</span>
      <Streak days={entry.streak} />
      <span className="lb-base" aria-hidden="true" />
    </li>
  );
}

/** Clasamentul lunii: podium pentru primii trei, apoi restul până la 10. */
export function LeaderboardSection() {
  const { data, error, retry } = useLeaderboard();
  const entries = data?.entries ?? [];
  const podium = [entries[1], entries[0], entries[2]].filter((e): e is LeaderboardEntry => Boolean(e));

  return (
    <section id="clasament" aria-labelledby="h-top" data-testid="section-leaderboard" style={sectionBox}>
      <div style={{ maxWidth: "720px" }}>
        <Eyebrow>Clasamentul lunii</Eyebrow>
        <SectionTitle id="h-top" first="Cei mai activi." second={data ? `În ${monthLabel(data.month)}.` : "Luna aceasta."} />
        <Lede>XP-ul lunii vine din mesaje, voce și Daily XP. Focul 🔥 arată câte zile la rând și-a luat fiecare recompensa zilnică.</Lede>
      </div>

      <div style={{ marginTop: "clamp(32px,5vw,48px)" }}>
        {error && !data ? (
          <StateCard tone="error" title="Clasamentul nu este disponibil." detail={error} action={{ label: "Încearcă din nou", onClick: () => void retry(), testId: "button-retry-leaderboard" }} />
        ) : !data ? (
          <div className="lb-podium" role="status" aria-label="Se încarcă clasamentul">
            {[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 260 }} />)}
          </div>
        ) : !entries.length ? (
          <StateCard title="Încă nimeni n-a strâns XP luna aceasta." detail="Primul mesaj al lunii deschide clasamentul." />
        ) : (
          <>
            <ol className="lb-podium rv" aria-label="Primii trei">
              {podium.map((entry) => <Podium key={entry.place} entry={entry} />)}
            </ol>
            {entries.length > 3 ? (
              <ol className="lb-list" start={4} aria-label="Locurile 4–10">
                {entries.slice(3).map((entry) => (
                  <li key={entry.place} className="lb-row rv" data-testid={`leaderboard-place-${entry.place}`}>
                    <span style={{ fontFamily: MONO }} className="lb-pl">{String(entry.place).padStart(2, "0")}</span>
                    <Avatar entry={entry} size={36} />
                    <span className="lb-rn">{entry.name}</span>
                    <Streak days={entry.streak} />
                    <span className="lb-rl">Nivel {entry.level}</span>
                    <span className="lb-rx" style={{ fontFamily: SERIF }}>{fmt(entry.monthlyXp)} XP</span>
                  </li>
                ))}
              </ol>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
