/**
 * Mesajul din care se deschide un tichet, așa cum îl pune botul pe Discord:
 * sala 3D animată, textul, rândurile cu butoane și pașii.
 */
import "./ticket-panel-preview.css";
import React from "react";
import { DiscordEmojiText } from "../../../components/moderation/DiscordEmojiText";
import { cx } from "./fields";
import { TICKET_SCENES, type TicketScene } from "./ticket-scenes";

type Emojis = React.ComponentProps<typeof DiscordEmojiText>["emojis"];
/** Textul ca pe Discord: ## titluri, > citate, -# scris mic, **îngroșat**, *înclinat*. */
export function DiscordMarkdown({ children, emojis }: { children: string; emojis?: Emojis }) {
  const inline = (value: string) => value.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).filter(Boolean).map((part, index) => {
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

/** Mărimea titlului, ca cel mai lung cuvânt să încapă întreg pe un rând. */
const size = (title: string) => Math.min(title.length <= 13 ? 6.4 : title.length <= 24 ? 5.8 : title.length <= 36 ? 4.6 : 3.4, 60 / Math.max(...title.split(" ").map((word) => word.length), 1));
/** Sala animată, cu titlul pe ea. Cine a cerut mai puțină mișcare vede doar o poză. */
export function TicketHall({ scene, title, note }: { scene: TicketScene; title: string; note: string }) {
  const clean = title.replace(/<a?:\w+:\d+>/g, "").replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").replace(/\s+/g, " ").trim();
  return (
    <div className="tkp-hall" style={{ "--tkp-c": TICKET_SCENES[scene].color, "--tkp-s": `${size(clean)}cqw` } as React.CSSProperties} data-scene={scene}>
      <picture>
        <source srcSet={`/tichete/${scene}.jpg`} media="(prefers-reduced-motion: reduce)" />
        <img src={`/tichete/${scene}.webp`} alt="" width={780} height={270} loading="lazy" />
      </picture>
      <div><b>{clean || "Tichete"}</b><i aria-hidden="true" /><span>{note}</span></div>
    </div>
  );
}

export type PreviewButton = { label: string; tone: "good" | "bad" | "main" | "plain"; onClick?: () => void; testId?: string };
export const ROW_TONES = ["good", "bad", "main", "plain"] as const;
function Press({ button }: { button: PreviewButton }) {
  return button.onClick
    ? <button type="button" className="tkp-btn" data-tone={button.tone} onClick={button.onClick} data-testid={button.testId}>{button.label}</button>
    : <span className="tkp-btn" data-tone={button.tone}>{button.label}</span>;
}

export function TicketPanelPreview({ scene, color, hall, image, thumbnail, title, body, rows = [], blocks = [], menu, actions = [], emojis, children }: {
  scene: TicketScene; color?: string; hall: { title: string; note: string }; image?: string; thumbnail?: string; title?: string; body: string;
  rows?: Array<{ id: string; title: string; text: string; button: PreviewButton }>; blocks?: string[]; menu?: string; actions?: PreviewButton[]; emojis?: Emojis; children?: React.ReactNode;
}) {
  const md = (value: string) => <DiscordMarkdown emojis={emojis}>{value}</DiscordMarkdown>;
  return (
    <div className="tkp" style={{ borderLeftColor: color ?? TICKET_SCENES[scene].color }}>
      {image ? <img className="tkp-image" src={image} alt="" loading="lazy" /> : <TicketHall scene={scene} {...hall} />}
      <div className="tkp-intro">{md([title ? `## ${title}` : "", body].filter((part) => part.trim()).join("\n"))}{thumbnail ? <img src={thumbnail} alt="" /> : null}</div>
      {rows.length ? <hr /> : null}
      {rows.map((row) => <div key={row.id} className="tkp-row">{md([`### ${row.title}`, row.text].filter((part) => part.trim()).join("\n"))}<Press button={row.button} /></div>)}
      {blocks.filter((block) => block.trim()).map((block, index) => <React.Fragment key={index}><hr />{md(block)}</React.Fragment>)}
      {menu || actions.length ? <hr /> : null}
      {menu ? <div className="tkp-menu" aria-hidden="true"><span>{menu}</span><span>▾</span></div> : null}
      {actions.length ? <div className="tkp-btns">{actions.map((button) => <Press key={button.label} button={button} />)}</div> : null}
      {children}
      {md("-# 🔒 Tichetul îl vedeți doar tu și staff-ul.")}
    </div>
  );
}
