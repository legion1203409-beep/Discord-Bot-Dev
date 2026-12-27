import { useState, type CSSProperties } from "react";
import { useLeaderboard, useWeeklyTop, type LeaderboardResponse, type WeeklyResponse } from "../../../hooks/public/use-leaderboard";
import { fmt } from "./format";
import { plural } from "./trends";
import { Eyebrow, Lede, MONO, SERIF, SectionTitle, StateCard, sectionBox } from "./parts";

const MONTHS = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];
const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : key;
};

type Entry = { place: number; name: string; avatarUrl: string | null; note: string; score: string; streak: number };

const monthEntries = (data: LeaderboardResponse): Entry[] => data.entries.map((e) => ({ ...e, note: `Nivel ${e.level}`, score: `${fmt(e.monthlyXp)} XP` }));
const weekEntries = (data: WeeklyResponse): Entry[] => data.entries.map((e) => ({ ...e, note: "", score: plural(e.messages, "mesaj", "mesaje"), streak: 0 }));

function Crown() {
  return (
    <svg className="lb-crown" viewBox="0 0 48 32" aria-hidden="true" focusable="false">
      <path d="M5 27 2 8l12 8L24 2l10 14 12-8-3 19Z" /><rect x="5" y="28" width="38" height="4" rx="1.5" />
    </svg>
  );
}

function Avatar({ entry, size }: { entry: Entry; size: number }) {
  const style = { width: size, height: size } as CSSProperties;
  return entry.avatarUrl ? (
    <img className="lb-av" src={entry.avatarUrl} alt="" width={size} height={size} style={style} loading="lazy" />
  ) : (
    <span className="lb-av lb-av-x" style={{ ...style, fontSize: size * 0.42 }} aria-hidden="true">{entry.name.slice(0, 1).toUpperCase()}</span>
  );
}

/** Culoarea focului după zilele la rând (aceleași praguri ca pe cardurile din Discord). */
const fireTierName = (days: number) =>
  days >= 35 ? "legendar" : days >= 28 ? "smarald" : days >= 21 ? "violet" : days >= 14 ? "albastru" : days >= 7 ? "auriu" : "portocaliu";

function Streak({ days }: { days: number }) {
  if (!days) return null;
  return <span className={`lb-streak lb-f-${fireTierName(days)}`} title={`${days} zile la rând la Daily XP · foc ${fireTierName(days)}`}>🔥 {days}</span>;
}

function Podium({ entry }: { entry: Entry }) {
  return (
    <li className={`lb-pod lb-p${entry.place}`} data-testid={`leaderboard-place-${entry.place}`}>
      <span className="lb-ring" aria-hidden="true">
        {entry.place === 1 ? <Crown /> : null}
        <Avatar entry={entry} size={entry.place === 1 ? 96 : 76} />
        <b className="lb-medal">{entry.place}</b>
      </span>
      <strong className="lb-name">{entry.name}</strong>
      {entry.note ? <span className="lb-meta">{entry.note}</span> : null}
      <span className="lb-xp">{entry.score}</span>
      <Streak days={entry.streak} />
      <span className="lb-base" aria-hidden="true" />
    </li>
  );
}

/** Clasamentul lunii: podium pentru primii trei, apoi restul până la 10. */
export function LeaderboardSection() {
  const [period, setPeriod] = useState<"week" | "month">("month");
  const month = useLeaderboard();
  const week = useWeeklyTop();
  const weekly = period === "week";
  const { data, error, retry } = weekly ? week : month;
  const entries = weekly ? (week.data ? weekEntries(week.data) : []) : month.data ? monthEntries(month.data) : [];
  const podium = [entries[1], entries[0], entries[2]].filter((e): e is Entry => Boolean(e));

  return (
    <section id="clasament" aria-labelledby="h-top" data-testid="section-leaderboard" style={sectionBox}>
      <div style={{ maxWidth: "720px" }}>
        <Eyebrow>{weekly ? "Clasamentul săptămânii" : "Clasamentul lunii"}</Eyebrow>
        <SectionTitle id="h-top" first="Cei mai activi." second={weekly ? "În ultimele 7 zile." : month.data ? `În ${monthLabel(month.data.month)}.` : "Luna aceasta."} />
        <Lede>{weekly ? "Cine a scris cele mai multe mesaje, cu tot cu ziua de azi." : "XP-ul lunii vine din mesaje, voce și Daily XP. Focul 🔥 arată câte zile la rând și-a luat fiecare recompensa zilnică."}</Lede>
        <div className="lb-switch" role="group" aria-label="Perioada clasamentului">
          {([["week", "Săptămâna"], ["month", "Luna"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={period === id} onClick={() => setPeriod(id)} data-testid={`leaderboard-${id}`}>{label}</button>
          ))}
        </div>
      </div>

      <div style={{ marginTop: "clamp(32px,5vw,48px)" }}>
        {error && !data ? (
          <StateCard tone="error" title="Clasamentul nu este disponibil." detail={error} action={{ label: "Încearcă din nou", onClick: () => void retry(), testId: "button-retry-leaderboard" }} />
        ) : !data ? (
          <div className="lb-podium" role="status" aria-label="Se încarcă clasamentul">
            {[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 260 }} />)}
          </div>
        ) : !entries.length ? (
          <StateCard title={weekly ? "Încă nimeni n-a scris săptămâna asta." : "Încă nimeni n-a strâns XP luna aceasta."} detail="Primul mesaj deschide clasamentul." />
        ) : (
          <>
            <ol key={period} className="lb-podium" aria-label="Primii trei">
              {podium.map((entry) => <Podium key={entry.place} entry={entry} />)}
            </ol>
            {entries.length > 3 ? (
              <ol className="lb-list" start={4} aria-label="Locurile 4–10">
                {entries.slice(3).map((entry) => (
                  <li key={entry.place} className="lb-row" data-testid={`leaderboard-place-${entry.place}`}>
                    <span style={{ fontFamily: MONO }} className="lb-pl">{String(entry.place).padStart(2, "0")}</span>
                    <Avatar entry={entry} size={36} />
                    <span className="lb-rn">{entry.name}</span>
                    <Streak days={entry.streak} />
                    <span className="lb-rl">{entry.note}</span>
                    <span className="lb-rx" style={{ fontFamily: SERIF }}>{entry.score}</span>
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
