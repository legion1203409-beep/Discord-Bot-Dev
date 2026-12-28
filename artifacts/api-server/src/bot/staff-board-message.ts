/**
 * Mesajul Discord al Staff Status Board, construit cu componentele noi (Components V2):
 * un antet cu bannerul, iconița serverului și totalurile, apoi câte un bloc colorat
 * pentru fiecare categorie, cu avatarul fiecărui membru. Când staff-ul e prea mare
 * pentru limitele Discord (40 de componente, 4000 de caractere), avatarele dispar
 * și membrii apar ca listă; la nevoie, lista se scurtează cu „și încă N”.
 */
import { CRIMSON } from "./brand";
import { MessageFlags } from "discord.js";
import type { BoardCategory, BoardMember, BoardView } from "./staff-board-core";

export const STAFF_BOARD_MARKER = "Status sincronizat live";
export const STAFF_BOARD_BANNER = "staff-hall.gif";
export const STAFF_BOARD_FLAGS = MessageFlags.IsComponentsV2;

const MAX_COMPONENTS = 40;
const MAX_TEXT = 3900;

type Component = { type: number; [key: string]: unknown };
const text = (content: string): Component => ({ type: 10, content });
const color = (hex: string) => Number.parseInt(hex.replace("#", ""), 16);

/** Câte componente are mesajul (Discord le numără pe toate, inclusiv pe cele din interior). */
export function countComponents(list: readonly unknown[]): number {
  let total = 0;
  const walk = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (typeof node.type === "number") total += 1;
    for (const key of ["components", "accessory"]) if (node[key]) walk(node[key]);
  };
  walk(list);
  return total;
}

export function textLength(list: readonly unknown[]): number {
  let total = 0;
  const walk = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (node.type === 10 && typeof node.content === "string") total += node.content.length;
    for (const key of ["components", "accessory"]) if (node[key]) walk(node[key]);
  };
  walk(list);
  return total;
}

const clean = (value: string) => value.replace(/[*_`~|>#\\]/g, "").trim() || "Membru";

function memberText(member: BoardMember): string {
  const lines = [`${member.icon} **${clean(member.name)}**`, `-# ${member.line}`];
  if (member.detail) lines.push(`-# ${member.status === "offline" ? "" : "✦ "}${member.detail.replace(/[*_`~|>#\\]/g, "")}`);
  return lines.join("\n");
}

function categoryTitle(category: BoardCategory): string {
  return `### ${category.icon}  ${category.name.toUpperCase()}\n-# ${category.online}/${category.members.length} online`;
}

function header(view: BoardView, options: BoardMessageOptions): Component {
  const { totals } = view;
  const counts = [`🟢 **${totals.present} online**`, `⚫ **${totals.offline} offline**`];
  if (totals.unknown) counts.push(`❔ **${totals.unknown}** necunoscut`);
  const breakdown = totals.idle || totals.dnd ? `\n-# 🟢 ${totals.online} activi · 🌙 ${totals.idle} idle · ⛔ ${totals.dnd} DND` : "";
  const dot = totals.online ? "🟢" : totals.present ? "🌙" : "⚫";
  const body = `## 🏰 ${view.title}\n${view.subtitle ? `-# ${view.subtitle} · ` : "-# "}**${clean(options.guildName)}**\n${counts.join("   ")}${breakdown}\n${dot} *${view.availability}*`;
  const inner: Component[] = [];
  if (options.banner) inner.push({ type: 12, items: [{ media: { url: `attachment://${STAFF_BOARD_BANNER}` } }] });
  inner.push(options.iconUrl ? { type: 9, components: [text(body)], accessory: { type: 11, media: { url: options.iconUrl } } } : text(body));
  return { type: 17, accent_color: CRIMSON, components: inner };
}

const footer = (updatedAt: Date) =>
  text(`-# ✦ ${STAFF_BOARD_MARKER} · actualizat la <t:${Math.floor(+updatedAt / 1000)}:T>`);

export type BoardMessageOptions = { guildName: string; iconUrl: string | null; banner: boolean; updatedAt: Date };

function withAvatars(view: BoardView, options: BoardMessageOptions): Component[] {
  return [
    header(view, options),
    ...view.categories.map((category): Component => ({
      type: 17,
      accent_color: color(category.color),
      components: [
        text(categoryTitle(category)),
        ...category.members.map((member): Component => (member.avatarUrl
          ? { type: 9, components: [text(memberText(member))], accessory: { type: 11, media: { url: member.avatarUrl }, description: clean(member.name) } }
          : text(memberText(member)))),
      ],
    })),
    footer(options.updatedAt),
  ];
}

function asList(view: BoardView, options: BoardMessageOptions, perCategory: number): Component[] {
  return [
    header(view, options),
    ...view.categories.map((category): Component => {
      const shown = category.members.slice(0, perCategory);
      const rest = category.members.length - shown.length;
      const body = shown.map(memberText).join("\n") + (rest > 0 ? `\n-# … și încă ${rest}` : "");
      return { type: 17, accent_color: color(category.color), components: [text(categoryTitle(category)), text(body)] };
    }),
    footer(options.updatedAt),
  ];
}

const fits = (components: Component[]) => countComponents(components) <= MAX_COMPONENTS && textLength(components) <= MAX_TEXT;

/** Componentele mesajului; încearcă avatarele, apoi lista, apoi lista scurtată. */
export function buildBoardComponents(view: BoardView, options: BoardMessageOptions): { components: Component[]; mode: "avatars" | "list" } {
  const rich = withAvatars(view, options);
  if (view.categories.some((c) => c.members.some((m) => m.avatarUrl)) && fits(rich)) return { components: rich, mode: "avatars" };
  const largest = Math.max(1, ...view.categories.map((c) => c.members.length));
  for (let limit = largest; limit >= 1; limit = limit > 10 ? Math.floor(limit * 0.8) : limit - 1) {
    const list = asList(view, options, limit);
    if (fits(list)) return { components: list, mode: "list" };
  }
  return { components: asList(view, options, 1), mode: "list" };
}

/** Panoul oprit: același mesaj, ca la repornire să fie editat, nu dublat. */
export function buildDisabledComponents(title: string, updatedAt: Date): Component[] {
  return [
    { type: 17, accent_color: 0x4b4660, components: [text(`## 🏰 ${title}\n🔒 Panoul staff-ului e oprit momentan.`)] },
    footer(updatedAt),
  ];
}

/** Mesajul e panoul nostru? (după textul din subsol, pentru a nu crea un al doilea) */
export function isBoardMessage(components: unknown): boolean {
  try {
    return JSON.stringify(components).includes(STAFF_BOARD_MARKER);
  } catch {
    return false;
  }
}
