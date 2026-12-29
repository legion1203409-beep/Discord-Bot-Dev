/**
 * Un mesaj mare al botului, așa cum apare pe Discord: sala 3D animată, textul,
 * rândurile cu butoane și bucățile despărțite de linii. Îl folosesc tichetele,
 * verificarea și regulamentul (botul: api-server/src/bot/panel-view.ts).
 */
import "./discord-panel.css";
import React from "react";
import { DiscordEmojiText } from "../../../components/moderation/DiscordEmojiText";
import { cx } from "./fields";

type Emojis = React.ComponentProps<typeof DiscordEmojiText>["emojis"];
/** Textul ca pe Discord: ## titluri, > citate, -# scris mic, **îngroșat**, *înclinat*, [legături](…). */
export function DiscordMarkdown({ children, emojis }: { children: string; emojis?: Emojis }) {
  const inline = (value: string): React.ReactNode => value.split(/(\[[^\]\n]+\]\([^)\s]+\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).filter(Boolean).map((part, index) => {
    const linked = /^\[([^\]]+)\]\([^)]+\)$/.exec(part);
    if (linked) return <span key={index} className="tkp-link">{linked[1]}</span>;
    if (/^\*\*.+\*\*$/.test(part)) return <b key={index}><DiscordEmojiText emojis={emojis}>{part.slice(2, -2)}</DiscordEmojiText></b>;
    if (/^\*.+\*$/.test(part)) return <em key={index}><DiscordEmojiText emojis={emojis}>{part.slice(1, -1)}</DiscordEmojiText></em>;
    if (/^`.+`$/.test(part)) return <code key={index}>{part.slice(1, -1)}</code>;
    return <DiscordEmojiText key={index} emojis={emojis}>{part}</DiscordEmojiText>;
  });
  return (
    <div className="tkp-md">
      {children.split("\n").map((row, index) => {
        const [, mark = "", rest = row] = row.match(/^(#{1,3}|-#|>)\s+(.*)$/) ?? [];
        return <p key={index} className={cx(mark.startsWith("#") && `is-h${mark.length}`, mark === ">" && "is-quote", mark === "-#" && "is-small", !row.trim() && "is-gap")}>{inline(rest)}</p>;
      })}
    </div>
  );
}

/** Ce sală e sus. `number` = sigiliul unui capitol din regulament, pe o sală mai joasă. */
export type HallView = { film: string; title: string; number?: string };
/** Mărimea titlului: cel mai lung cuvânt încape întreg, iar tot titlul pe două rânduri (trei lângă sigiliu). */
const size = (title: string, low: boolean) => {
  const word = Math.max(...title.split(" ").map((part) => part.length), 1), all = Math.max(title.length, 1);
  return low ? Math.min(6, 46 / word, 118 / all) : Math.min(8, 62 / word, 132 / all);
};
/** Sala animată, cu titlul pe ea. Cine a cerut mai puțină mișcare vede doar o poză. */
function Hall({ film, title, number, color }: HallView & { color: string }) {
  const clean = title.replace(/<a?:\w+:\d+>/g, "").replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").replace(/\s+/g, " ").trim() || "Regat", low = Boolean(number);
  return (
    <div className={cx("tkp-hall", low && "is-low")} style={{ "--tkp-c": color, "--tkp-s": `${size(clean, low)}cqw` } as React.CSSProperties} data-scene={film}>
      <picture>
        <source srcSet={`/sali/${film}.jpg`} media="(prefers-reduced-motion: reduce)" />
        <img src={`/sali/${film}.webp`} alt="" width={780} height={low ? 195 : 270} loading="lazy" />
      </picture>
      {low ? <small aria-hidden="true">{number}</small> : null}
      <div><b>{clean}</b><i aria-hidden="true" /></div>
    </div>
  );
}

export type PreviewButton = { label: string; tone: "good" | "bad" | "main" | "plain"; onClick?: () => void; testId?: string };
export const ROW_TONES = ["good", "bad", "main", "plain"] as const;
function Press({ button, emojis }: { button: PreviewButton; emojis?: Emojis }) {
  const label = <DiscordEmojiText emojis={emojis}>{button.label}</DiscordEmojiText>;
  return button.onClick
    ? <button type="button" className="tkp-btn" data-tone={button.tone} onClick={button.onClick} data-testid={button.testId}>{label}</button>
    : <span className="tkp-btn" data-tone={button.tone}>{label}</span>;
}

export function DiscordPanel({ color, hall, image, thumbnail, title, body, rows = [], blocks = [], menu, actions = [], foot, emojis, testId }: {
  color: string; hall?: HallView | null; image?: string; thumbnail?: string; title?: string; body: string;
  rows?: Array<{ id: string; title: string; text: string; button: PreviewButton }>; blocks?: string[]; menu?: string; actions?: PreviewButton[]; foot?: string; emojis?: Emojis; testId?: string;
}) {
  const md = (value: string) => <DiscordMarkdown emojis={emojis}>{value}</DiscordMarkdown>;
  return (
    <div className="tkp" style={{ borderLeftColor: color }} data-testid={testId}>
      {image ? <img className="tkp-image" src={image} alt="" loading="lazy" /> : hall ? <Hall {...hall} color={color} /> : null}
      <div className="tkp-intro">{md([title ? `## ${title}` : "", body].filter((part) => part.trim()).join("\n"))}{thumbnail ? <img src={thumbnail} alt="" /> : null}</div>
      {rows.length ? <hr /> : null}
      {rows.map((row) => <div key={row.id} className="tkp-row">{md([`### ${row.title}`, row.text].filter((part) => part.trim()).join("\n"))}<Press button={row.button} emojis={emojis} /></div>)}
      {blocks.filter((block) => block.trim()).map((block, index) => <React.Fragment key={index}><hr />{md(block)}</React.Fragment>)}
      {menu || actions.length ? <hr /> : null}
      {menu ? <div className="tkp-menu" aria-hidden="true"><span>{menu}</span><span>▾</span></div> : null}
      {actions.length ? <div className="tkp-btns">{actions.map((button) => <Press key={button.label} button={button} emojis={emojis} />)}</div> : null}
      {foot ? md(`-# ${foot}`) : null}
    </div>
  );
}
