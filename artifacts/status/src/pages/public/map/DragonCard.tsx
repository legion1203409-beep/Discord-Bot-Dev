/** Cardul dragonului: câte boosturi are serverul, la ce nivel e și ce urmează. */
import { ARMORS, dragonState } from "./growth";
import { boostText } from "./map-text";

export function DragonCard({ boosts, onClose }: { boosts: number; onClose: () => void }) {
  const now = dragonState(boosts);
  return (
    <section className="kmap-card kmap-house kmap-wyrm" aria-label="Dragonul regatului" data-testid="map-dragon-card">
      <div className="kmap-house-head"><h2>Dragonul regatului</h2><button type="button" aria-label="Închide" onClick={onClose}>×</button></div>
      <p className="kmap-chan">Nivelul {now.level} din {ARMORS.length} · {now.name}</p>
      <p className="kmap-bricks"><b>{boosts.toLocaleString("ro-RO")}</b> {boostText(boosts).replace(/^\S+ /, "")} pe server</p>
      <i className="kmap-wyrm-bar" style={{ "--w": `${now.done}%` } as React.CSSProperties} />
      <p>{now.next ? <>{now.missing === 1 ? "Mai lipsește un boost" : `Mai lipsesc ${boostText(now.missing)}`} până la <strong>{now.next.name}</strong>.</> : "A ajuns la ultimul nivel. Mulțumită vouă!"}</p>
      <ol>
        {ARMORS.map((item, at) => (
          <li key={item.name} className={at < now.level ? "is-done" : at === now.level ? "is-next" : ""} aria-current={at === now.level - 1 ? "step" : undefined}>
            <span aria-hidden="true">{at + 1}</span><b>{item.name}</b><em>{at < now.level ? "Are" : boostText(item.boosts)}</em>
          </li>
        ))}
      </ol>
    </section>
  );
}
