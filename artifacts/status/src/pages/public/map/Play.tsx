/** Ce poți face pe hartă: lista cu jocuri, panoul de cât te plimbi sau zbori și cardul de la final. */
import type { ReactNode, RefObject } from "react";
import type { PublicMap } from "../../../hooks/public/use-map";
import { QUEST_LOGIN_URL, type QuestNews } from "../../../hooks/public/use-quests";
import { RING_COUNT, SPARKS, timeText, type Progress, type QuestKind } from "./quests";

export const TOUCH = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
export const HINTS = {
  map: TOUCH ? "Trage ca să te miști. Cu două degete învârți și apropii." : "Trage ca să te miști, cu click dreapta învârți, cu rotița apropii.",
  walk: TOUCH ? "Apasă unde vrei să mergi sau ține degetul și trage." : "Apasă unde vrei să mergi. Merg și săgețile.",
  ride: TOUCH ? "Ține degetul și trage ca să-l conduci." : "Condu cu săgețile sau trage cu mouse-ul. Shift dă avânt, Spațiu scuipă foc.",
} as const;

const prizeText = (quests: PublicMap["quests"]) => (quests ? ` Premiu: ${quests.xp} XP și ${quests.bricks} de cărămizi.` : "");

export function TodoList({ map, progress, isles, onWalk, onRide, onHome, onHomes }: {
  map: PublicMap | null; progress: Progress; isles: number; onWalk: () => void; onRide: () => void; onHome: () => void; onHomes: () => void;
}) {
  const got = Math.min(SPARKS, progress.got.length), record = map?.quests?.record;
  return (
    <>
      <button type="button" onClick={onWalk} data-testid="map-todo-sparks">
        <span>Scânteile pierdute</span><em>{got} din {SPARKS}</em>
        <small>{got >= SPARKS ? "Le-ai găsit pe toate. Mâine cad altele." : `Plimbă-te și adună-le de pe jos.${prizeText(map?.quests)}`}</small>
        <i style={{ "--w": `${got * 100 / SPARKS}%` } as React.CSSProperties} />
      </button>
      <button type="button" onClick={onRide} data-testid="map-todo-ride">
        <span>Zbor pe dragon</span><em>{progress.flight === null ? "încă nu" : timeText(progress.flight)}</em>
        <small>Treci prin {RING_COUNT} de inele, cât poți de repede.{record ? ` Azi conduce ${record.name}, cu ${timeText(record.ms)}.` : prizeText(map?.quests)}</small>
      </button>
      {map?.treasure ? (
        <button type="button" onClick={onWalk} data-testid="map-todo-treasure"><span>Comoara zilei</span><em>e ascunsă</em><small>Plimbă-te și caută cufărul. Îl ia primul care ajunge la el.</small></button>
      ) : null}
      <button type="button" onClick={onHome} data-testid="map-todo-home"><span>Casa ta</span><small>O primești la nivelul 20 și crește cu tine.</small></button>
      {isles ? <button type="button" onClick={onHomes} data-testid="map-todo-homes"><span>Casele vecinilor</span><small>Lasă o torță sau o floare la poartă.</small></button> : null}
    </>
  );
}

/** Panoul din colț; `children` = ce se spune despre comoară. La zbor, `clock` și `power` sunt scrise direct de hartă, de vreo zece ori pe secundă. */
export function PlayPanel({ mode, got, clock, power, onStop, live, children }: { mode: "walk" | "ride"; got: number; clock: RefObject<HTMLParagraphElement | null>; power: RefObject<HTMLElement | null>; onStop: () => void; live?: ReactNode; children?: ReactNode }) {
  return (
    <section className="kmap-play" aria-label={mode === "walk" ? "Plimbarea" : "Zborul"} data-testid="map-play">
      <h2>{mode === "walk" ? "Te plimbi prin regat" : "Zbori pe dragon"}</h2>
      {mode === "walk" ? <p>{got >= SPARKS ? "Ai găsit toate scânteile de azi." : <>Scântei găsite: <b>{got} din {SPARKS}</b></>}</p> : <p ref={clock}>Treci prin inelul aprins.</p>}
      {mode === "walk" ? <i style={{ "--w": `${got * 100 / SPARKS}%` } as React.CSSProperties} /> : <i ref={power} className="is-power" style={{ "--w": "100%" } as React.CSSProperties} />}
      {mode === "walk" ? live : null}
      {mode === "walk" && children ? <small role="status">{children}</small> : null}
      <button type="button" onClick={onStop} data-testid="map-play-stop">Gata</button>
    </section>
  );
}

export interface Result { kind: QuestKind; ms?: number; best?: boolean }
export function ResultCard({ result, news, busy, paying, onAgain, onClose }: { result: Result; news: QuestNews | null; busy: boolean; paying: boolean; onAgain: () => void; onClose: () => void }) {
  const mine = news?.kind === result.kind ? news : null;
  return (
    <section className="kmap-card kmap-result" aria-label="Rezultat" data-testid="map-result">
      <h2>{result.kind === "scantei" ? "Ai găsit toate scânteile!" : `Ai zburat în ${timeText(result.ms ?? 0)}`}</h2>
      <p>{result.kind === "scantei" ? "Mâine cad altele, în alte locuri." : result.best ? "E cel mai bun timp al tău de azi." : "Ai avut și timpi mai buni azi."}</p>
      <p className="kmap-note" role="status">
        {mine?.login ? <>Ca să primești premiul, <a href={QUEST_LOGIN_URL}>conectează-te cu Discord</a>.</> : mine ? mine.text : busy ? "Se dă premiul…" : paying ? "" : null}
      </p>
      <div className="kmap-go">
        {result.kind === "zbor" ? <button type="button" className="is-main" onClick={onAgain} data-testid="map-again">Încă un zbor</button> : null}
        <button type="button" className={result.kind === "zbor" ? "" : "is-main"} onClick={onClose}>{result.kind === "zbor" ? "Gata" : "Mă mai plimb"}</button>
      </div>
    </section>
  );
}
